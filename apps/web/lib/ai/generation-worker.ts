import { AiError } from "@get-on/ai";
import { validateContent } from "@get-on/blocks";
import { runSeoChecks } from "@/lib/settings/seo-checks";
import { runTask, type Admin } from "./pipeline";
import { collectTemplateSlots, applyTemplateSlots } from "./template-slots";
import { wakeGeneration } from "./generation-queue";
import { scanOutput } from "./guards";

type Job = {
  id: string;
  team_id: string;
  user_id: string;
  project_id: string;
  lease: string;
  completed: number;
  total: number;
  attempts: number;
  retries: number;
  context: string;
  batches: string[][];
  revisions: Record<string, number>;
};
type Page = {
  id: string;
  title: string;
  path: string;
  blocks: unknown;
  revision: number;
  seo_title: string;
  seo_description: string;
  is_homepage: boolean;
};

export async function runGeneration(admin: Admin) {
  const { data, error } = await admin.rpc("claim_site_generation");
  if (error) throw error;
  const job = data?.[0] as Job | undefined;
  if (!job) return { claimed: false };
  const lease = admin.from("site_generation_jobs");
  const heartbeat = setInterval(() => {
    void admin
      .from("site_generation_jobs")
      .update({
        available_at: new Date(Date.now() + 150000).toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", job.id)
      .eq("lease", job.lease)
      .then(
        () => undefined,
        () => undefined,
      );
  }, 30000);
  let failure = "";
  try {
    const result = await admin
      .from("pages")
      .select(
        "id,title,path,blocks,revision,seo_title,seo_description,is_homepage",
      )
      .eq("project_id", job.project_id)
      .order("position");
    if (result.error) throw result.error;
    const pages = result.data as Page[];
    const plan = collectTemplateSlots(pages,{maxTotalChars:Infinity});
    const keys = job.batches[job.completed]!;
    const slots = keys.map((key, i) => {
      const ref = plan.refs.get(key);
      const page = pages.find((p) => p.id === ref?.pageId);
      if (!ref || !page || job.revisions[page.id] !== page.revision)
        throw new Error("REVISION_CONFLICT");
      const block = Array.isArray(page.blocks)
        ? page.blocks.find((b) => b.id === ref.blockId)
        : null;
      return {
        id: `s${i}`,
        page: page.title,
        section: block?.type,
        field: ref.path.slice(1).join("."),
        max: ref.maxLength,
        text: plan.slots.find((s) => s.id === key)!.text.slice(0, 80),
      };
    });
    const output = await runTask("site.generate", {
      teamId: job.team_id,
      userId: job.user_id,
      projectId: job.project_id,
      idempotencyKey: `site:${job.lease}`,
      userInput: `${job.context}\nPart ${job.completed + 1} of ${job.total}. Respect each field's purpose and max length.`,
      existingText: JSON.stringify({ slots }),
      expectedSlots: slots.map((s) => s.id),
      async commitBatch(draft, requestId, credits) {
        const replacements = new Map(
          draft.slots.map((s) => [keys[Number(s.id.slice(1))]!, s.text]),
        );
        const applied = applyTemplateSlots(pages, plan, replacements);
        if (applied.changed !== keys.length) throw new AiError("AI_BAD_RESULT");
        const writes = applied.pages
          .filter((p) => p.changed)
          .map((p) => {
            if (!validateContent(p.blocks).ok)
              throw new AiError("AI_BAD_RESULT");
            const page = pages.find((row) => row.id === p.id)!;
            const oldDescription = page.seo_description;
            const copy = collectTemplateSlots([p])
              .slots.map((s) => s.text.trim())
              .filter((text) => text.length >= 30 && !text.includes("{{"));
            const description = copy.length
              ? `${page.seo_title}: ${copy.join(" ")}`
                  .replace(/\s+/g, " ")
                  .slice(0, 160)
              : oldDescription;
            page.seo_description = description;
            page.blocks = p.blocks;
            return { id: p.id, blocks: p.blocks, description, oldDescription };
          });
        const checks = runSeoChecks({
          pages: pages.map((p) => ({
            id: p.id,
            title: p.title,
            seoTitle: p.seo_title,
            seoDescription: p.seo_description,
            isHome: p.is_homepage,
          })),
        })
          .filter((c) => c.id.startsWith("pages_") && c.status !== "ok")
          .map((c) => c.detail);
        for (const page of pages) {
          if (!Array.isArray(page.blocks)) continue;
          const headings = page.blocks.filter(
            (b) => b.type === "hero" && b.props?.heading,
          );
          if (headings.length !== 1)
            checks.push(`Review the main heading on ${page.title}.`);
          const flags=scanOutput(JSON.stringify(page.blocks));
          if(flags.factClaims.length)checks.push(`Confirm factual claims on ${page.title}.`);
          if (
            flags.sampleClaims.length ||
            page.blocks.some(
              (b) =>
                b.sampleOnly ||
                b.slotMeta?.sampleOnly ||
                /\{\{[^}]+\}\}/.test(JSON.stringify(b)),
            )
          )
            checks.push(`Replace sample content on ${page.title}.`);
          if (
            page.blocks.some((b) =>
              Object.values(b.props ?? {}).some((value) => {
                const url = (value as { url?: unknown } | null)?.url;
                return (
                  typeof url === "string" &&
                  url.startsWith("/") &&
                  !pages.some((p) => p.path === url.split(/[?#]/)[0])
                );
              }),
            )
          )
            checks.push(`Check the links on ${page.title}.`);
        }
        const committed = await admin.rpc("commit_site_batch", {
          p_job: job.id,
          p_lease: job.lease,
          p_request: requestId,
          p_actual: credits,
          p_pages: writes,
          p_checks: checks,
        });
        if (committed.error) {
          if (committed.error.message.includes("REVISION_CONFLICT"))
            failure = "REVISION_CONFLICT";
          throw new AiError("AI_PROVIDER_ERROR");
        }
        return Number(committed.data);
      },
    });
    if (!output.ok) failure ||= output.code;
  } catch (error) {
    failure =
      error instanceof Error && error.message === "REVISION_CONFLICT"
        ? error.message
        : "AI_PROVIDER_ERROR";
  } finally {
    clearInterval(heartbeat);
  }
  if (failure) {
    const retry =
      job.attempts < 3 &&
      [
        "AI_BUSY",
        "AI_TIMEOUT",
        "AI_PROVIDER_ERROR",
        "AI_BAD_RESULT",
        "AI_RATE_LIMIT",
      ].includes(failure);
    const delay = 5 * 2 ** job.attempts;
    const { error: saveError } = await lease
      .update({
        status: retry ? "queued" : job.completed ? "partial" : "failed",
        error_code: failure,
        retries: job.retries + Number(retry),
        updated_at: new Date().toISOString(),
        available_at: new Date(Date.now() + delay * 1000).toISOString(),
      })
      .eq("id", job.id)
      .eq("lease", job.lease);
    if (saveError) throw saveError;
    if (retry) await wakeGeneration(delay);
  } else if (job.completed + 1 < job.total) await wakeGeneration();
  return { claimed: true, failure: failure || null };
}
