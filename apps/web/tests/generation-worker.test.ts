import { beforeEach, describe, expect, it, vi } from "vitest";
import { AI_TASKS } from "@get-on/ai";
import { planSite } from "@/lib/agent/site-generation";
import { repairSlots, slotProblems } from "@/lib/ai/template-schema";
import { runGeneration } from "@/lib/ai/generation-worker";
import { runTask, type Admin } from "@/lib/ai/pipeline";
import { wakeGeneration } from "@/lib/ai/generation-queue";
import { collectTemplateSlots } from "@/lib/ai/template-slots";

vi.mock("@/lib/ai/generation-queue", () => ({ wakeGeneration: vi.fn() }));
vi.mock("@/lib/ai/pipeline", () => ({ runTask: vi.fn() }));
const owner = {
  role: "owner",
  teamId: "team",
  userId: "owner",
  teamName: "Coffee",
  planId: "pro",
} as const;
const brief = {
  name: "Coffee",
  businessType: "restaurant",
  address: "coffee-test",
  about: "We roast and deliver coffee locally.",
  includeContactForm: true,
  includeSubscribeForm: true,
  showcase: true,
};

describe("website planning", () => {
  it("keeps specialty pages and quotes the actual number of batches", () => {
    const draft = planSite(owner, brief);
    expect(draft.pages.map((p) => p.path)).toContain("/menu");
    expect(draft.batches.length).toBeGreaterThan(1);
    expect(draft.budget).toBe(
      draft.batches.length * AI_TASKS["site.generate"].capCredits,
    );
    expect(draft.batches.flat()).toEqual(
      collectTemplateSlots(draft.pages).slots.map((s) => s.id),
    );
    expect(new Set(draft.pages.map((p) => p.seo_description)).size).toBe(
      draft.pages.length,
    );
  });
  it("respects the database page and plugin limits and editor permissions", () => {
    const limited = planSite(owner, brief, {
      maxPagesPerSite: 1,
      maxPlugins: 1,
    });
    expect(limited.pages).toHaveLength(1);
    expect(limited.plugins).toHaveLength(1);
    const editor = planSite({ ...owner, role: "editor" }, brief);
    expect(editor.plugins).toEqual([]);
    expect(JSON.stringify(editor.pages)).not.toMatch(
      /"type":"(contact-form|subscribe-form|showcase)"/,
    );
  });
  it("creates custom pages, sections and colors without accepting arbitrary blocks", () => {
    const draft = planSite(owner, {
      ...brief,
      customPages: ["Coffee lessons", "Contact"],
      homeSections: ["menu", "steps"],
      designPrefs: { primary: "#178249" },
    });
    expect(draft.pages.map((p) => p.path)).toEqual([
      "/",
      "/coffee-lessons",
      "/contact",
    ]);
    expect(draft.theme.colors?.primary).toBe("#178249");
    expect(draft.pages[0]?.blocks).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: "steps" })]),
    );
    expect(() =>
      planSite(owner, { ...brief, homeSections: ["html" as "text"] }),
    ).toThrow();
  });
  it("repairs missing, ambiguous and blank fields without discarding good copy", () => {
    const expected = ["a", "b", "c", "d"];
    const partial = {
      slots: [
        { id: "a", text: "Welcome" },
        { id: "b", text: "One" },
        { id: "b", text: "Two" },
        { id: "c", text: "  " },
        { id: "extra", text: "Discard" },
      ],
    };
    expect(slotProblems(expected, partial)).not.toHaveLength(0);
    expect(repairSlots(expected, partial)).toEqual({
      kept: [partial.slots[0]],
      missing: ["b", "c", "d"],
    });
  });
});

function fixture(completed = 0, attempts = 1) {
  const draft = planSite(owner, brief);
  const pages = draft.pages.map((p) => ({ ...p, revision: 1 }));
  const job = {
    ...draft,
    completed,
    attempts,
    retries: 0,
    total: draft.batches.length,
    project_id: draft.id,
    team_id: owner.teamId,
    user_id: owner.userId,
    lease: "lease",
    revisions: Object.fromEntries(pages.map((p) => [p.id, 1])),
  };
  const update = vi.fn(() => ({
    eq: () => ({ eq: async () => ({ error: null }) }),
  }));
  const rpc = vi.fn(async (name: string) =>
    name === "claim_site_generation" ? { data: [job] } : { data: 2 },
  );
  const admin = {
    rpc,
    from: () => ({
      select: () => ({ eq: () => ({ order: async () => ({ data: pages }) }) }),
      update,
    }),
  } as unknown as Admin;
  return { admin, update, rpc, job, pages };
}
describe("background draft writing", () => {
  beforeEach(() => vi.clearAllMocks());
  it("commits only the outstanding batch and schedules the next one", async () => {
    const { admin, rpc, job } = fixture();
    vi.mocked(runTask).mockImplementationOnce(async (_, input) => {
      const slots = input.expectedSlots!.map((id) => ({
        id,
        text: "Visit our coffee shop to discover our local selection.",
      }));
      expect(input.idempotencyKey).toBe("site:lease");
      await input.commitBatch!({ slots }, "request", 2);
      return {
        ok: true,
        credits: 2,
        requestId: "request",
        data: { slots },
        text: "",
        status: "succeeded",
        flags: {} as never,
      };
    });
    expect(await runGeneration(admin)).toMatchObject({ failure: null });
    expect(rpc).toHaveBeenCalledWith(
      "commit_site_batch",
      expect.objectContaining({
        p_job: job.id,
        p_lease: job.lease,
        p_request: "request",
        p_actual: 2,
      }),
    );
    expect(wakeGeneration).toHaveBeenCalledOnce();
  });
  it("backs off on timeouts and pauses after three attempts", async () => {
    vi.mocked(runTask).mockResolvedValue({
      ok: false,
      code: "AI_TIMEOUT",
      message: "timeout",
    });
    const first = fixture(1);
    await runGeneration(first.admin);
    expect(first.update).toHaveBeenCalledWith(
      expect.objectContaining({ status: "queued" }),
    );
    expect(wakeGeneration).toHaveBeenCalledWith(10);
    const last = fixture(1, 3);
    await runGeneration(last.admin);
    expect(last.update).toHaveBeenCalledWith(
      expect.objectContaining({ status: "partial" }),
    );
    expect(wakeGeneration).toHaveBeenCalledOnce();
  });
  it("does not send an edited page to the provider", async () => {
    const { admin, pages } = fixture();
    pages[0]!.revision++;
    expect(await runGeneration(admin)).toMatchObject({
      failure: "REVISION_CONFLICT",
    });
    expect(runTask).not.toHaveBeenCalled();
  });
});
