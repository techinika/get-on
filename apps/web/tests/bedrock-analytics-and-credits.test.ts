import { describe, expect, it, vi } from "vitest";
import { aggregateBedrockAnalytics, percentile } from "@/lib/ai/analytics";
import { validateCreditGrantReason } from "@/lib/credit-reasons";

const grantRpcMock = vi.hoisted(() => vi.fn());

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
}));

vi.mock("@/lib/admin", () => ({
  requireStaffAction: vi.fn(async () => ({ userId: "staff-1", role: "super_admin" })),
  grantTeamAiCredits: grantRpcMock,
  saveAiSettings: vi.fn(),
  setAssistantEnabled: vi.fn(),
  toggleAiModel: vi.fn(),
}));

import { grantAiCredits } from "@/app/admin/(console)/ai/actions";

describe("Bedrock latency and token consumption analytics", () => {
  it("computes percentiles accurately across empty, single, and sorted inputs", () => {
    expect(percentile([], 0.5)).toBeNull();
    expect(percentile([420], 0.95)).toBe(420);
    expect(percentile([100, 200, 300, 400], 0.5)).toBe(250);
    expect(percentile([100, 200, 300, 400, 1000], 0.95)).toBe(880);
  });

  it("aggregates latency percentiles, token counts, costs, and tasks strictly for Bedrock models", () => {
    const overview = aggregateBedrockAnalytics({
      window: "7d",
      usdPerNeuron: 0.000011,
      models: [
        {
          id: "bedrock-writer-pro",
          model_id: "us.anthropic.claude-sonnet-4-5-20250929-v1:0",
          provider: "bedrock",
          enabled: true,
        },
        {
          id: "bedrock-writer-fast",
          model_id: "us.anthropic.claude-haiku-4-5-20251001-v1:0",
          provider: "bedrock",
          enabled: true,
        },
        {
          id: "writer-fast",
          model_id: "@cf/meta/llama-3.2-3b-instruct",
          provider: "workers-ai",
          enabled: true,
        },
      ],
      rows: [
        {
          id: "req-1",
          task: "site.generate",
          status: "succeeded",
          model_ids: ["bedrock-writer-pro"],
          charged_credits: 4,
          latency_ms: 1200,
          usage: {
            inputTokens: 1500,
            outputTokens: 900,
            moderationInputTokens: 300,
            moderationOutputTokens: 20,
            moderationTotalTokens: 320,
            totalTokens: 2720,
            totalNeurons: 18000,
          },
        },
        {
          id: "req-2",
          task: "site.generate",
          status: "partial",
          model_ids: ["us.anthropic.claude-sonnet-4-5-20250929-v1:0"],
          charged_credits: 3,
          latency_ms: 2400,
          usage: {
            inputTokens: 1000,
            outputTokens: 600,
            totalNeurons: 12000,
          },
        },
        {
          id: "req-3",
          task: "agent.chat",
          status: "failed",
          model_ids: ["bedrock-writer-pro", "bedrock-writer-fast"],
          charged_credits: 0,
          latency_ms: 600,
          usage: {
            inputTokens: 400,
            outputTokens: 0,
            moderationInputTokens: 100,
            moderationOutputTokens: 5,
            totalNeurons: 400,
          },
        },
        {
          id: "req-4",
          task: "agent.chat",
          status: "refused",
          model_ids: ["bedrock-writer-fast"],
          charged_credits: 0,
          latency_ms: null,
          usage: {
            inputTokens: 0,
            outputTokens: 0,
            moderationInputTokens: 120,
            moderationOutputTokens: 10,
            moderationTotalTokens: 130,
            totalTokens: 130,
            totalNeurons: 150,
          },
        },
        {
          id: "req-non-bedrock",
          task: "text.write",
          status: "succeeded",
          model_ids: ["writer-fast"],
          charged_credits: 1,
          latency_ms: 150,
          usage: {
            inputTokens: 9999,
            outputTokens: 9999,
            totalTokens: 19998,
            totalNeurons: 9999,
          },
        },
      ],
    });

    // Non-Bedrock row is excluded from totals
    expect(overview.totals.requests).toBe(4);
    expect(overview.totals.succeeded).toBe(2);
    expect(overview.totals.failed).toBe(1);
    expect(overview.totals.refused).toBe(1);
    expect(overview.totals.successRatePct).toBe(50);
    expect(overview.totals.latencySamples).toBe(3);
    expect(overview.totals.avgLatencyMs).toBe(1400);
    expect(overview.totals.p50LatencyMs).toBe(1200);
    expect(overview.totals.p95LatencyMs).toBe(2280);
    expect(overview.totals.minLatencyMs).toBe(600);
    expect(overview.totals.maxLatencyMs).toBe(2400);

    // Tokens & neurons
    expect(overview.totals.inputTokens).toBe(2900);
    expect(overview.totals.outputTokens).toBe(1500);
    expect(overview.totals.moderationTotalTokens).toBe(555);
    expect(overview.totals.totalTokens).toBe(4955);
    expect(overview.totals.totalNeurons).toBe(30550);
    expect(overview.totals.chargedCredits).toBe(7);
    expect(overview.totals.estimatedUsd).toBe(Number((30550 * 0.000011).toFixed(4)));

    // Per-model attribution (fallback counts on active model only)
    const pro = overview.byModel.find((m) => m.id === "bedrock-writer-pro");
    expect(pro?.requests).toBe(2);
    expect(pro?.avgLatencyMs).toBe(1800);
    expect(pro?.inputTokens).toBe(2500);
    expect(pro?.outputTokens).toBe(1500);

    const fast = overview.byModel.find((m) => m.id === "bedrock-writer-fast");
    expect(fast?.requests).toBe(2);
    expect(fast?.fallbacks).toBe(1);
    expect(fast?.latencySamples).toBe(1);

    // Task grouping
    const siteGen = overview.byTask.find((t) => t.task === "site.generate");
    expect(siteGen?.requests).toBe(2);
    expect(siteGen?.totalTokens).toBe(4320);
    expect(siteGen?.chargedCredits).toBe(7);
  });

  it("recognizes Z.AI, Moonshot AI, and Qwen3 Bedrock models and omits zero-request disabled and legacy seed rows", () => {
    const overview = aggregateBedrockAnalytics({
      window: "7d",
      models: [
        {
          id: "bedrock-glm-5",
          model_id: "zai.glm-5",
          provider: "bedrock",
          enabled: true,
        },
        {
          id: "bedrock-qwen3-coder-480b",
          model_id: "qwen.qwen3-coder-480b-a35b-v1:0",
          provider: "bedrock",
          enabled: false,
        },
      ],
      rows: [
        {
          id: "r-zai",
          task: "page.generate",
          status: "succeeded",
          model_ids: ["zai.glm-5"],
          latency_ms: 950,
          usage: { inputTokens: 800, outputTokens: 400, totalTokens: 1200, totalNeurons: 2880 },
        },
        {
          id: "r-kimi",
          task: "agent.chat",
          status: "succeeded",
          model_ids: ["global.moonshotai.kimi-k3.1"],
          latency_ms: 700,
          usage: { inputTokens: 200, outputTokens: 100, totalTokens: 300, totalNeurons: 900 },
        },
      ],
    });

    expect(overview.totals.requests).toBe(2);
    expect(overview.byModel.some((m) => m.id === "bedrock-glm-5" && m.requests === 1)).toBe(
      true,
    );
    expect(
      overview.byModel.some((m) => m.awsModelId === "global.moonshotai.kimi-k3.1"),
    ).toBe(true);
    expect(overview.byModel.some((m) => m.id === "bedrock-qwen3-coder-480b")).toBe(false);
    expect(overview.byModel.some((m) => m.id === "bedrock-writer-pro")).toBe(false);
  });
});

