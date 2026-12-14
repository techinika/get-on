import {
  adminAlertEmail,
  transportForMessage,
  type EmailTransport,
} from "@get-on/email";
import { modelFor } from "@get-on/ai";
import { createAiProvider } from "@/lib/ai/provider-factory";
import { aiConfig, hasAiProviderCredentials } from "@/lib/ai/config";
import { loadAiModels } from "@/lib/ai/settings";
import { paymentProviderName } from "@/lib/billing/provider";
import { isApiWorkerConfigured, resolveApiWorkerOrigin, signedWorkerFetch } from "@/lib/cloudflare/worker-client";
import { readDomainsConfig } from "@/lib/domains/config";
import { createHostnameProvider } from "@/lib/domains/provider-factory";
import { getEmailProvider, sendEmail } from "@/lib/email/send";
import { getEmailSettings } from "@/lib/platform/email-settings";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAdminSupabaseConfigured, isSupabaseConfigured } from "@/lib/supabase/fallback";
import {
  collectConfigDiagnostics,
  type DbDiagnosticsMetadata,
  type DiagnosticStatus,
  type DiagnosticsAuditResult,
} from "./audit";

export type RecentEmailFailure = {
  id: string;
  kind: string;
  toMasked: string;
  status: string;
  attempts: number;
  error: string | null;
  createdAt: string;
};

export type RecentAiError = {
  id: string;
  task: string;
  status: string;
  errorCode: string | null;
  detail: string | null;
  modelIds: string[];
  latencyMs: number | null;
  createdAt: string;
};

export type RecentDomainRun = {
  id: string;
  job: string;
  status: string;
  durationMs: number;
  count: number;
  error: string | null;
  startedAt: string;
};

export type DiagnosticsReport = {
  audit: DiagnosticsAuditResult;
  db: DbDiagnosticsMetadata;
  recentErrors: {
    emailFailures: RecentEmailFailure[];
    aiErrors: RecentAiError[];
    domainRuns: RecentDomainRun[];
  };
};

export type DiagnosticProbeId =
  | "all"
  | "supabase"
  | "ai"
  | "email_config"
  | "worker"
  | "domains"
  | "billing"
  | "email_send_test";

export type ProbeResult = {
  probe: Exclude<DiagnosticProbeId, "all">;
  label: string;
  status: DiagnosticStatus;
  latencyMs: number;
  summary: string;
  detail: string;
  checkedAt: string;
  meta?: Record<string, string | number | boolean | null>;
};

export function maskEmailAddress(raw: string | null | undefined): string {
  const email = (raw ?? "").trim();
  const at = email.indexOf("@");
  if (at <= 0) return email ? "***" : "—";
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
}

function asNumberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.round(parsed) : null;
}

