import type { AiErrorCode, AiTaskId } from "@get-on/ai";
import { isPageContentV5, preparePageContentForSave, validateContent } from "@get-on/blocks";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentTeam } from "@/lib/team";
import { runTask } from "./pipeline";
import {
  applyTemplateSlots,
  batchTemplateSlots,
  collectTemplateSlots,
  type PageRow,
  type TemplateSlot,
} from "./template-slots";
import type { TemplateFillDraft } from "./template-schema";

export type TemplateFillActionResult =
  | { ok: true; requestId: string; credits: number; changed: number; warnings?: string[] }
  | { ok: false; code: AiErrorCode | "AUTH" | "FORBIDDEN"; message: string };

const MAX_BATCH_PAYLOAD_CHARS = 20000;

export function splitOversizedBatches(
  batches: TemplateSlot[][],
  maxSerializedChars = MAX_BATCH_PAYLOAD_CHARS,
): TemplateSlot[][] {
  const out: TemplateSlot[][] = [];
  const queue: TemplateSlot[][] = [...batches];
  while (queue.length > 0) {
    const batch = queue.shift()!;
    if (batch.length === 0) continue;
    const serialized = JSON.stringify({ slots: batch });
    if (serialized.length <= maxSerializedChars) {
      out.push(batch);
      continue;
    }
    if (batch.length === 1) {
      const only = batch[0]!;
      const overhead = JSON.stringify({ slots: [{ id: only.id, text: "" }] }).length;
      const room = Math.max(80, maxSerializedChars - overhead - 16);
      out.push([{ id: only.id, text: only.text.slice(0, room) }]);
      continue;
    }
    const mid = Math.ceil(batch.length / 2);
    queue.unshift(batch.slice(0, mid), batch.slice(mid));
  }
  return out;
}

