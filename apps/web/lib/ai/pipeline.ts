import { createHash, randomUUID } from "node:crypto";
import {
  AI_ERROR_CODES,
  AI_TASKS,
  AiError,
  actualCredits,
  aiErrorMessage,
  buildRequestUsage,
  composePrompt,
  estimateCredits,
  estimateTokens,
  isAiError,
  modelFor,
  reserveCredits,
  type AiErrorCode,
  type AiMessage,
  type AiModel,
  type AiTaskId,
  type AiUsage,
  type SkillBlock,
} from "@get-on/ai";
import { PLAN_BY_ID, type PlanId } from "@/lib/plans";
import { createAdminClient } from "@/lib/supabase/admin";
import { aiConfig, hasAiProviderCredentials } from "./config";
import {
  hasInjectionAttempt,
  sanitiseText,
  scanOutput,
  type AiFlags,
} from "./guards";
import { ensureTeamMonthlyCredits } from "./jobs";
import { syncTeamPlanCache } from "@/lib/quotas";
import { createAiProvider } from "./provider-factory";
import {
  ensureFreeGrant,
  loadAiModels,
  loadAiSettings,
  loadBrandContext,
  loadDailyUsage,
  loadPlatformUsage,
  loadSkills,
} from "./settings";
import {
  structuredTask,
  structuredTaskForContext,
  textTask,
  visionTask,
  type TaskConfig,
} from "./tasks";
import {
  DEFAULT_PROMPT_TUNING,
  compileTuningInstructions,
  mergePromptTuning,
  resolveGenerationParams,
  type PromptTuningConfig,
} from "./prompt-tuning";
import {
  extractSubscribeData,
  isSubscribePluginEnabled,
} from "@/lib/subscribe/store";
import { isShowcasePluginEnabled } from "@/lib/showcase/store";

import { repairSlots,slotProblems, type TemplateFillDraft } from "./template-schema";

export type Admin = ReturnType<typeof createAdminClient>;

export type RunTextTaskInput = {
  taskId: AiTaskId;
  teamId: string;
  userId: string;
  projectId?: string | null;
  userInput: string;
  existingText?: string;
  idempotencyKey?: string;
  expectedSlots?: string[];
  // Server-only transaction boundary: moderated page changes and settlement.
  commitBatch?: (data: TemplateFillDraft, requestId: string, credits: number) => Promise<number>;
  image?: { base64: string; mime: string };
  tuningOverride?: Partial<PromptTuningConfig>;
};

export type RunTextTaskSuccess = {
  ok: true;
  requestId: string;
  text: string;
  credits: number;
  flags: AiFlags;
  status: "succeeded" | "partial";
  data?: unknown;
};

export type RunTextTaskFailure = {
  ok: false;
  requestId?: string;
  code: AiErrorCode;
  message: string;
  details?: Record<string, string | number>;
};

export type RunTextTaskResult = RunTextTaskSuccess | RunTextTaskFailure;

