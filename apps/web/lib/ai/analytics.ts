import { bedrockModelSeeds } from "@get-on/ai";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAdminSupabaseConfigured } from "@/lib/supabase/fallback";
import { aiConfig, type BedrockEnvConfig } from "./config";

export type AnalyticsWindow = "24h" | "7d" | "30d";

export async function generationHealth(window:AnalyticsWindow){
  if(!isAdminSupabaseConfigured())return null;
  const hours=ANALYTICS_WINDOWS.find(item=>item.id===window)?.hours??168;
  const {data,error}=await createAdminClient().from("site_generation_jobs").select("status,completed,total,credits,retries,error_code,created_at,updated_at,available_at,archetype").gte("created_at",new Date(Date.now()-hours*3600000).toISOString()).order("created_at",{ascending:false}).limit(1000);
  if(error || !data?.length)return null;
  const finished=data.filter(row=>row.status==="completed");
  const failures=data.filter(row=>["failed","partial"].includes(row.status));
  const times=finished.map(row=>Date.parse(row.updated_at)-Date.parse(row.created_at)).sort((a,b)=>a-b);
  const counts=new Map<string,number>();
  for(const row of failures){const reason=`${row.archetype} · part ${row.completed+1} · ${row.error_code}`;counts.set(reason,(counts.get(reason)??0)+1);}
  return {count:data.length,finished:finished.length,failed:failures.length,partial:failures.filter(row=>row.completed>0).length,
    overdue:data.filter(row=>["running","queued"].includes(row.status)&&Date.parse(row.available_at)<Date.now()-60000).length,
    retries:data.reduce((n,row)=>n+row.retries,0),p95:percentile(times,0.95),credits:finished.reduce((n,row)=>n+row.credits,0),
    errors:[...counts].sort((a,b)=>b[1]-a[1]).slice(0,5)};
}

export const ANALYTICS_WINDOWS: Array<{
  id: AnalyticsWindow;
  label: string;
  hours: number;
}> = [
  { id: "24h", label: "Last 24 hours", hours: 24 },
  { id: "7d", label: "Last 7 days", hours: 24 * 7 },
  { id: "30d", label: "Last 30 days", hours: 24 * 30 },
];

export function parseAnalyticsWindow(raw: string | undefined): AnalyticsWindow {
  if (raw === "24h" || raw === "7d" || raw === "30d") return raw;
  return "7d";
}

export type AiRequestMetricRow = {
  id?: string;
  task: string;
  status: string;
  model_ids: string[] | null;
  charged_credits?: number | null;
  latency_ms?: number | null;
  error_code?: string | null;
  usage?: Record<string, unknown> | null;
  created_at?: string;
};

export type ModelCatalogEntry = {
  id: string;
  model_id?: string | null;
  modelId?: string | null;
  provider?: string | null;
  enabled?: boolean | null;
};

export type BedrockMetricAggregate = {
  requests: number;
  succeeded: number;
  failed: number;
  refused: number;
  fallbacks: number;
  successRatePct: number;
  latencySamples: number;
  avgLatencyMs: number | null;
  p50LatencyMs: number | null;
  p95LatencyMs: number | null;
  minLatencyMs: number | null;
  maxLatencyMs: number | null;
  inputTokens: number;
  outputTokens: number;
  moderationInputTokens: number;
  moderationOutputTokens: number;
  moderationTotalTokens: number;
  totalTokens: number;
  avgTokensPerRequest: number;
  estimatedTokenRequests: number;
  totalImages: number;
  totalNeurons: number;
  chargedCredits: number;
  estimatedUsd: number;
};

export type BedrockModelMetrics = BedrockMetricAggregate & {
  id: string;
  awsModelId: string;
  enabled: boolean;
};

export type BedrockTaskMetrics = BedrockMetricAggregate & {
  task: string;
};

