import type { AiErrorCode, AiTaskId } from "@get-on/ai";
import { createClient } from "@/lib/supabase/server";
import { getCurrentTeam } from "@/lib/team";
import { runTask } from "./pipeline";
import {
  applyTemplateSlots,
  batchTemplateSlots,
  collectTemplateSlots,
  type PageRow,
} from "./template-slots";
import type { TemplateFillDraft } from "./template-schema";

export type TemplateFillActionResult =
  | { ok: true; requestId: string; credits: number; changed: number }
  | { ok: false; code: AiErrorCode | "AUTH" | "FORBIDDEN"; message: string };

export async function fillTemplateTextWithAi(input: {
  projectId: string;
  notes?: string;
  taskId?: Extract<AiTaskId, "template.fill" | "site.generate">;
  compact?: boolean;
  context?: string;
}): Promise<TemplateFillActionResult> {
  const current = await getCurrentTeam();
  if (!current) {
    return { ok: false, code: "AUTH", message: "Please sign in again." };
  }
  if (!["owner", "admin", "editor"].includes(current.team.role)) {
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

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("pages")
    .select("id, blocks")
    .eq("project_id", input.projectId)
    .order("position", { ascending: true });
  if (error) {
    return {
      ok: false,
      code: "AI_PROVIDER_ERROR",
      message: "We could not read your pages. Try again.",
    };
  }

  const pages = (data ?? []) as PageRow[];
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

  const batches = batchTemplateSlots(plan.slots, { compact: input.compact });
  const replacements = new Map<string, string>();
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
    if (existingText.length > 20000) continue;

    const result = await runTask(input.taskId ?? "template.fill", {
      teamId: current.team.teamId,
      userId: current.user.id,
      projectId: input.projectId,
      userInput:
        batches.length > 1
          ? `${userPrompt}\n\nPart ${index + 1} of ${batches.length}.`
          : userPrompt,
      existingText,
    });
    if (!result.ok) {
      if (!firstFailure) firstFailure = result;
      if (succeededBatches === 0 && ["AI_DISABLED", "AI_PLAN_INACTIVE", "AI_CREDITS", "AI_NOT_CONFIGURED"].includes(result.code)) {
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

  for (const page of applied.pages) {
    if (page.changed === 0) continue;
    const { error: updateError } = await supabase
      .from("pages")
      .update({ blocks: page.blocks })
      .eq("id", page.id)
      .eq("project_id", input.projectId);
    if (updateError) {
      return {
        ok: false,
        code: "AI_PROVIDER_ERROR",
        message:
          "Your design is ready, but some AI text could not be saved. Try again from the page editor.",
      };
    }
  }

  return {
    ok: true,
    requestId: lastRequestId,
    credits: totalCredits,
    changed: applied.changed,
  };
}