export function numeric(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

export function failure(error: unknown, requestId?: string): RunTextTaskFailure {
  const ai = isAiError(error)
    ? error
    : new AiError("AI_PROVIDER_ERROR", { cause: error });
  return {
    ok: false,
    requestId,
    code: ai.code,
    message: aiErrorMessage(ai.code, ai.details),
    details: ai.details,
  };
}

function sanitizeErrorText(raw: string): string {
  return raw
    .replace(/Bearer\s+[A-Za-z0-9._+/=-]+/gi, "Bearer [redacted]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 280);
}

export function buildErrorFlags(error: AiError): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  if (typeof error.details.reason === "string" && error.details.reason) {
    out.errorReason = error.details.reason;
  }
  if (error.providerCode) {
    out.providerCode = sanitizeErrorText(error.providerCode);
  }
  if (typeof error.status === "number" && error.status > 0) {
    out.errorStatus = error.status;
  }
  const causeMsg = error.cause instanceof Error ? error.cause.message : undefined;
  const msg = error.message && error.message !== error.code ? error.message : causeMsg;
  if (msg) {
    out.errorMessage = sanitizeErrorText(msg);
  }
  return out;
}

function logTaskFailure(
  taskId: AiTaskId,
  requestId: string | undefined,
  error: unknown,
  stage: string,
): void {
  const ai = isAiError(error)
    ? error
    : new AiError("AI_PROVIDER_ERROR", { cause: error });
  console.error("[ai] task failed", {
    task: taskId,
    requestId,
    stage,
    code: ai.code,
    ...(ai.status ? { status: ai.status } : {}),
    ...(ai.providerCode ? { providerCode: sanitizeErrorText(ai.providerCode) } : {}),
    ...(ai.message !== ai.code ? { message: sanitizeErrorText(ai.message) } : {}),
    reason: ai.details.reason ?? (ai.cause instanceof Error ? ai.cause.name : ai.code),
  });
}

export function mapDbError(error: { message?: string } | null): AiError {
  const message = error?.message ?? "";
  for (const code of AI_ERROR_CODES) {
    if (!message.includes(code)) continue;
    const need = Number(message.match(/need (\d+)/)?.[1]);
    const available = Number(message.match(/available (\d+)/)?.[1]);
    return new AiError(code, {
      cause: error,
      details:
        Number.isFinite(need) && Number.isFinite(available)
          ? { n: available, m: need }
          : undefined,
    });
  }
  return new AiError("AI_PROVIDER_ERROR", { cause: error });
}

export function gatewayMetadata(
  teamId: string,
  taskId: AiTaskId,
  requestId: string,
): Record<string, string> {
  return {
    team: createHash("sha256").update(teamId).digest("hex").slice(0, 16),
    task: taskId,
    request: requestId,
  };
}

export async function loadAccess(
  admin: Admin,
  teamId: string,
  userId: string,
): Promise<{ planId: PlanId; status: string }> {
  const { data: member } = await admin
    .from("team_members")
    .select("role")
    .eq("team_id", teamId)
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();
  if (
    !member ||
    !["owner", "admin", "editor"].includes(String(member.role))
  ) {
    throw new AiError("AI_PROVIDER_ERROR", {
      details: { reason: "not_allowed" },
    });
  }

  const { data, error } = await admin.rpc("billing_resolve_team", {
    p_team: teamId,
  });
  if (error) {
    throw new AiError("AI_PROVIDER_ERROR", {
      details: { reason: "plan_lookup_failed" },
    });
  }
  const access = (data ?? {}) as { plan_id?: string; status?: string };
  return {
    planId: ((access.plan_id as PlanId) ?? "free") satisfies PlanId,
    status: access.status ?? "free",
  };
}

export async function verifyProject(
  admin: Admin,
  teamId: string,
  projectId: string | null | undefined,
): Promise<void> {
  if (!projectId) return;
  const { data } = await admin
    .from("projects")
    .select("team_id, deleted_at")
    .eq("id", projectId)
    .maybeSingle();
  if (!data || data.team_id !== teamId || data.deleted_at) {
    throw new AiError("AI_PROVIDER_ERROR", {
      details: { reason: "project_not_found" },
    });
  }
}

export async function checkRateLimits(
  admin: Admin,
  teamId: string,
  userId: string,
): Promise<void> {
  const now = Date.now();
  const minuteAgo = new Date(now - 60 * 1000).toISOString();
  const hourAgo = new Date(now - 60 * 60 * 1000).toISOString();

  const [{ count: minuteCount }, { count: hourCount }] = await Promise.all([
    admin
      .from("ai_requests")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .gte("created_at", minuteAgo),
    admin
      .from("ai_requests")
      .select("id", { count: "exact", head: true })
      .eq("team_id", teamId)
      .gte("created_at", hourAgo),
  ]);

  if ((minuteCount ?? 0) >= 6 || (hourCount ?? 0) >= 60) {
    throw new AiError("AI_RATE_LIMIT");
  }
}

export async function countInFlightDailyRequests(
  admin: Admin,
  teamId: string,
): Promise<number> {
  const now = new Date();
  const dayStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  ).toISOString();
  const query = admin
    .from("ai_requests")
    .select("id", { count: "exact", head: true })
    .eq("team_id", teamId)
    .gte("created_at", dayStart) as unknown as {
    in?: (
      col: string,
      vals: string[],
    ) => PromiseLike<{ count: number | null; error?: unknown }>;
  };
  if (typeof query?.in !== "function") {
    return 0;
  }
  const { count, error } = await query.in("status", ["queued", "running"]);
  if (error) return 0;
  return count ?? 0;
}

export async function updateRequest(
  admin: Admin,
  requestId: string,
  values: Record<string, unknown>,
): Promise<void> {
  const { error } = await admin
    .from("ai_requests")
    .update(values)
    .eq("id", requestId);
  if (error) {
    console.error("[ai] could not update request", requestId, error);
  }
}

export async function releaseRequest(admin: Admin, requestId: string): Promise<void> {
  const { error } = await admin.rpc("ai_release", { p_request: requestId });
  if (error) {
    console.error("[ai] could not release request", requestId, error);
  }
}

export async function storePayload(
  admin: Admin,
  requestId: string,
  input: Record<string, unknown>,
  output: Record<string, unknown>,
  retentionDays: number,
): Promise<void> {
  const expiresAt = new Date(
    Date.now() + retentionDays * 24 * 60 * 60 * 1000,
  ).toISOString();
  const { error } = await admin.from("ai_payloads").upsert({
    request_id: requestId,
    input,
    output,
    expires_at: expiresAt,
  });
  if (error) {
    console.error("[ai] could not store payload", requestId, error);
  }
}