function extractAiErrorDetail(flags: unknown): string | null {
  if (!flags || typeof flags !== "object") return null;
  const rec = flags as Record<string, unknown>;
  const parts: string[] = [];
  if (typeof rec.providerCode === "string" && rec.providerCode.trim()) {
    parts.push(rec.providerCode.trim());
  }
  if (typeof rec.errorStatus === "number" && rec.errorStatus > 0) {
    parts.push(`HTTP ${rec.errorStatus}`);
  }
  if (typeof rec.errorReason === "string" && rec.errorReason.trim()) {
    parts.push(rec.errorReason.trim());
  }
  if (typeof rec.errorMessage === "string" && rec.errorMessage.trim()) {
    parts.push(rec.errorMessage.trim());
  }
  if (typeof rec.targetModelId === "string" && rec.targetModelId.trim()) {
    parts.push(`(${rec.targetModelId.trim()})`);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

async function loadDbDiagnostics(): Promise<{
  db: DbDiagnosticsMetadata;
  recentErrors: DiagnosticsReport["recentErrors"];
}> {
  if (!isSupabaseConfigured() || !isAdminSupabaseConfigured()) {
    return {
      db: {
        supabaseConnected: false,
        supabaseLatencyMs: null,
        supabaseError: isSupabaseConfigured()
          ? "SUPABASE_SERVICE_ROLE_KEY is missing"
          : "Supabase environment variables are not configured (local mode)",
        emailSettings: null,
        emailSummary: null,
        aiSettings: null,
        aiModelsCount: null,
        aiModelsByProvider: null,
        domainHealth: null,
      },
      recentErrors: {
        emailFailures: [],
        aiErrors: [],
        domainRuns: [],
      },
    };
  }

  const admin = createAdminClient();
  const startedAt = Date.now();

  try {
    const [
      emailSettingsRes,
      emailFailuresRes,
      emailQueuedRes,
      emailSuppressionsRes,
      aiSettingsRes,
      aiModelsRes,
      aiErrorsRes,
      domainRunsRes,
      domainHealthRes,
    ] = await Promise.all([
      admin
        .from("email_settings")
        .select(
          "email_provider, smtp_host, smtp_port, smtp_secure, smtp_user, smtp_from, smtp_name",
        )
        .eq("id", true)
        .maybeSingle(),
      admin
        .from("email_log")
        .select("id, kind, to_email, status, attempts, error, created_at")
        .in("status", ["failed", "cancelled"])
        .order("created_at", { ascending: false })
        .limit(20),
      admin
        .from("email_log")
        .select("id", { count: "exact", head: true })
        .eq("status", "queued"),
      admin
        .from("email_suppressions")
        .select("email", { count: "exact", head: true }),
      admin
        .from("ai_settings")
        .select("enabled, images_enabled, moderation_enabled, assistant_enabled, gateway_id")
        .eq("id", true)
        .maybeSingle(),
      admin
        .from("ai_models")
        .select("id, provider, enabled")
        .eq("enabled", true),
      admin
        .from("ai_requests")
        .select("id, task, status, error_code, model_ids, latency_ms, flags, created_at")
        .in("status", ["failed", "refused", "error"])
        .order("created_at", { ascending: false })
        .limit(20),
      admin
        .from("domain_job_runs")
        .select("id, job, status, duration_ms, count, error, started_at")
        .order("started_at", { ascending: false })
        .limit(15),
      admin
        .from("provider_health")
        .select(
          "provider, total_requests, total_failures, consecutive_failures, circuit_open_until, last_failure_at, last_success_at",
        )
        .limit(1)
        .maybeSingle(),
    ]);

    const latencyMs = Date.now() - startedAt;
    const firstFatalError =
      emailSettingsRes.error ?? aiSettingsRes.error ?? emailFailuresRes.error;

    const models = (aiModelsRes.data ?? []) as Array<{
      id?: string;
      provider?: string;
      enabled?: boolean;
    }>;
    const aiModelsByProvider: Record<string, number> = {};
    for (const model of models) {
      const providerKey = String(model.provider ?? "unknown");
      aiModelsByProvider[providerKey] = (aiModelsByProvider[providerKey] ?? 0) + 1;
    }

    const emailFailures: RecentEmailFailure[] = (
      (emailFailuresRes.data ?? []) as Array<Record<string, unknown>>
    ).map((row) => ({
      id: String(row.id ?? ""),
      kind: String(row.kind ?? "unknown"),
      toMasked: maskEmailAddress(typeof row.to_email === "string" ? row.to_email : null),
      status: String(row.status ?? "failed"),
      attempts: Number(row.attempts ?? 0),
      error: typeof row.error === "string" && row.error ? row.error : null,
      createdAt: String(row.created_at ?? ""),
    }));

    const aiErrors: RecentAiError[] = (
      (aiErrorsRes.data ?? []) as Array<Record<string, unknown>>
    ).map((row) => ({
      id: String(row.id ?? ""),
      task: String(row.task ?? "unknown"),
      status: String(row.status ?? "failed"),
      errorCode: typeof row.error_code === "string" && row.error_code ? row.error_code : null,
      detail: extractAiErrorDetail(row.flags),
      modelIds: Array.isArray(row.model_ids) ? row.model_ids.map(String) : [],
      latencyMs: asNumberOrNull(row.latency_ms),
      createdAt: String(row.created_at ?? ""),
    }));

    const domainRuns: RecentDomainRun[] = (
      (domainRunsRes.data ?? []) as Array<Record<string, unknown>>
    ).map((row) => ({
      id: String(row.id ?? ""),
      job: String(row.job ?? "unknown"),
      status: String(row.status ?? "ok"),
      durationMs: Number(row.duration_ms ?? 0),
      count: Number(row.count ?? 0),
      error: typeof row.error === "string" && row.error ? row.error : null,
      startedAt: String(row.started_at ?? ""),
    }));

    const healthRaw = domainHealthRes.data as Record<string, unknown> | null;
    const circuitUntil =
      typeof healthRaw?.circuit_open_until === "string"
        ? healthRaw.circuit_open_until
        : null;
    const circuitOpen = Boolean(circuitUntil && Date.parse(circuitUntil) > Date.now());

    return {
      db: {
        supabaseConnected: !firstFatalError,
        supabaseLatencyMs: latencyMs,
        supabaseError: firstFatalError ? firstFatalError.message : null,
        emailSettings: emailSettingsRes.data
          ? {
              email_provider: String(emailSettingsRes.data.email_provider ?? "auto"),
              smtp_host:
                typeof emailSettingsRes.data.smtp_host === "string"
                  ? emailSettingsRes.data.smtp_host
                  : null,
              smtp_port:
                typeof emailSettingsRes.data.smtp_port === "number"
                  ? emailSettingsRes.data.smtp_port
                  : null,
              smtp_secure:
                typeof emailSettingsRes.data.smtp_secure === "boolean"
                  ? emailSettingsRes.data.smtp_secure
                  : null,
              smtp_user:
                typeof emailSettingsRes.data.smtp_user === "string"
                  ? emailSettingsRes.data.smtp_user
                  : null,
              smtp_from:
                typeof emailSettingsRes.data.smtp_from === "string"
                  ? emailSettingsRes.data.smtp_from
                  : null,
              smtp_name:
                typeof emailSettingsRes.data.smtp_name === "string"
                  ? emailSettingsRes.data.smtp_name
                  : null,
            }
          : null,
        emailSummary: {
          queued: emailQueuedRes.count ?? 0,
          suppressions: emailSuppressionsRes.count ?? 0,
          recent_failures: emailFailures.length,
        },
        aiSettings: aiSettingsRes.data
          ? {
              enabled: aiSettingsRes.data.enabled !== false,
              images_enabled: aiSettingsRes.data.images_enabled !== false,
              moderation_enabled: aiSettingsRes.data.moderation_enabled !== false,
              assistant_enabled: aiSettingsRes.data.assistant_enabled !== false,
              gateway_id:
                typeof aiSettingsRes.data.gateway_id === "string"
                  ? aiSettingsRes.data.gateway_id
                  : null,
            }
          : null,
        aiModelsCount: models.length,
        aiModelsByProvider,
        domainHealth: healthRaw
          ? {
              provider:
                typeof healthRaw.provider === "string" ? healthRaw.provider : undefined,
              total_requests: Number(healthRaw.total_requests ?? 0),
              total_failures: Number(healthRaw.total_failures ?? 0),
              consecutive_failures: Number(healthRaw.consecutive_failures ?? 0),
              circuit_open: circuitOpen,
              circuit_open_until: circuitUntil,
              last_failure_at:
                typeof healthRaw.last_failure_at === "string"
                  ? healthRaw.last_failure_at
                  : null,
              last_success_at:
                typeof healthRaw.last_success_at === "string"
                  ? healthRaw.last_success_at
                  : null,
            }
          : null,
      },
      recentErrors: {
        emailFailures,
        aiErrors,
        domainRuns,
      },
    };
  } catch (error) {
    return {
      db: {
        supabaseConnected: false,
        supabaseLatencyMs: Date.now() - startedAt,
        supabaseError: error instanceof Error ? error.message : "Database query failed",
        emailSettings: null,
        emailSummary: null,
        aiSettings: null,
        aiModelsCount: null,
        aiModelsByProvider: null,
        domainHealth: null,
      },
      recentErrors: {
        emailFailures: [],
        aiErrors: [],
        domainRuns: [],
      },
    };
  }
}

export async function loadDiagnosticsReport(): Promise<DiagnosticsReport> {
  const { db, recentErrors } = await loadDbDiagnostics();
  const audit = collectConfigDiagnostics({ db });
  return { audit, db, recentErrors };
}

async function probeSupabase(): Promise<ProbeResult> {
  const startedAt = Date.now();
  const checkedAt = new Date().toISOString();
  if (!isSupabaseConfigured() || !isAdminSupabaseConfigured()) {
    return {
      probe: "supabase",
      label: "Supabase Database & Service Role",
      status: "off",
      latencyMs: Date.now() - startedAt,
      summary: "Not configured (running in local mode)",
      detail: isSupabaseConfigured()
        ? "NEXT_PUBLIC_SUPABASE_URL is set, but SUPABASE_SERVICE_ROLE_KEY is missing."
        : "Set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY.",
      checkedAt,
    };
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("ai_settings")
      .select("enabled")
      .eq("id", true)
      .maybeSingle();
    const latencyMs = Date.now() - startedAt;
    if (error) {
      return {
        probe: "supabase",
        label: "Supabase Database & Service Role",
        status: "error",
        latencyMs,
        summary: "Query failed",
        detail: error.message,
        checkedAt,
      };
    }
    return {
      probe: "supabase",
      label: "Supabase Database & Service Role",
      status: "ready",
      latencyMs,
      summary: `Connected (${latencyMs} ms)`,
      detail: `Service role query succeeded (ai_settings.enabled=${data?.enabled !== false}).`,
      checkedAt,
    };
  } catch (error) {
    return {
      probe: "supabase",
      label: "Supabase Database & Service Role",
      status: "error",
      latencyMs: Date.now() - startedAt,
      summary: "Connection exception",
      detail: error instanceof Error ? error.message : "Failed to connect to Supabase",
      checkedAt,
    };
  }
}

async function probeEmailConfig(): Promise<ProbeResult> {
  const startedAt = Date.now();
  const checkedAt = new Date().toISOString();
  try {
    let dbOverride: EmailTransport | null = null;
    let dbMode = "auto";
    if (isSupabaseConfigured() && isAdminSupabaseConfigured()) {
      const admin = createAdminClient();
      dbOverride = await getEmailProvider(admin);
      const settings = await getEmailSettings().catch(() => null);
      dbMode = settings?.email_provider ?? "auto";
    }

    const txTransport = transportForMessage({ kind: "admin_alert" }, dbOverride);
    const billingTransport = transportForMessage({ kind: "billing_receipt" }, dbOverride);
    const mktTransport = transportForMessage({ kind: "marketing_campaign" }, dbOverride);

    const workerReady = isApiWorkerConfigured();
    const hasResend = Boolean((process.env.RESEND_API_KEY ?? "").trim());
    const smtpHost = (process.env.SMTP_HOST ?? "").trim();

    let status: DiagnosticStatus = "ready";
    const warnings: string[] = [];

    for (const transport of new Set([txTransport, billingTransport, mktTransport])) {
      if (transport === "worker" && !workerReady) {
        status = "error";
        warnings.push("worker transport selected but AI_WORKER_URL / WORKER_SHARED_SECRET incomplete");
      } else if (transport === "resend" && !hasResend && !workerReady) {
        status = "error";
        warnings.push("resend transport selected without RESEND_API_KEY");
      } else if (transport === "smtp" && !smtpHost) {
        warnings.push("smtp transport selected without SMTP_HOST env var (verify DB SMTP settings)");
        if (status === "ready") status = "warning";
      } else if (transport === "console" || transport === "memory") {
        if (status === "ready") status = "off";
        warnings.push(`${transport} transport does not send real emails`);
      }
    }

    const latencyMs = Date.now() - startedAt;
    return {
      probe: "email_config",
      label: "Email Transport Resolution",
      status,
      latencyMs,
      summary: `tx=${txTransport} · billing=${billingTransport} · mkt=${mktTransport}`,
      detail:
        warnings.length > 0
          ? `DB override=${dbMode}. Issues: ${warnings.join("; ")}.`
          : `DB override=${dbMode}. All email streams resolved to valid configured transports.`,
      checkedAt,
    };
  } catch (error) {
    return {
      probe: "email_config",
      label: "Email Transport Resolution",
      status: "error",
      latencyMs: Date.now() - startedAt,
      summary: "Resolution failed",
      detail: error instanceof Error ? error.message : "Could not resolve email settings",
      checkedAt,
    };
  }
}

async function probeWorker(): Promise<ProbeResult> {
  const startedAt = Date.now();
  const checkedAt = new Date().toISOString();
  const workerOrigin = resolveApiWorkerOrigin();
  const hasSecret = Boolean((process.env.WORKER_SHARED_SECRET ?? "").trim());

  if (!workerOrigin || !hasSecret) {
    return {
      probe: "worker",
      label: "Cloudflare API Worker (KV / R2 / Relay)",
      status: "off",
      latencyMs: Date.now() - startedAt,
      summary: "Not configured",
      detail: !workerOrigin
        ? "AI_WORKER_URL / API_ORIGIN is not set."
        : "WORKER_SHARED_SECRET is not set.",
      checkedAt,
    };
  }

  try {
    const response = await signedWorkerFetch("/kv/keys?prefix=__diag__&limit=1", {
      method: "GET",
      timeoutMs: 6000,
    });
    const latencyMs = Date.now() - startedAt;

    if (response.ok) {
      return {
        probe: "worker",
        label: "Cloudflare API Worker (KV / R2 / Relay)",
        status: "ready",
        latencyMs,
        summary: `Authenticated (${response.status}, ${latencyMs} ms)`,
        detail: `Signed HMAC request to ${new URL(workerOrigin).host} succeeded.`,
        checkedAt,
      };
    }

    if (response.status === 401 || response.status === 403) {
      return {
        probe: "worker",
        label: "Cloudflare API Worker (KV / R2 / Relay)",
        status: "error",
        latencyMs,
        summary: `Auth rejected (${response.status})`,
        detail: "The API worker rejected the HMAC signature. Verify WORKER_SHARED_SECRET matches the worker deployment.",
        checkedAt,
      };
    }

    return {
      probe: "worker",
      label: "Cloudflare API Worker (KV / R2 / Relay)",
      status: "warning",
      latencyMs,
      summary: `HTTP ${response.status} (${latencyMs} ms)`,
      detail: `Worker responded with HTTP ${response.status} on KV health check.`,
      checkedAt,
    };
  } catch (error) {
    return {
      probe: "worker",
      label: "Cloudflare API Worker (KV / R2 / Relay)",
      status: "error",
      latencyMs: Date.now() - startedAt,
      summary: "Unreachable",
      detail: error instanceof Error ? error.message : "Signed worker request failed",
      checkedAt,
    };
  }
}

async function probeAiSupplier(): Promise<ProbeResult> {
  const startedAt = Date.now();
  const checkedAt = new Date().toISOString();
  const config = aiConfig();

  if (!config.enabled) {
    return {
      probe: "ai",
      label: `AI Supplier (${config.provider})`,
      status: "off",
      latencyMs: Date.now() - startedAt,
      summary: "Disabled by AI_ENABLED=false",
      detail: "Set AI_ENABLED=true to run live inference checks.",
      checkedAt,
    };
  }

  if (config.provider !== "fake" && !hasAiProviderCredentials(config)) {
    return {
      probe: "ai",
      label: `AI Supplier (${config.provider})`,
      status: "error",
      latencyMs: Date.now() - startedAt,
      summary: "Missing credentials",
      detail:
        config.provider === "bedrock"
          ? `Amazon Bedrock (${config.bedrock.region}, ${config.bedrock.apiMode}) is missing AWS_BEARER_TOKEN_BEDROCK (or BEDROCK_API_KEY).`
          : "Workers AI lacks AI_WORKER_URL + WORKER_SHARED_SECRET and CF_AI_ACCOUNT_ID + CF_AI_API_TOKEN.",
      checkedAt,
    };
  }

  let probeModelId =
    config.provider === "bedrock"
      ? config.bedrock.models.quality
      : "@cf/meta/llama-3.1-8b-instruct";
  let secondaryModelId: string | null =
    config.provider === "bedrock" &&
    config.bedrock.models.fast &&
    config.bedrock.models.fast !== probeModelId
      ? config.bedrock.models.fast
      : null;

  if (config.provider === "bedrock" && isAdminSupabaseConfigured()) {
    try {
      const dbModels = await loadAiModels(createAdminClient(), config);
      const activeWriter = modelFor("writer", { preferQuality: true }, dbModels);
      const activeGuardOrFast =
        modelFor("guard", {}, dbModels) ??
        modelFor("writer", { preferCheap: true }, dbModels);
      if (activeWriter?.modelId) {
        probeModelId = activeWriter.modelId;
      }
      secondaryModelId =
        activeGuardOrFast?.modelId && activeGuardOrFast.modelId !== probeModelId
          ? activeGuardOrFast.modelId
          : null;
    } catch {
      // Fall back to env config slots if DB model lookup fails
    }
  }

  try {
    const provider = createAiProvider(config);
    const result = await provider.generateText({
      modelId: probeModelId,
      messages: [
        {
          role: "user",
          content: 'Reply with only the single word "OK".',
        },
      ],
      maxTokens: 128,
      temperature: 0,
      timeoutMs: 15_000,
    });

    let secondaryNote = "";
    if (secondaryModelId) {
      const fastResult = await provider.generateText({
        modelId: secondaryModelId,
        messages: [{ role: "user", content: 'Reply with only the single word "OK".' }],
        maxTokens: 128,
        temperature: 0,
        timeoutMs: 15_000,
      });
      secondaryNote = ` · Fast/guard (${fastResult.modelId ?? secondaryModelId}) OK`;
    }

    const latencyMs = Date.now() - startedAt;
    const tokens =
      result.usage?.totalTokens ??
      ((result.usage?.inputTokens ?? 0) + (result.usage?.outputTokens ?? 0));

    const imageNote =
      config.imageProvider === "workers-ai" && config.provider !== "workers-ai"
        ? " · Images: Workers AI (@cf/black-forest-labs/flux-1-schnell)"
        : "";

    return {
      probe: "ai",
      label: `AI Supplier (${config.provider})`,
      status: config.provider === "fake" ? "off" : "ready",
      latencyMs,
      summary:
        config.provider === "fake"
          ? `Fake provider responded (${latencyMs} ms)`
          : `${result.modelId ?? probeModelId} responded (${latencyMs} ms)`,
      detail: `Model ${result.modelId ?? probeModelId} succeeded${secondaryNote}${imageNote}${tokens > 0 ? ` · Tokens: ${tokens}` : ""}${config.provider === "bedrock" ? ` · Region: ${config.bedrock.region} · Mode: ${config.bedrock.apiMode}` : ""}.`,
      checkedAt,
      meta: {
        provider: config.provider,
        imageProvider: config.imageProvider,
        modelId: result.modelId ?? probeModelId,
        tokens: tokens || 0,
      },
    };
  } catch (error) {
    const latencyMs = Date.now() - startedAt;
    const message = error instanceof Error ? error.message : "AI probe failed";
    const errRec = error as {
      code?: unknown;
      providerCode?: unknown;
      status?: unknown;
      details?: Record<string, unknown>;
    };
    const code = typeof errRec.code === "string" ? errRec.code : null;
    const providerCode =
      typeof errRec.providerCode === "string" ? errRec.providerCode : null;
    const httpStatus = typeof errRec.status === "number" ? errRec.status : null;
    const reason =
      errRec.details && typeof errRec.details.reason === "string"
        ? errRec.details.reason
        : null;
    const useCaseHint = /use case details/i.test(message)
      ? "AWS Bedrock fix: Open Amazon Bedrock Console → Model catalog → click an Anthropic Claude model → Open in playground → submit the Anthropic use case details form."
      : null;

    return {
      probe: "ai",
      label: `AI Supplier (${config.provider})`,
      status: "error",
      latencyMs,
      summary: code
        ? `${code}${providerCode ? ` (${providerCode})` : httpStatus ? ` (HTTP ${httpStatus})` : ""}`
        : "Inference error",
      detail: [
        `Model: ${probeModelId}`,
        config.provider === "bedrock" ? `Region: ${config.bedrock.region}` : null,
        reason ? `Reason: ${reason}` : null,
        message,
        useCaseHint,
      ]
        .filter(Boolean)
        .join(" · "),
      checkedAt,
      meta: {
        provider: config.provider,
        imageProvider: config.imageProvider,
        modelId: probeModelId,
        errorCode: code,
        providerCode,
        httpStatus,
      },
    };
  }
}

async function probeDomains(): Promise<ProbeResult> {
  const startedAt = Date.now();
  const checkedAt = new Date().toISOString();
  const config = readDomainsConfig();

  try {
    const provider = createHostnameProvider(config);
    const setup = await provider.checkSetup();

    let dohOk = false;
    let dohDetail = "";
    const firstDoh = config.dohEndpoints[0];
    if (firstDoh) {
      try {
        const dohUrl = `${firstDoh}?name=${encodeURIComponent(config.rootDomain)}&type=A`;
        const res = await fetch(dohUrl, {
          headers: { accept: "application/dns-json" },
          signal: AbortSignal.timeout(4000),
        });
        dohOk = res.ok;
        dohDetail = `DoH (${new URL(firstDoh).hostname}): HTTP ${res.status}`;
      } catch {
        dohDetail = `DoH (${firstDoh}): unreachable`;
      }
    }

    const latencyMs = Date.now() - startedAt;
    const isFake = config.provider === "fake";
    const status: DiagnosticStatus = isFake
      ? "off"
      : setup.ok && dohOk
        ? "ready"
        : setup.problems.length > 0
          ? "error"
          : "warning";

    return {
      probe: "domains",
      label: `Domains & DNS (${config.provider})`,
      status,
      latencyMs,
      summary: isFake
        ? `Fake domains provider (${dohOk ? "DoH reachable" : "DoH check failed"})`
        : setup.ok
          ? `Cloudflare SaaS active (${latencyMs} ms)`
          : `${setup.problems.length} problem(s) detected`,
      detail: [
        isFake
          ? "Using simulated hostname provider (DOMAINS_PROVIDER=fake)."
          : setup.ok
            ? `Fallback origin and catch-all routes ready (target ${config.cnameTarget}).`
            : setup.problems.join(" "),
        dohDetail,
      ]
        .filter(Boolean)
        .join(" · "),
      checkedAt,
    };
  } catch (error) {
    return {
      probe: "domains",
      label: `Domains & DNS (${config.provider})`,
      status: "error",
      latencyMs: Date.now() - startedAt,
      summary: "Setup check failed",
      detail: error instanceof Error ? error.message : "Could not check domain provider setup",
      checkedAt,
    };
  }
}

async function probeBilling(): Promise<ProbeResult> {
  const startedAt = Date.now();
  const checkedAt = new Date().toISOString();

  let providerName: string;
  try {
    providerName = paymentProviderName();
  } catch (error) {
    return {
      probe: "billing",
      label: "Billing & Payments",
      status: "error",
      latencyMs: Date.now() - startedAt,
      summary: "Invalid PAYMENT_PROVIDER",
      detail: error instanceof Error ? error.message : "Invalid PAYMENT_PROVIDER value",
      checkedAt,
    };
  }

  if (providerName === "fake") {
    return {
      probe: "billing",
      label: "Billing & Payments (fake)",
      status: "off",
      latencyMs: Date.now() - startedAt,
      summary: "Fake checkout provider active",
      detail: "Set PAYMENT_PROVIDER=pesapal with live/sandbox keys to verify real payment API auth.",
      checkedAt,
    };
  }

  const env = (process.env.PESAPAL_ENV ?? "").trim().toLowerCase();
  const key = (process.env.PESAPAL_CONSUMER_KEY ?? "").trim();
  const secret = (process.env.PESAPAL_CONSUMER_SECRET ?? "").trim();

  if ((env !== "sandbox" && env !== "live") || !key || !secret) {
    return {
      probe: "billing",
      label: "Billing & Payments (Pesapal)",
      status: "error",
      latencyMs: Date.now() - startedAt,
      summary: "Missing Pesapal credentials",
      detail: `PESAPAL_ENV="${env || "unset"}", key ${key ? "set" : "missing"}, secret ${secret ? "set" : "missing"}.`,
      checkedAt,
    };
  }

  const baseUrl =
    env === "live"
      ? "https://pay.pesapal.com/v3/api"
      : "https://cybqa.pesapal.com/pesapalv3/api";

  try {
    const res = await fetch(`${baseUrl}/Auth/RequestToken`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ consumer_key: key, consumer_secret: secret }),
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    const latencyMs = Date.now() - startedAt;
    const body = (await res.json().catch(() => null)) as
      | { token?: string; error?: { message?: string } | string | null; expiryDate?: string }
      | null;

    if (!res.ok || !body?.token) {
      const errMsg =
        typeof body?.error === "string"
          ? body.error
          : body?.error && typeof body.error === "object" && typeof body.error.message === "string"
            ? body.error.message
            : `Pesapal returned HTTP ${res.status}`;
      return {
        probe: "billing",
        label: `Billing & Payments (Pesapal ${env})`,
        status: "error",
        latencyMs,
        summary: `Token auth failed (${res.status})`,
        detail: errMsg,
        checkedAt,
      };
    }

    return {
      probe: "billing",
      label: `Billing & Payments (Pesapal ${env})`,
      status: "ready",
      latencyMs,
      summary: `Auth token acquired (${latencyMs} ms)`,
      detail: `Successfully authenticated with Pesapal ${env} API${process.env.PESAPAL_IPN_ID ? " · IPN ID set" : " · Warning: PESAPAL_IPN_ID missing"}.`,
      checkedAt,
    };
  } catch (error) {
    return {
      probe: "billing",
      label: `Billing & Payments (Pesapal ${env})`,
      status: "error",
      latencyMs: Date.now() - startedAt,
      summary: "Unreachable",
      detail: error instanceof Error ? error.message : "Could not reach Pesapal API",
      checkedAt,
    };
  }
}

export async function probeTestEmail(recipientEmail: string): Promise<ProbeResult> {
  const startedAt = Date.now();
  const checkedAt = new Date().toISOString();
  const cleanTo = recipientEmail.trim().toLowerCase();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanTo)) {
    return {
      probe: "email_send_test",
      label: "Live Email Delivery Test",
      status: "error",
      latencyMs: Date.now() - startedAt,
      summary: "Invalid recipient address",
      detail: "Enter a valid destination email address for the test send.",
      checkedAt,
    };
  }

  let transportUsed: string = "unknown";
  try {
    let dbOverride: EmailTransport | null = null;
    if (isSupabaseConfigured() && isAdminSupabaseConfigured()) {
      dbOverride = await getEmailProvider(createAdminClient());
    }
    transportUsed = transportForMessage({ kind: "admin_alert" }, dbOverride);
  } catch {
    transportUsed = transportForMessage({ kind: "admin_alert" });
  }

  const content = adminAlertEmail({
    title: "Get-On Diagnostics: Email Comms Check",
    summary: `This diagnostic test confirmed outbound email routing using transport "${transportUsed}" at ${checkedAt}.`,
  });

  const result = await sendEmail({
    to: cleanTo,
    subject: content.subject,
    text: content.text,
    html: content.html,
    kind: "admin_alert",
    relatedType: "diagnostic_test",
  });

  const latencyMs = Date.now() - startedAt;

  let logError: string | null = null;
  if (result.logId && isSupabaseConfigured() && isAdminSupabaseConfigured()) {
    const { data } = await createAdminClient()
      .from("email_log")
      .select("error")
      .eq("id", result.logId)
      .maybeSingle();
    if (data && typeof data.error === "string" && data.error) {
      logError = data.error;
    }
  }

  const status: DiagnosticStatus =
    result.status === "sent"
      ? transportUsed === "memory" || transportUsed === "console"
        ? "off"
        : "ready"
      : result.status === "queued"
        ? "warning"
        : "error";

  return {
    probe: "email_send_test",
    label: "Live Email Delivery Test",
    status,
    latencyMs,
    summary: `${result.status.toUpperCase()} via ${transportUsed} (${latencyMs} ms)`,
    detail:
      result.status === "sent"
        ? `Sent to ${maskEmailAddress(cleanTo)}${result.messageId ? ` · Message ID: ${result.messageId}` : ""}${transportUsed === "memory" || transportUsed === "console" ? " (Note: simulated transport does not hit an external inbox)" : ""}.`
        : result.status === "suppressed"
          ? `Recipient ${maskEmailAddress(cleanTo)} is on the suppression list (email_suppressions).`
          : `Status: ${result.status}${logError ? ` · Error: ${logError}` : ""}.`,
    checkedAt,
    meta: {
      transport: transportUsed,
      deliveryStatus: result.status,
      logId: result.logId,
      messageId: result.messageId,
    },
  };
}

export async function runDiagnosticProbes(input: {
  probe: DiagnosticProbeId;
  testEmailTo?: string;
}): Promise<ProbeResult[]> {
  if (input.probe === "email_send_test") {
    return [await probeTestEmail(input.testEmailTo ?? "")];
  }

  if (input.probe === "all") {
    return Promise.all([
      probeSupabase(),
      probeEmailConfig(),
      probeAiSupplier(),
      probeWorker(),
      probeDomains(),
      probeBilling(),
    ]);
  }

  switch (input.probe) {
    case "supabase":
      return [await probeSupabase()];
    case "email_config":
      return [await probeEmailConfig()];
    case "ai":
      return [await probeAiSupplier()];
    case "worker":
      return [await probeWorker()];
    case "domains":
      return [await probeDomains()];
    case "billing":
      return [await probeBilling()];
    default:
      return [];
  }
}