export async function fillTemplateTextWithAi(input: {
  projectId: string;
  notes?: string;
  taskId?: Extract<AiTaskId, "template.fill" | "site.generate">;
  compact?: boolean;
  context?: string;
  actor?: { teamId: string; userId: string; role: string };
}): Promise<TemplateFillActionResult> {
  const actor = input.actor
    ? input.actor
    : await getCurrentTeam().then((current) =>
        current
          ? { teamId: current.team.teamId, userId: current.user.id, role: current.team.role }
          : null,
      );
  if (!actor) {
    return { ok: false, code: "AUTH", message: "Please sign in again." };
  }
  if (!["owner", "admin", "editor"].includes(actor.role)) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "Only editors, admins and the owner can use AI here.",
    };
  }

  const notes = (input.notes ?? "").trim();
  if (notes.length > 2000) {
    return {
      ok: false,
      code: "AI_TOO_LONG",
      message: "That is too long. Keep your notes under 2,000 characters.",
    };
  }
  const context = (input.context ?? "").trim();
  if (context.length > 4000) {
    return {
      ok: false,
      code: "AI_TOO_LONG",
      message: "That design description is too long for AI to use at once.",
    };
  }

  const reader = input.actor ? createAdminClient() : await createClient();
  const { data, error } = await reader
    .from("pages")
    .select("id, blocks, revision")
    .eq("project_id", input.projectId)
    .order("position", { ascending: true });
  if (error) {
    return {
      ok: false,
      code: "AI_PROVIDER_ERROR",
      message: "We could not read your pages. Try again.",
    };
  }

  const rawRows = (data ?? []) as Array<{ id: string; blocks: unknown; revision?: number | null }>;
  const pages = rawRows as PageRow[];
  const revisionByPageId = new Map<string, number>();
  for (const row of rawRows) {
    revisionByPageId.set(row.id, Number(row.revision ?? 0));
  }
  if (pages.length === 0) {
    return {
      ok: false,
      code: "AI_BAD_RESULT",
      message: "Add a page before asking AI to write.",
    };
  }

  const plan = collectTemplateSlots(pages);
  if (plan.slots.length === 0) {
    return {
      ok: false,
      code: "AI_BAD_RESULT",
      message: "We could not find any text for AI to rewrite.",
    };
  }

  const batches = splitOversizedBatches(
    batchTemplateSlots(plan.slots, { compact: input.compact }),
  );
  const replacements = new Map<string, string>();
  const warnings: string[] = [];
  let totalCredits = 0;
  let succeededBatches = 0;
  let lastRequestId = "";
  let firstFailure: TemplateFillActionResult | null = null;
  const userPrompt = [
    context,
    notes ||
      "Rewrite the sample template text so it fits this business. Use the business facts and writing style.",
  ]
    .filter(Boolean)
    .join("\n\n");

  for (let index = 0; index < batches.length; index += 1) {
    const batch = batches[index]!;
    const existingText = JSON.stringify({ slots: batch });

    const result = await runTask(input.taskId ?? "template.fill", {
      teamId: actor.teamId,
      userId: actor.userId,
      projectId: input.projectId,
      userInput:
        batches.length > 1
          ? `${userPrompt}\n\nPart ${index + 1} of ${batches.length}.`
          : userPrompt,
      existingText,
      expectedSlots: batch.map((slot) => slot.id),
    });
    if (!result.ok) {
      if (!firstFailure) firstFailure = result;
      warnings.push(
        `Section group ${index + 1} of ${batches.length} could not be rewritten (${result.message}).`,
      );
      if (
        succeededBatches === 0 &&
        ["AI_DISABLED", "AI_PLAN_INACTIVE", "AI_CREDITS", "AI_NOT_CONFIGURED"].includes(result.code)
      ) {
        return result;
      }
      continue;
    }

    succeededBatches += 1;
    totalCredits += result.credits;
    lastRequestId = result.requestId;
    const draft = result.data as TemplateFillDraft;
    for (const slot of draft.slots) {
      replacements.set(slot.id, slot.text);
    }
  }

  if (succeededBatches === 0) {
    return (
      firstFailure ?? {
        ok: false,
        code: "AI_BAD_RESULT",
        message: "AI could not rewrite your page text. Try again.",
      }
    );
  }

  const applied = applyTemplateSlots(pages, plan, replacements);
  const writer = input.actor ? createAdminClient() : await createClient();

  for (const page of applied.pages) {
    if (page.changed === 0) continue;
    let payloadToSave: unknown = page.blocks;
    if (isPageContentV5(page.blocks)) {
      const prepared = preparePageContentForSave(page.blocks);
      if (!prepared.ok) {
        return {
          ok: false,
          code: "AI_BAD_RESULT",
          message: "AI produced invalid page content. Try again from the page editor.",
        };
      }
      payloadToSave = prepared.content;
    } else {
      const checked = validateContent(page.blocks);
      if (!checked.ok) {
        return {
          ok: false,
          code: "AI_BAD_RESULT",
          message: "AI produced invalid page blocks. Try again from the page editor.",
        };
      }
    }

    const expectedRevision = revisionByPageId.get(page.id) ?? 0;
    const updateError = input.actor
      ? (
          await writer
            .from("pages")
            .update({
              blocks: payloadToSave,
              revision: expectedRevision + 1,
              updated_by: actor.userId,
            })
            .eq("id", page.id)
            .eq("project_id", input.projectId)
            .eq("revision", expectedRevision)
            .select("id")
            .single()
        ).error
      : (
          await writer.rpc("save_page_content", {
            p_page_id: page.id,
            p_content: payloadToSave,
            p_expected_revision: expectedRevision,
          })
        ).error;
    if (updateError) {
      const isConflict = updateError.message?.includes("REVISION_CONFLICT");
      return {
        ok: false,
        code: "AI_PROVIDER_ERROR",
        message: isConflict
          ? "A page changed while AI was writing. Reload and try saving again."
          : "Your design is ready, but some AI text could not be saved. Try again from the page editor.",
      };
    }
  }

  return {
    ok: true,
    requestId: lastRequestId,
    credits: totalCredits,
    changed: applied.changed,
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}