export async function recordUsage(
  admin: Admin,
  teamId: string,
  credits: number,
  neurons: number,
): Promise<void> {
  const { error } = await admin.rpc("ai_record_usage", {
    p_team: teamId,
    p_credits: credits,
    p_neurons: Math.round(neurons),
    p_requests: 1,
  });
  if (error) {
    console.error("[ai] could not record usage", teamId, error);
  }
}

export async function moderateText(
  provider: ReturnType<typeof createAiProvider>,
  modelId: string | undefined,
  text: string,
  timeoutMs: number,
  metadata: Record<string, string>,
): Promise<{ safe: boolean; categories: string[]; usage: AiUsage }> {
  if (!modelId) {
    throw new AiError("AI_PROVIDER_ERROR", {
      details: { reason: "guard_model_missing" },
    });
  }
  const result = await provider.moderate({
    modelId,
    text,
    timeoutMs,
    metadata,
  });
  const providerIn = result.usage?.inputTokens;
  const providerOut = result.usage?.outputTokens;
  const inputTokens =
    typeof providerIn === "number" && providerIn > 0 ? providerIn : estimateTokens(text);
  const outputTokens =
    typeof providerOut === "number" && providerOut > 0
      ? providerOut
      : Math.max(1, estimateTokens(result.categories.join(" ") || "safe"));
  return {
    safe: result.safe,
    categories: result.categories,
    usage: {
      inputTokens,
      outputTokens,
      totalTokens: result.usage?.totalTokens ?? inputTokens + outputTokens,
      ...(result.usage?.neurons !== undefined ? { neurons: result.usage.neurons } : {}),
      ...(providerIn === undefined || providerOut === undefined ? { tokensEstimated: true } : {}),
    },
  };
}

export function parseJsonValue(value: string): unknown {
  const trimmed = value.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  try {
    return JSON.parse(match?.[1] ?? trimmed);
  } catch {
    // A SyntaxError can include private generated text. Return a safe, repairable error.
    throw new AiError("AI_BAD_RESULT", { details: { reason: "invalid_json" } });
  }
}

function sanitiseDeep(value: unknown): unknown {
  if (typeof value === "string") return sanitiseText(value, 20000);
  if (Array.isArray(value)) return value.map(sanitiseDeep);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, entry]) => [
        key,
        sanitiseDeep(entry),
      ]),
    );
  }
  return value;
}

function addUsage(a: AiUsage, b: AiUsage): AiUsage {
  const inputTokens = (a.inputTokens ?? 0) + (b.inputTokens ?? 0) || undefined;
  const outputTokens = (a.outputTokens ?? 0) + (b.outputTokens ?? 0) || undefined;
  const images = (a.images ?? 0) + (b.images ?? 0) || undefined;
  const neurons = (a.neurons ?? 0) + (b.neurons ?? 0) || undefined;
  return {
    inputTokens,
    outputTokens,
    totalTokens:
      inputTokens !== undefined || outputTokens !== undefined
        ? (inputTokens ?? 0) + (outputTokens ?? 0)
        : undefined,
    images,
    neurons,
  };
}

export async function runTextTask(
  input: RunTextTaskInput,
): Promise<RunTextTaskResult> {
  return runTextTaskWithConfig(textTask(input.taskId), input);
}