describe("free credit grant reason validation", () => {
  it("rejects empty, whitespace-only, short, or meaningless reasons", () => {
    expect(validateCreditGrantReason("")).toMatchObject({ ok: false });
    expect(validateCreditGrantReason("   \t\n ")).toMatchObject({ ok: false });
    expect(validateCreditGrantReason("ab")).toMatchObject({ ok: false });
    expect(validateCreditGrantReason("...")).toMatchObject({ ok: false });
    expect(validateCreditGrantReason("aaaa")).toMatchObject({ ok: false });
  });

  it("normalises whitespace and accepts descriptive reasons", () => {
    expect(validateCreditGrantReason("  Trial   goodwill   credit  ")).toEqual({
      ok: true,
      reason: "Trial goodwill credit",
    });
  });

  it("blocks grantAiCredits when reason is missing or trivial and passes trimmed reason when valid", async () => {
    grantRpcMock.mockReset();
    grantRpcMock.mockResolvedValue({ ok: true, bucket_id: "b-1", balance: 150 });

    const invalidForm = new FormData();
    invalidForm.set("team_id", "team-1");
    invalidForm.set("credits", "50");
    invalidForm.set("reason", "...");
    const invalidResult = await grantAiCredits(invalidForm);
    expect(invalidResult.ok).toBe(false);
    expect(grantRpcMock).not.toHaveBeenCalled();

    const validForm = new FormData();
    validForm.set("team_id", "team-1");
    validForm.set("credits", "50");
    validForm.set("reason", "  Beta launch free credits  ");
    const validResult = await grantAiCredits(validForm);
    expect(validResult.ok).toBe(true);
    expect(grantRpcMock).toHaveBeenCalledWith({
      teamId: "team-1",
      credits: 50,
      reason: "Beta launch free credits",
      expiresAt: null,
    });
  });
});