export type BedrockAnalyticsOverview = {
  window: AnalyticsWindow;
  windowLabel: string;
  totals: BedrockMetricAggregate;
  byModel: BedrockModelMetrics[];
  byTask: BedrockTaskMetrics[];
  truncated: boolean;
};

export type RecentCreditGrant = {
  id: string;
  createdAt: string;
  teamId: string;
  teamName: string;
  credits: number;
  kind: string;
  reason: string | null;
};

type MutableAccumulator = {
  requests: number;
  succeeded: number;
  failed: number;
  refused: number;
  fallbacks: number;
  latencies: number[];
  inputTokens: number;
  outputTokens: number;
  moderationInputTokens: number;
  moderationOutputTokens: number;
  moderationTotalTokens: number;
  totalTokens: number;
  estimatedTokenRequests: number;
  totalImages: number;
  totalNeurons: number;
  chargedCredits: number;
};

const BEDROCK_PREFIX_RE =
  /^(?:bedrock-|us\.|eu\.|apac\.|ap\.|global\.|anthropic\.|amazon\.|openai\.|zai\.|moonshotai\.|xai\.|qwen\.|deepseek\.|meta\.|mistral\.|cohere\.|ai21\.)/i;

function num(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

export function percentile(sortedAsc: number[], p: number): number | null {
  if (sortedAsc.length === 0) return null;
  if (sortedAsc.length === 1) return Math.round(sortedAsc[0]);
  const clamped = Math.min(1, Math.max(0, p));
  const index = clamped * (sortedAsc.length - 1);
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  if (lower === upper) return Math.round(sortedAsc[lower]);
  const weight = index - lower;
  return Math.round(sortedAsc[lower] * (1 - weight) + sortedAsc[upper] * weight);
}

function emptyAccumulator(): MutableAccumulator {
  return {
    requests: 0,
    succeeded: 0,
    failed: 0,
    refused: 0,
    fallbacks: 0,
    latencies: [],
    inputTokens: 0,
    outputTokens: 0,
    moderationInputTokens: 0,
    moderationOutputTokens: 0,
    moderationTotalTokens: 0,
    totalTokens: 0,
    estimatedTokenRequests: 0,
    totalImages: 0,
    totalNeurons: 0,
    chargedCredits: 0,
  };
}

function finalizeAccumulator(
  acc: MutableAccumulator,
  usdPerNeuron: number,
): BedrockMetricAggregate {
  const sorted = acc.latencies.slice().sort((a, b) => a - b);
  const latencySamples = sorted.length;
  const avgLatencyMs =
    latencySamples > 0
      ? Math.round(sorted.reduce((sum, val) => sum + val, 0) / latencySamples)
      : null;

  return {
    requests: acc.requests,
    succeeded: acc.succeeded,
    failed: acc.failed,
    refused: acc.refused,
    fallbacks: acc.fallbacks,
    successRatePct:
      acc.requests > 0
        ? Math.round((acc.succeeded / acc.requests) * 1000) / 10
        : 0,
    latencySamples,
    avgLatencyMs,
    p50LatencyMs: percentile(sorted, 0.5),
    p95LatencyMs: percentile(sorted, 0.95),
    minLatencyMs: latencySamples > 0 ? Math.round(sorted[0]) : null,
    maxLatencyMs:
      latencySamples > 0 ? Math.round(sorted[sorted.length - 1]) : null,
    inputTokens: Math.round(acc.inputTokens),
    outputTokens: Math.round(acc.outputTokens),
    moderationInputTokens: Math.round(acc.moderationInputTokens),
    moderationOutputTokens: Math.round(acc.moderationOutputTokens),
    moderationTotalTokens: Math.round(acc.moderationTotalTokens),
    totalTokens: Math.round(acc.totalTokens),
    avgTokensPerRequest:
      acc.requests > 0 ? Math.round(acc.totalTokens / acc.requests) : 0,
    estimatedTokenRequests: acc.estimatedTokenRequests,
    totalImages: Math.round(acc.totalImages),
    totalNeurons: Math.round(acc.totalNeurons),
    chargedCredits: Math.round(acc.chargedCredits),
    estimatedUsd: Number((acc.totalNeurons * usdPerNeuron).toFixed(4)),
  };
}

function addRowToAccumulator(
  acc: MutableAccumulator,
  row: AiRequestMetricRow,
  hadFallback: boolean,
): void {
  acc.requests += 1;
  if (hadFallback) acc.fallbacks += 1;

  const status = String(row.status ?? "").toLowerCase();
  if (status === "succeeded" || status === "partial") {
    acc.succeeded += 1;
  } else if (status === "refused") {
    acc.refused += 1;
  } else if (status === "failed") {
    acc.failed += 1;
  }

  if (row.latency_ms !== null && row.latency_ms !== undefined && row.latency_ms !== ("" as unknown)) {
    const latency = Number(row.latency_ms);
    if (Number.isFinite(latency) && latency >= 0) {
      acc.latencies.push(latency);
    }
  }

  const usage =
    row.usage && typeof row.usage === "object"
      ? (row.usage as Record<string, unknown>)
      : {};
  const inputTokens = num(usage.inputTokens);
  const outputTokens = num(usage.outputTokens);
  const modIn = num(usage.moderationInputTokens);
  const modOut = num(usage.moderationOutputTokens);
  const modTotal = Math.max(num(usage.moderationTotalTokens), modIn + modOut);
  const rawTotalTokens = num(usage.totalTokens);
  const totalTokens =
    rawTotalTokens > 0
      ? Math.max(rawTotalTokens, inputTokens + outputTokens)
      : inputTokens + outputTokens + modTotal;
  const neurons = Math.max(num(usage.totalNeurons), num(usage.neurons));
  const images = num(usage.images);

  acc.inputTokens += inputTokens;
  acc.outputTokens += outputTokens;
  acc.moderationInputTokens += modIn;
  acc.moderationOutputTokens += modOut;
  acc.moderationTotalTokens += modTotal;
  acc.totalTokens += totalTokens;
  if (usage.tokensEstimated === true) {
    acc.estimatedTokenRequests += 1;
  }
  acc.totalImages += images;
  acc.totalNeurons += neurons;
  acc.chargedCredits += num(row.charged_credits);
}

export function aggregateBedrockAnalytics(input: {
  rows: AiRequestMetricRow[];
  models?: ModelCatalogEntry[];
  configuredModels?: BedrockEnvConfig["models"];
  window: AnalyticsWindow;
  usdPerNeuron?: number;
  truncated?: boolean;
}): BedrockAnalyticsOverview {
  const usdPerNeuron =
    typeof input.usdPerNeuron === "number" && Number.isFinite(input.usdPerNeuron)
      ? input.usdPerNeuron
      : 0.000011;
  const windowMeta =
    ANALYTICS_WINDOWS.find((item) => item.id === input.window) ??
    ANALYTICS_WINDOWS[1];

  const catalogByCanonical = new Map<
    string,
    { id: string; awsModelId: string; enabled: boolean }
  >();
  const aliasToCanonical = new Map<string, string>();

  const hasBedrockCatalog = (input.models ?? []).some((model) => {
    const id = String(model.id ?? "").trim();
    const awsModelId = String(model.model_id ?? model.modelId ?? id).trim();
    const provider = String(model.provider ?? "").toLowerCase();
    return (
      provider === "bedrock" ||
      BEDROCK_PREFIX_RE.test(id) ||
      BEDROCK_PREFIX_RE.test(awsModelId)
    );
  });

  if (!hasBedrockCatalog) {
    const seedModels = bedrockModelSeeds(input.configuredModels);
    for (const seed of seedModels) {
      catalogByCanonical.set(seed.id, {
        id: seed.id,
        awsModelId: seed.modelId,
        enabled: seed.enabled,
      });
      aliasToCanonical.set(seed.id, seed.id);
      if (!aliasToCanonical.has(seed.modelId)) {
        aliasToCanonical.set(seed.modelId, seed.id);
      }
    }
  }

  const nonBedrockIds = new Set<string>();
  for (const model of input.models ?? []) {
    const id = String(model.id ?? "").trim();
    const awsModelId = String(model.model_id ?? model.modelId ?? id).trim();
    if (!id) continue;
    const provider = String(model.provider ?? "").toLowerCase();
    const isBedrock =
      provider === "bedrock" ||
      BEDROCK_PREFIX_RE.test(id) ||
      BEDROCK_PREFIX_RE.test(awsModelId);
    if (!isBedrock) {
      nonBedrockIds.add(id);
      if (awsModelId) nonBedrockIds.add(awsModelId);
      continue;
    }
    catalogByCanonical.set(id, {
      id,
      awsModelId: awsModelId || id,
      enabled: model.enabled !== false,
    });
    aliasToCanonical.set(id, id);
    if (awsModelId && !aliasToCanonical.has(awsModelId)) {
      aliasToCanonical.set(awsModelId, id);
    }
  }

  const totalsAcc = emptyAccumulator();
  const modelAccs = new Map<string, MutableAccumulator>();
  const taskAccs = new Map<string, MutableAccumulator>();

  for (const id of catalogByCanonical.keys()) {
    modelAccs.set(id, emptyAccumulator());
  }

  for (const row of input.rows) {
    const rawIds = Array.isArray(row.model_ids)
      ? row.model_ids.map((item) => String(item ?? "").trim()).filter(Boolean)
      : [];
    const activeRawId = rawIds[rawIds.length - 1] ?? "";
    if (!activeRawId || nonBedrockIds.has(activeRawId)) {
      continue;
    }

    const canonicalId = aliasToCanonical.get(activeRawId);
    const isBedrock = Boolean(canonicalId) || BEDROCK_PREFIX_RE.test(activeRawId);
    if (!isBedrock) {
      continue;
    }

    const resolvedId = canonicalId ?? activeRawId;
    if (!catalogByCanonical.has(resolvedId)) {
      catalogByCanonical.set(resolvedId, {
        id: resolvedId,
        awsModelId: activeRawId,
        enabled: true,
      });
    }

    let modelAcc = modelAccs.get(resolvedId);
    if (!modelAcc) {
      modelAcc = emptyAccumulator();
      modelAccs.set(resolvedId, modelAcc);
    }

    const taskKey = String(row.task ?? "unknown").trim() || "unknown";
    let taskAcc = taskAccs.get(taskKey);
    if (!taskAcc) {
      taskAcc = emptyAccumulator();
      taskAccs.set(taskKey, taskAcc);
    }

    const hadFallback = rawIds.length > 1;
    addRowToAccumulator(totalsAcc, row, hadFallback);
    addRowToAccumulator(modelAcc, row, hadFallback);
    addRowToAccumulator(taskAcc, row, hadFallback);
  }

  const byModel: BedrockModelMetrics[] = [];
  for (const [id, meta] of catalogByCanonical.entries()) {
    const acc = modelAccs.get(id) ?? emptyAccumulator();
    if (!meta.enabled && acc.requests === 0) continue;
    byModel.push({
      id: meta.id,
      awsModelId: meta.awsModelId,
      enabled: meta.enabled,
      ...finalizeAccumulator(acc, usdPerNeuron),
    });
  }
  byModel.sort((a, b) => {
    if (b.requests !== a.requests) return b.requests - a.requests;
    if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
    return a.id.localeCompare(b.id);
  });

  const byTask: BedrockTaskMetrics[] = [];
  for (const [task, acc] of taskAccs.entries()) {
    byTask.push({
      task,
      ...finalizeAccumulator(acc, usdPerNeuron),
    });
  }
  byTask.sort((a, b) => b.requests - a.requests || b.totalTokens - a.totalTokens);

  return {
    window: windowMeta.id,
    windowLabel: windowMeta.label,
    totals: finalizeAccumulator(totalsAcc, usdPerNeuron),
    byModel,
    byTask,
    truncated: Boolean(input.truncated),
  };
}

export async function loadBedrockAnalytics(
  window: AnalyticsWindow = "7d",
): Promise<BedrockAnalyticsOverview> {
  const config = aiConfig();
  if (!isAdminSupabaseConfigured()) {
    return aggregateBedrockAnalytics({
      rows: [],
      configuredModels: config.bedrock.models,
      window,
      usdPerNeuron: config.usdPerNeuron,
    });
  }

  const windowMeta =
    ANALYTICS_WINDOWS.find((item) => item.id === window) ?? ANALYTICS_WINDOWS[1];
  const since = new Date(Date.now() - windowMeta.hours * 3600_000).toISOString();
  const MAX_ROWS = 5000;

  try {
    const admin = createAdminClient();
    const [requestsRes, modelsRes] = await Promise.all([
      admin
        .from("ai_requests")
        .select(
          "id, task, status, model_ids, charged_credits, latency_ms, error_code, usage, created_at",
        )
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(MAX_ROWS),
      admin
        .from("ai_models")
        .select("id, model_id, provider, enabled")
        .order("id"),
    ]);

    const rows = Array.isArray(requestsRes.data)
      ? (requestsRes.data as AiRequestMetricRow[])
      : [];
    const models = Array.isArray(modelsRes.data)
      ? (modelsRes.data as ModelCatalogEntry[])
      : [];

    return aggregateBedrockAnalytics({
      rows,
      models,
      configuredModels: config.bedrock.models,
      window: windowMeta.id,
      usdPerNeuron: config.usdPerNeuron,
      truncated: rows.length >= MAX_ROWS,
    });
  } catch (error) {
    console.error("[ai] failed to load Bedrock analytics", error);
    return aggregateBedrockAnalytics({
      rows: [],
      configuredModels: config.bedrock.models,
      window,
      usdPerNeuron: config.usdPerNeuron,
    });
  }
}

export async function loadRecentCreditGrants(
  limit = 20,
): Promise<RecentCreditGrant[]> {
  if (!isAdminSupabaseConfigured()) return [];

  try {
    const admin = createAdminClient();
    const { data: ledgerRows, error } = await admin
      .from("credit_ledger")
      .select("id, created_at, team_id, kind, credits, summary")
      .gt("credits", 0)
      .in("kind", ["grant", "adjust"])
      .order("created_at", { ascending: false })
      .limit(limit);

    if (error || !Array.isArray(ledgerRows) || ledgerRows.length === 0) {
      return [];
    }

    const teamIds = [
      ...new Set(
        ledgerRows
          .map((row) => String(row.team_id ?? "").trim())
          .filter(Boolean),
      ),
    ];
    const teamNameById = new Map<string, string>();
    if (teamIds.length > 0) {
      const { data: teams } = await admin
        .from("teams")
        .select("id, name")
        .in("id", teamIds);
      for (const team of teams ?? []) {
        teamNameById.set(String(team.id), String(team.name ?? "Team"));
      }
    }

    return ledgerRows.map((row) => {
      const teamId = String(row.team_id ?? "");
      const summary =
        typeof row.summary === "string" && row.summary.trim()
          ? row.summary.trim()
          : null;
      return {
        id: String(row.id),
        createdAt: String(row.created_at ?? ""),
        teamId,
        teamName: teamNameById.get(teamId) ?? "Unknown team",
        credits: Math.round(Number(row.credits ?? 0)),
        kind: String(row.kind ?? "grant"),
        reason: summary,
      };
    });
  } catch (error) {
    console.error("[ai] failed to load recent credit grants", error);
    return [];
  }
}