async function runTextTaskWithConfig(
  rawTask: TaskConfig | null,
  input: RunTextTaskInput,
): Promise<RunTextTaskResult> {
  const config = aiConfig();
  const admin = createAdminClient();
  const deadline = input.commitBatch ? Date.now() + 95000 : Infinity;
  function remaining(ms: number) {
    const budget = Math.min(ms, deadline - Date.now());
    if (budget < 1000) throw new AiError("AI_TIMEOUT");
    return budget;
  }
  let requestId: string | undefined;
  let requestCreatedAt: number | undefined;
  let stage = "preflight";
  let task: TaskConfig | null = rawTask;

  try {
    if (!task) {
      throw new AiError("AI_PROVIDER_ERROR", {
        details: { reason: "unsupported_task" },
      });
    }
    if (!config.enabled) throw new AiError("AI_DISABLED");
    if (!hasAiProviderCredentials(config)) throw new AiError("AI_NOT_CONFIGURED");

    const settings = await loadAiSettings(admin);
    if (!settings.enabled) throw new AiError("AI_DISABLED");

    const { planId, status: accessStatus } = await loadAccess(admin, input.teamId, input.userId);
    if (accessStatus === "lapsed") {
      throw new AiError("AI_PLAN_INACTIVE");
    }
    await verifyProject(admin, input.teamId, input.projectId);
    if (
      input.projectId &&
      task.kind === "structured" &&
      (task.taskId === "page.generate" || task.taskId === "section.generate")
    ) {
      const { data: proj } = await admin
        .from("projects")
        .select("settings")
        .eq("id", input.projectId)
        .maybeSingle();
      const [subscribeEnabled, showcaseEnabled] = await Promise.all([
        isSubscribePluginEnabled(admin, input.projectId, proj?.settings),
        isShowcasePluginEnabled(admin, input.projectId, proj?.settings),
      ]);
      if (subscribeEnabled || showcaseEnabled) {
        const subscribeDefaults = subscribeEnabled
          ? extractSubscribeData(proj?.settings).settings
          : undefined;
        task = structuredTaskForContext(task, {
          subscribeEnabled,
          subscribeDefaults,
          showcaseEnabled,
        });
        if (!task) {
          throw new AiError("AI_PROVIDER_ERROR", {
            details: { reason: "unsupported_task" },
          });
        }
      }
    }
    await checkRateLimits(admin, input.teamId, input.userId);

    const [daily, platform, inFlightDaily] = await Promise.all([
      loadDailyUsage(admin, input.teamId),
      loadPlatformUsage(admin),
      countInFlightDailyRequests(admin, input.teamId),
    ]);
    const plan = PLAN_BY_ID[planId];
    if (daily.requests + inFlightDaily >= plan.aiDailyActions) {
      throw new AiError("AI_DAILY_ACTIONS");
    }
    if (
      settings.dailyCapCredits > 0 &&
      platform.credits >= settings.dailyCapCredits
    ) {
      throw new AiError("AI_DAILY_CAP");
    }

    if (planId === "free") {
      await ensureFreeGrant(
        admin,
        input.teamId,
        input.userId,
        settings.freeGrantCredits,
      );
    } else {
      await syncTeamPlanCache(admin, input.teamId, planId).catch(() => undefined);
      await ensureTeamMonthlyCredits(admin, input.teamId, {
        planId,
        status: accessStatus,
      }).catch(() => undefined);
    }

    const [models, brand] = await Promise.all([
      loadAiModels(admin, config),
      loadBrandContext(admin, input.projectId ?? null),
    ]);
    const siteTuning = brand.promptTuning ?? DEFAULT_PROMPT_TUNING;
    const effectiveTuning = input.tuningOverride
      ? mergePromptTuning(siteTuning, input.tuningOverride, {
          designPrefs: brand.designPrefs,
          templateSlug: brand.templateSlug,
        })
      : siteTuning;
    const tunedParams = resolveGenerationParams(effectiveTuning, {
      taskId: task.taskId,
      temperature: "temperature" in task ? task.temperature : undefined,
      maxOutputTokens: task.maxOutputTokens,
      expectedOutputTokens: task.expectedOutputTokens,
      requirement: task.requirement,
    });

    const model = modelFor(task.purpose, tunedParams.requirement, models);
    if (!model) {
      throw new AiError("AI_PROVIDER_ERROR", {
        details: { reason: "no_model" },
      });
    }
    const fallbackCandidate = model.fallbackId
      ? models.find(
          (candidate) =>
            candidate.id === model.fallbackId &&
            candidate.enabled &&
            candidate.id !== model.id,
        ) ?? null
      : null;
    const fallbackModel =
      fallbackCandidate &&
      (!tunedParams.requirement.needsVision || fallbackCandidate.supportsVision)
        ? fallbackCandidate
        : null;
    const guard =
      modelFor("guard", {}, models) ??
      modelFor("writer", { preferCheap: true }, models) ??
      model;

    const maxOutputTokens = Math.min(
      tunedParams.maxOutputTokens,
      model.maxOutputTokens > 0 ? model.maxOutputTokens : tunedParams.maxOutputTokens,
    );
    const maxPromptTokens = Math.max(
      256,
      model.contextTokens - maxOutputTokens - 512,
    );
    const skillsContext =
      effectiveTuning.archetype && effectiveTuning.archetype !== "auto"
        ? { ...brand, templateSlug: effectiveTuning.archetype }
        : brand;
    const skills: SkillBlock[] = await loadSkills(
      admin,
      task.taskId,
      skillsContext,
      settings.defaultLanguage,
    );
    const tuningAddendum = compileTuningInstructions(effectiveTuning);
    const taskRulesWithTuning = tuningAddendum
      ? `${task.rules}\n\n${tuningAddendum}`
      : task.rules;
    const composed = composePrompt({
      taskId: task.taskId,
      taskRules: taskRulesWithTuning,
      taskVersion: task.version,
      skills,
      brandVoice: brand.brandVoice,
      businessFacts: brand.businessFacts,
      userInput: input.userInput,
      existingText: input.existingText,
      maxPromptTokens,
      skillBudgetTokens: 3000,
    });

    const promptChars = composed.messages.reduce(
      (total, message) => total + message.content.length,
      0,
    );
    if (promptChars > settings.maxPromptChars) {
      throw new AiError("AI_TOO_LONG");
    }

    const promptText = composed.messages
      .map((message) => message.content)
      .join("\n");
    const inputTokens = estimateTokens(promptText);
    const estimateInputTokens = task.kind === "vision" ? inputTokens + 1000 : inputTokens;
    const estimate = estimateCredits({
      inputTokens: estimateInputTokens,
      expectedOutputTokens: tunedParams.expectedOutputTokens,
      model,
      creditNeurons: settings.creditNeurons,
    });
    const cap = AI_TASKS[task.taskId].capCredits;
    const reserved = reserveCredits(estimate, cap);
    const idempotencyKey = input.idempotencyKey ?? randomUUID();
    const inputHash = createHash("sha256")
      .update(
        `${task.taskId}\n${model.id}\n${JSON.stringify(effectiveTuning)}\n${promptText}`,
      )
      .digest("hex");

    const { data: created, error: createError } = await admin
      .from("ai_requests")
      .insert({
        team_id: input.teamId,
        project_id: input.projectId ?? null,
        user_id: input.userId,
        task: task.taskId,
        feature: task.feature,
        status: "queued",
        source: "platform",
        estimate_credits: estimate,
        cap_credits: cap,
        steps: [
          { name: "moderate" },
          { name: "reserve" },
          { name: "generate" },
          { name: "review" },
          { name: "settle" },
        ],
        model_ids: [model.id],
        prompt_version: composed.manifest.task,
        skill_versions: composed.manifest.skills,
        input_hash: inputHash,
        idempotency_key: idempotencyKey,
      })
      .select("id")
      .single();
    if (createError || !created) {
      if (createError?.code === "23505") {
        throw new AiError("AI_BUSY");
      }
      throw mapDbError(createError);
    }
    requestId = String(created.id);
    requestCreatedAt = Date.now();
    stage = "input_moderation";

    const hasInjection =
      hasInjectionAttempt(input.userInput) ||
      (input.existingText ? hasInjectionAttempt(input.existingText) : false) ||
      (effectiveTuning.systemInstructions
        ? hasInjectionAttempt(effectiveTuning.systemInstructions)
        : false) ||
      (effectiveTuning.archetypeNotes
        ? hasInjectionAttempt(effectiveTuning.archetypeNotes)
        : false);
    if (hasInjection) {
      await updateRequest(admin, requestId, {
        status: "refused",
        error_code: "AI_REFUSED",
        finished_at: new Date().toISOString(),
      });
      return failure(
        new AiError("AI_REFUSED", { details: { reason: "injection_attempt" } }),
        requestId,
      );
    }

    const provider = createAiProvider({
      ...config,
      gatewayId: settings.gatewayId ?? config.gatewayId,
    });
    const metadata = gatewayMetadata(
      input.teamId,
      task.taskId,
      requestId,
    );

    let moderationInputUsage: AiUsage | undefined;
    let moderationOnlyUsage: ReturnType<typeof buildRequestUsage> | undefined;
    if (settings.moderationEnabled) {
      const moderation = await moderateText(
        provider,
        guard?.modelId,
        `${taskRulesWithTuning}\n\n${input.userInput}\n\n${input.existingText ?? ""}`,
        remaining(AI_TASKS.moderate.timeoutMs),
        metadata,
      );
      moderationInputUsage = moderation.usage;
      moderationOnlyUsage = buildRequestUsage({
        model,
        moderationInputUsage,
        guardModel: guard,
        creditNeurons: settings.creditNeurons,
      });
      await updateRequest(admin, requestId, {
        moderation: { safe: moderation.safe, categories: moderation.categories },
        usage: moderationOnlyUsage,
        ...(moderation.safe
          ? {}
          : { status: "refused", finished_at: new Date().toISOString() }),
      });
      if (!moderation.safe) {
        await recordUsage(admin, input.teamId, 0, moderationOnlyUsage.totalNeurons);
        return failure(new AiError("AI_REFUSED"), requestId);
      }
    }

    stage = "reserve";
    const { error: reserveError } = await admin.rpc("ai_reserve", {
      p_team: input.teamId,
      p_user: input.userId,
      p_request: requestId,
      p_amount: reserved,
      p_idempotency: idempotencyKey,
    });
    if (reserveError) {
      const mapped = mapDbError(reserveError);
      await updateRequest(admin, requestId, {
        status: "failed",
        error_code: mapped.code,
        ...(moderationOnlyUsage ? { usage: moderationOnlyUsage } : {}),
        finished_at: new Date().toISOString(),
      });
      if (moderationOnlyUsage) {
        await recordUsage(admin, input.teamId, 0, moderationOnlyUsage.totalNeurons);
      }
      return failure(mapped, requestId);
    }

    const startedAt = Date.now();
    await updateRequest(admin, requestId, {
      status: "running",
      started_at: new Date(startedAt).toISOString(),
    });

    let activeModel = model;
    let outputText: string;
    let outputData: unknown;
    let providerUsage: AiUsage;

    const executeWithModel = async (
      targetModel: AiModel,
      callTimeoutMs: number,
    ): Promise<{ text: string; data: unknown; usage: AiUsage }> => {
      const activeTask = task;
      if (!activeTask) {
        throw new AiError("AI_PROVIDER_ERROR", {
          details: { reason: "unsupported_task" },
        });
      }
      const targetMaxOut = Math.min(
        tunedParams.maxOutputTokens,
        targetModel.maxOutputTokens > 0
          ? targetModel.maxOutputTokens
          : tunedParams.maxOutputTokens,
      );

      if (activeTask.kind === "text") {
        const providerResult = await provider.generateText({
          modelId: targetModel.modelId,
          messages: composed.messages,
          maxTokens: targetMaxOut,
          temperature: tunedParams.temperature,
          timeoutMs: callTimeoutMs,
          metadata,
        });
        return {
          text: sanitiseText(providerResult.value, activeTask.maxChars),
          data: undefined,
          usage: providerResult.usage,
        };
      }

      if (activeTask.kind === "vision") {
        if (!input.image) {
          throw new AiError("AI_PROVIDER_ERROR", {
            details: { reason: "image_required" },
          });
        }
        const providerResult = await provider.describeImage({
          modelId: targetModel.modelId,
          imageBase64: input.image.base64,
          mime: input.image.mime,
          prompt: composed.messages
            .map((message) => message.content)
            .join("\n\n"),
          maxTokens: targetMaxOut,
          timeoutMs: callTimeoutMs,
          metadata,
        });
        return {
          text: sanitiseText(providerResult.value, activeTask.maxChars),
          data: undefined,
          usage: providerResult.usage,
        };
      }

      const callStructured = async (messages: AiMessage[]) => {
        stage = "structured_generation";
        if (targetModel.supportsJson) {
          try {
            const result = await provider.generateStructured({
              modelId: targetModel.modelId,
              messages,
              maxTokens: targetMaxOut,
              temperature: tunedParams.temperature,
              timeoutMs: remaining(callTimeoutMs),
              metadata,
              jsonSchema: activeTask.jsonSchema,
              schemaName: activeTask.schemaName,
            });
            return { value: result.value, usage: result.usage };
          } catch (structuredError) {
            const mappedStructured = isAiError(structuredError)
              ? structuredError
              : new AiError("AI_PROVIDER_ERROR", { cause: structuredError });
            if (
              (mappedStructured.code !== "AI_PROVIDER_ERROR" &&
                mappedStructured.code !== "AI_BAD_RESULT") ||
              typeof provider.generateText !== "function"
            ) {
              throw structuredError;
            }
          }
        }
        stage = "structured_text_fallback";
        const result = await provider.generateText({
          modelId: targetModel.modelId,
          messages: messages.map((message, index) => index === 0 && message.role === "system"
            ? { ...message, content: `${message.content}\nReturn only a JSON object matching this schema: ${JSON.stringify(activeTask.jsonSchema)}` }
            : message),
          maxTokens: targetMaxOut,
          temperature: tunedParams.temperature,
          timeoutMs: remaining(callTimeoutMs),
          metadata,
        });
        return { value: parseJsonValue(result.value), usage: result.usage };
      };

      let first: { value: unknown; usage: AiUsage };
      try {
        first = await callStructured(composed.messages);
      } catch (error) {
        if (!(isAiError(error) && error.code === "AI_BAD_RESULT")) {
          throw error;
        }
        first = { value: null, usage: {} };
      }

      let combinedUsage = first.usage;
      const validate = (value: unknown) => {
        stage = "validate_output";
        const result = activeTask.validate(sanitiseDeep(value));
        if (result.ok && input.expectedSlots) {
          const issues = slotProblems(input.expectedSlots, result.data as TemplateFillDraft);
          if (issues.length) return { ok: false as const, issues };
        }
        return result;
      };
      let validation = validate(first.value);
      if (!validation.ok) {
        const partial=input.expectedSlots?repairSlots(input.expectedSlots,sanitiseDeep(first.value)):null;
        const targeted=partial && partial.kept.length && partial.missing.length ? partial : null;
        const repair = await callStructured([
          ...composed.messages,
          {
            role: "user",
            content: targeted ? `Only return entries for these missing or invalid fields, once each: ${targeted.missing.join(", ")}. Keep the same response format.` : `The previous answer did not fit the required format. Fix these problems and return only the corrected JSON: ${validation.issues.join("; ")}`,
          },
        ]);
        combinedUsage = addUsage(combinedUsage, repair.usage);
        const repaired=activeTask.validate(sanitiseDeep(repair.value));
        if(targeted && repaired.ok){
          const replacements=(repaired.data as TemplateFillDraft).slots.filter(s=>targeted.missing.includes(s.id));
          validation=validate({slots:[...targeted.kept,...replacements]});
        }else validation = validate(repair.value);
        if (!validation.ok) {
          throw new AiError("AI_BAD_RESULT", {
            details: { reason: "repair_failed" },
          });
        }
      }
      return {
        text: JSON.stringify(validation.data),
        data: validation.data,
        usage: combinedUsage,
      };
    };

    try {
      stage = "generation";
      const taskTimeoutMs = AI_TASKS[task.taskId].timeoutMs;
      const primaryTimeoutMs = fallbackModel
        ? Math.min(taskTimeoutMs, 65000)
        : taskTimeoutMs;
      try {
        const executed = await executeWithModel(model, primaryTimeoutMs);
        outputText = executed.text;
        outputData = executed.data;
        providerUsage = executed.usage;
      } catch (primaryError) {
        const mappedPrimary = isAiError(primaryError)
          ? primaryError
          : new AiError("AI_PROVIDER_ERROR", { cause: primaryError });
        const canRetryFallback =
          Boolean(fallbackModel) &&
          (mappedPrimary.code === "AI_TIMEOUT" ||
            mappedPrimary.code === "AI_PROVIDER_ERROR" ||
            (task.taskId === "page.generate" && mappedPrimary.code === "AI_BAD_RESULT"));
        if (!canRetryFallback || !fallbackModel) {
          throw primaryError;
        }
        const remainingBudget = Math.max(15000, 110000 - (Date.now() - startedAt));
        const fallbackTimeoutMs = Math.min(taskTimeoutMs, remainingBudget);
        activeModel = fallbackModel;
        const executed = await executeWithModel(fallbackModel, fallbackTimeoutMs);
        outputText = executed.text;
        outputData = executed.data;
        providerUsage = executed.usage;
      }
    } catch (error) {
      const mapped = isAiError(error) ? error : new AiError("AI_PROVIDER_ERROR", { cause: error });
      logTaskFailure(task.taskId, requestId, mapped, stage);
      await releaseRequest(admin, requestId);
      await updateRequest(admin, requestId, {
        status: mapped.code === "AI_REFUSED" ? "refused" : "failed",
        error_code: mapped.code,
        flags: buildErrorFlags(mapped),
        ...(activeModel.id !== model.id ? { model_ids: [model.id, activeModel.id] } : {}),
        ...(moderationOnlyUsage ? { usage: moderationOnlyUsage } : {}),
        latency_ms: Date.now() - startedAt,
        finished_at: new Date().toISOString(),
      });
      if (moderationOnlyUsage) {
        await recordUsage(admin, input.teamId, 0, moderationOnlyUsage.totalNeurons);
      }
      return failure(mapped, requestId);
    }

    stage = "output_review";
    const rawIn = providerUsage.inputTokens;
    const rawOut = providerUsage.outputTokens;
    const generationUsage: AiUsage = {
      inputTokens: rawIn ?? estimateInputTokens,
      outputTokens: rawOut ?? estimateTokens(outputText),
      ...(task.kind === "vision" ? { images: 1 } : {}),
      ...(providerUsage.neurons !== undefined ? { neurons: providerUsage.neurons } : {}),
      ...(rawIn === undefined || rawOut === undefined ? { tokensEstimated: true } : {}),
    };

    const flags = scanOutput(outputText);
    if (flags.empty || flags.injection) {
      const failedUsage = buildRequestUsage({
        model: activeModel,
        generationUsage,
        moderationInputUsage,
        guardModel: guard,
        creditNeurons: settings.creditNeurons,
      });
      const mapped = new AiError("AI_BAD_RESULT");
      await releaseRequest(admin, requestId);
      await updateRequest(admin, requestId, {
        status: "failed",
        error_code: mapped.code,
        usage: failedUsage,
        flags,
        latency_ms: Date.now() - startedAt,
        finished_at: new Date().toISOString(),
      });
      await recordUsage(admin, input.teamId, 0, failedUsage.totalNeurons);
      return failure(mapped, requestId);
    }

    let moderationOutputUsage: AiUsage | undefined;
    if (task.moderateOutput && settings.moderationEnabled) {
      try {
        const outputModeration = await moderateText(
          provider,
          guard?.modelId,
          outputText,
          remaining(AI_TASKS.moderate.timeoutMs),
          metadata,
        );
        moderationOutputUsage = outputModeration.usage;
        if (!outputModeration.safe) {
          const refusedUsage = buildRequestUsage({
            model: activeModel,
            generationUsage,
            moderationInputUsage,
            moderationOutputUsage,
            guardModel: guard,
            creditNeurons: settings.creditNeurons,
          });
          await releaseRequest(admin, requestId);
          await updateRequest(admin, requestId, {
            status: "refused",
            moderation: { safe: outputModeration.safe, categories: outputModeration.categories },
            usage: refusedUsage,
            flags,
            latency_ms: Date.now() - startedAt,
            finished_at: new Date().toISOString(),
          });
          await recordUsage(admin, input.teamId, 0, refusedUsage.totalNeurons);
          return failure(new AiError("AI_REFUSED"), requestId);
        }
      } catch (error) {
        const mapped = isAiError(error)
          ? error
          : new AiError("AI_PROVIDER_ERROR", { cause: error });
        const failedUsage = buildRequestUsage({
          model: activeModel,
          generationUsage,
          moderationInputUsage,
          moderationOutputUsage,
          guardModel: guard,
          creditNeurons: settings.creditNeurons,
        });
        logTaskFailure(task.taskId, requestId, mapped, "output_moderation");
        await releaseRequest(admin, requestId);
        await updateRequest(admin, requestId, {
          status: "failed",
          error_code: mapped.code,
          usage: failedUsage,
          flags,
          latency_ms: Date.now() - startedAt,
          finished_at: new Date().toISOString(),
        });
        await recordUsage(admin, input.teamId, 0, failedUsage.totalNeurons);
        return failure(mapped, requestId);
      }
    }

    const usage = buildRequestUsage({
      model: activeModel,
      generationUsage,
      moderationInputUsage,
      moderationOutputUsage,
      guardModel: guard,
      creditNeurons: settings.creditNeurons,
    });
    const neurons = usage.totalNeurons;
    const credits =
      reserved > 0
        ? actualCredits(
            {
              inputTokens: generationUsage.inputTokens,
              outputTokens: generationUsage.outputTokens,
              images: generationUsage.images,
            },
            activeModel,
            true,
            {
              creditNeurons: settings.creditNeurons,
              usdPerNeuron: config.usdPerNeuron,
            },
          )
        : 0;

    stage = "settle";
    let charged = 0;
    if (input.commitBatch) {
      charged = await input.commitBatch(outputData as TemplateFillDraft, requestId, credits);
    } else if (reserved > 0) {
      const { data: settled, error: settleError } = await admin.rpc(
        "ai_settle",
        { p_request: requestId, p_actual: credits },
      );
      if (settleError) {
        const mapped = mapDbError(settleError);
        await releaseRequest(admin, requestId);
        await updateRequest(admin, requestId, {
          status: "failed",
          error_code: mapped.code,
          usage,
          flags,
          latency_ms: Date.now() - startedAt,
          finished_at: new Date().toISOString(),
        });
        await recordUsage(admin, input.teamId, 0, neurons);
        return failure(mapped, requestId);
      }
      charged = numeric(settled, credits);
    }

    const status =
      flags.factClaims.length > 0 || flags.sampleClaims.length > 0
        ? "partial"
        : "succeeded";
    await updateRequest(admin, requestId, {
      status,
      charged_credits: charged,
      ...(activeModel.id !== model.id ? { model_ids: [model.id, activeModel.id] } : {}),
      usage,
      flags,
      latency_ms: Date.now() - startedAt,
      finished_at: new Date().toISOString(),
    });
    await storePayload(
      admin,
      requestId,
      {
        userInput: input.userInput,
        existingText: input.existingText ?? null,
        brandVoice: brand.brandVoice,
        businessFacts: brand.businessFacts,
        skills: composed.manifest.skills,
        promptVersion: composed.manifest.task,
      },
      task.kind === "structured" ? { data: outputData } : { text: outputText },
      settings.payloadRetentionDays,
    );
    await recordUsage(admin, input.teamId, charged, neurons);

    return {
      ok: true,
      requestId,
      text: outputText,
      data: outputData,
      credits: charged,
      flags,
      status,
    };
  } catch (error) {
    const mapped = isAiError(error)
      ? error
      : new AiError("AI_PROVIDER_ERROR", { cause: error });
    if (task) logTaskFailure(task.taskId, requestId, mapped, stage);
    if (requestId) {
      await releaseRequest(admin, requestId);
      await updateRequest(admin, requestId, {
        status: mapped.code === "AI_REFUSED" ? "refused" : "failed",
        error_code: mapped.code,
        flags: buildErrorFlags(mapped),
        ...(typeof requestCreatedAt === "number"
          ? { latency_ms: Math.max(0, Date.now() - requestCreatedAt) }
          : {}),
        finished_at: new Date().toISOString(),
      });
    }
    return failure(mapped, requestId);
  }
}

export async function runTask(
  taskId: AiTaskId,
  input: Omit<RunTextTaskInput, "taskId">,
): Promise<RunTextTaskResult> {
  return runTextTaskWithConfig(
    textTask(taskId) ?? structuredTask(taskId) ?? visionTask(taskId),
    { ...input, taskId },
  );
}
