import {
  bedrockRegionPrefix,
  defaultBedrockModelsForRegion,
  isBedrockVisionModel,
} from "@get-on/ai";

export type DiagnosticCategory =
  | "email"
  | "ai"
  | "database"
  | "cloudflare"
  | "domains"
  | "billing"
  | "security";

export type DiagnosticStatus = "ready" | "warning" | "error" | "off";

export type DiagnosticCategoryMeta = {
  id: DiagnosticCategory;
  label: string;
  description: string;
};

export const DIAGNOSTIC_CATEGORIES: readonly DiagnosticCategoryMeta[] = [
  {
    id: "email",
    label: "Email Comms",
    description: "Active transport, stream routing, SMTP/Resend/Worker credentials, and bounce protections.",
  },
  {
    id: "ai",
    label: "AI Suppliers",
    description: "Amazon Bedrock / Workers AI credentials, model slots, and moderation settings.",
  },
  {
    id: "database",
    label: "Database & Auth",
    description: "Supabase connectivity, service role key, Google auth, and admin guards.",
  },
  {
    id: "cloudflare",
    label: "Worker, R2 & Stats",
    description: "Signed Cloudflare API worker origin, R2/KV storage, and site analytics tokens.",
  },
  {
    id: "domains",
    label: "Domains & SSL",
    description: "Cloudflare for SaaS custom hostnames, DoH resolvers, RDAP, and fallback origin.",
  },
  {
    id: "billing",
    label: "Payments & Billing",
    description: "Pesapal live/sandbox checkout credentials, IPN hook, and callback URL.",
  },
  {
    id: "security",
    label: "Security & Ops",
    description: "Turnstile bot protection, HMAC token secrets, field encryption keys, and cron auth.",
  },
];

export type DiagnosticCheck = {
  id: string;
  category: DiagnosticCategory;
  title: string;
  status: DiagnosticStatus;
  activeSummary: string;
  envVars: string[];
  missingVars: string[];
  details: string;
  remediation: string | null;
};

export type DiagnosticSummaryCounts = {
  total: number;
  ready: number;
  warning: number;
  error: number;
  off: number;
  byCategory: Record<
    DiagnosticCategory,
    {
      total: number;
      ready: number;
      warning: number;
      error: number;
      off: number;
    }
  >;
};

export type DbDiagnosticsMetadata = {
  supabaseConnected: boolean;
  supabaseLatencyMs: number | null;
  supabaseError: string | null;
  emailSettings: {
    email_provider: string;
    smtp_host: string | null;
    smtp_port: number | null;
    smtp_secure: boolean | null;
    smtp_user: string | null;
    smtp_from: string | null;
    smtp_name: string | null;
  } | null;
  emailSummary: Record<string, number> | null;
  aiSettings: {
    enabled: boolean;
    images_enabled: boolean;
    moderation_enabled: boolean;
    assistant_enabled: boolean;
    gateway_id: string | null;
  } | null;
  aiModelsCount: number | null;
  aiModelsByProvider: Record<string, number> | null;
  domainHealth: {
    provider?: string;
    total_requests?: number;
    total_failures?: number;
    consecutive_failures?: number;
    circuit_open?: boolean;
    circuit_open_until?: string | null;
    last_failure_at?: string | null;
    last_success_at?: string | null;
  } | null;
};

export type DiagnosticsAuditResult = {
  generatedAt: string;
  checks: DiagnosticCheck[];
  summary: DiagnosticSummaryCounts;
  runtime: {
    nodeEnv: string;
    isProduction: boolean;
    appOrigin: string;
    workerOrigin: string;
    emailEffectiveTransactional: string;
    emailEffectiveMarketing: string;
    aiProvider: string;
    domainsProvider: string;
    paymentProvider: string;
  };
};

const KNOWN_DEV_PLACEHOLDERS = new Set([
  "dev-form-token-secret-change-me",
  "dev-salt",
  "dev-referral-salt-change-me",
  "dev-download-secret",
  "dev-marketing-secret",
]);

const TURNSTILE_TEST_VALUES = new Set([
  "1x0000000000000000000000000000000AA",
  "2x0000000000000000000000000000000AA",
  "1x00000000000000000000AA",
  "2x00000000000000000000AB",
]);

function trimmed(env: NodeJS.ProcessEnv, key: string): string {
  return (env[key] ?? "").trim();
}

function hasValue(env: NodeJS.ProcessEnv, key: string): boolean {
  return trimmed(env, key).length > 0;
}

function isProdRuntime(env: NodeJS.ProcessEnv): boolean {
  const origin = trimmed(env, "APP_ORIGIN") || trimmed(env, "NEXT_PUBLIC_SITE_URL");
  if (origin && !/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(origin)) {
    return true;
  }
  return env.NODE_ENV === "production" && !/^https?:\/\/localhost/i.test(origin);
}

function resolveWorkerOriginFromEnv(env: NodeJS.ProcessEnv): string {
  const explicit = (trimmed(env, "AI_WORKER_URL") || trimmed(env, "API_ORIGIN")).replace(
    /\/+$/,
    "",
  );
  if (explicit) return explicit;
  const workerSecret = trimmed(env, "WORKER_SHARED_SECRET");
  const appOrigin = trimmed(env, "APP_ORIGIN") || trimmed(env, "NEXT_PUBLIC_SITE_URL");
  if (workerSecret && /(?:^|\/\/)(?:www\.)?get-on\.tech(?:\/|$)/i.test(appOrigin)) {
    return "https://api.get-on.tech";
  }
  return "";
}

function validHostFromUrl(raw: string): string {
  try {
    return new URL(raw).host;
  } catch {
    return raw ? "(invalid URL)" : "(not set)";
  }
}

function emptyCategorySummary() {
  return { total: 0, ready: 0, warning: 0, error: 0, off: 0 };
}

export function collectConfigDiagnostics(options?: {
  env?: NodeJS.ProcessEnv;
  db?: DbDiagnosticsMetadata | null;
  now?: Date;
}): DiagnosticsAuditResult {
  const env = options?.env ?? process.env;
  const db = options?.db ?? null;
  const prod = isProdRuntime(env);
  const checks: DiagnosticCheck[] = [];

  const workerOrigin = resolveWorkerOriginFromEnv(env);
  const workerSecretSet = hasValue(env, "WORKER_SHARED_SECRET");
  const workerReady = Boolean(workerOrigin && workerSecretSet);

  const appOrigin =
    trimmed(env, "NEXT_PUBLIC_SITE_URL") ||
    trimmed(env, "APP_ORIGIN") ||
    "http://localhost:3000";

  // ---------------------------------------------------------------------------
  // 1. EMAIL COMMUNICATIONS
  // ---------------------------------------------------------------------------
  const dbEmailProvider = (db?.emailSettings?.email_provider ?? "auto").trim().toLowerCase();
  const envEmailProvider = (trimmed(env, "EMAIL_PROVIDER") || trimmed(env, "EMAIL_TRANSPORT")).toLowerCase();

  const effectiveTransport = (stream: "transactional" | "marketing"): string => {
    if (dbEmailProvider && dbEmailProvider !== "auto") return dbEmailProvider;
    if (envEmailProvider) return envEmailProvider;
    if (workerReady) return "worker";
    return stream === "marketing" ? "ses" : "resend";
  };

  const transactionalTransport = effectiveTransport("transactional");
  const marketingTransport = effectiveTransport("marketing");

  const hasResendKey = hasValue(env, "RESEND_API_KEY");
  const smtpHost = db?.emailSettings?.smtp_host?.trim() || trimmed(env, "SMTP_HOST");
  const smtpUser = db?.emailSettings?.smtp_user?.trim() || trimmed(env, "SMTP_USER");
  const smtpFrom = db?.emailSettings?.smtp_from?.trim() || trimmed(env, "SMTP_FROM");
  const smtpPasswordSet = hasValue(env, "SMTP_PASSWORD");

  // Active email transport routing check
  (() => {
    const missing: string[] = [];
    let status: DiagnosticStatus = "ready";
    let details = `DB override: ${dbEmailProvider || "auto"} · Env: ${envEmailProvider || "auto"} · Transactional: ${transactionalTransport} · Marketing: ${marketingTransport}.`;
    let remediation: string | null = null;

    const usesTransport = (name: string) =>
      transactionalTransport === name || marketingTransport === name;

    if (usesTransport("console") || usesTransport("memory")) {
      status = prod ? "warning" : "off";
      details += " Emails are written to console/memory instead of delivering to real inboxes.";
      remediation =
        "Set EMAIL_PROVIDER (or Admin Email settings) to worker, resend, ses, or smtp in production.";
    } else {
      if (usesTransport("worker") && !workerReady) {
        if (!workerOrigin) missing.push("AI_WORKER_URL or API_ORIGIN");
        if (!workerSecretSet) missing.push("WORKER_SHARED_SECRET");
      }
      if (usesTransport("resend") && !hasResendKey && !workerReady) {
        missing.push("RESEND_API_KEY");
      }
      if (usesTransport("smtp")) {
        if (!smtpHost) missing.push("SMTP_HOST");
        if (!smtpFrom) missing.push("SMTP_FROM");
        if (smtpUser && !smtpPasswordSet) missing.push("SMTP_PASSWORD");
      }
      if (usesTransport("ses") && !workerReady) {
        missing.push("WORKER_SHARED_SECRET + AI_WORKER_URL (or switch transport)");
      }
      if (missing.length > 0) {
        status = "error";
        details += ` Active transport lacks credentials: ${missing.join(", ")}. Deliveries will fall back to memory or fail.`;
        remediation = `Configure ${missing.join(", ")} or switch transport in Admin → Email.`;
      }
    }

    checks.push({
      id: "email_transport_routing",
      category: "email",
      title: "Email Transport & Stream Routing",
      status,
      activeSummary: `${transactionalTransport} (tx) / ${marketingTransport} (mkt)`,
      envVars: ["EMAIL_PROVIDER", "EMAIL_TRANSPORT", "WORKER_SHARED_SECRET", "RESEND_API_KEY"],
      missingVars: missing,
      details,
      remediation,
    });
  })();

  // Worker email relay & Resend fallback
  (() => {
    const missing: string[] = [];
    if (!workerOrigin) missing.push("AI_WORKER_URL / API_ORIGIN");
    if (!workerSecretSet) missing.push("WORKER_SHARED_SECRET");
    const hasResend = hasResendKey;
    let status: DiagnosticStatus = "ready";
    let details = "";
    let remediation: string | null = null;

    if (workerReady) {
      details = `Signed worker relay ready at ${validHostFromUrl(workerOrigin)}.${hasResend ? " Direct RESEND_API_KEY is also configured." : ""}`;
    } else if (hasResend) {
      status = "warning";
      details = `Direct RESEND_API_KEY configured (worker relay incomplete: missing ${missing.join(", ")}).`;
      remediation = "Set both AI_WORKER_URL and WORKER_SHARED_SECRET if routing email through the API worker.";
    } else {
      status = prod ? "warning" : "off";
      details = "Neither Cloudflare Worker email relay nor RESEND_API_KEY is configured.";
      remediation = "Set WORKER_SHARED_SECRET + AI_WORKER_URL, or configure RESEND_API_KEY.";
    }

    checks.push({
      id: "email_worker_resend",
      category: "email",
      title: "Worker Email Relay & Resend API",
      status,
      activeSummary: workerReady
        ? `Worker (${validHostFromUrl(workerOrigin)})`
        : hasResend
          ? "Direct Resend"
          : "Not configured",
      envVars: ["AI_WORKER_URL", "API_ORIGIN", "WORKER_SHARED_SECRET", "RESEND_API_KEY", "RESEND_API_BASE"],
      missingVars: workerReady || hasResend ? [] : missing,
      details,
      remediation,
    });
  })();

  // SMTP configuration check
  (() => {
    const anySmtpSet = Boolean(smtpHost || smtpUser || smtpFrom || smtpPasswordSet);
    const missing: string[] = [];
    if (anySmtpSet || transactionalTransport === "smtp") {
      if (!smtpHost) missing.push("SMTP_HOST");
      if (!smtpFrom) missing.push("SMTP_FROM");
      if (!smtpUser) missing.push("SMTP_USER");
      if (!smtpPasswordSet) missing.push("SMTP_PASSWORD");
    }
    const status: DiagnosticStatus =
      transactionalTransport === "smtp"
        ? missing.length > 0
          ? "error"
          : "ready"
        : anySmtpSet
          ? missing.length > 0
            ? "warning"
            : "ready"
          : "off";

    checks.push({
      id: "email_smtp",
      category: "email",
      title: "SMTP Relay Configuration",
      status,
      activeSummary: smtpHost ? `${smtpHost}:${db?.emailSettings?.smtp_port ?? (trimmed(env, "SMTP_PORT") || "587")}` : "Not enabled",
      envVars: ["SMTP_HOST", "SMTP_PORT", "SMTP_SECURE", "SMTP_USER", "SMTP_PASSWORD", "SMTP_FROM", "SMTP_NAME"],
      missingVars: missing,
      details: smtpHost
        ? `Host ${smtpHost}, user ${smtpUser ? "set" : "missing"}, password ${smtpPasswordSet ? "set" : "missing"}, sender ${smtpFrom || "missing"}.`
        : "SMTP is optional unless selected as your email transport.",
      remediation: missing.length > 0 ? `Provide ${missing.join(", ")} in environment variables or Admin → Email.` : null,
    });
  })();

  // SES webhooks, daily guard, tracking & sender addresses
  (() => {
    const sesDaily = trimmed(env, "SES_DAILY_LIMIT");
    const snsTopic = trimmed(env, "SES_SNS_TOPIC_ARN");
    const trackingBase = trimmed(env, "EMAIL_TRACKING_BASE");
    const senderAddresses = [
      trimmed(env, "TEAM_EMAIL"),
      trimmed(env, "SUPPORT_EMAIL"),
      trimmed(env, "BILLING_EMAIL"),
      trimmed(env, "ABUSE_EMAIL"),
    ].filter(Boolean);

    const missing: string[] = [];
    if (!trackingBase && prod) missing.push("EMAIL_TRACKING_BASE");
    if ((transactionalTransport === "ses" || marketingTransport === "ses") && !snsTopic) {
      missing.push("SES_SNS_TOPIC_ARN");
    }
    if ((transactionalTransport === "ses" || marketingTransport === "ses") && !sesDaily) {
      missing.push("SES_DAILY_LIMIT");
    }

    const status: DiagnosticStatus = missing.length > 0 ? "warning" : "ready";
    checks.push({
      id: "email_tracking_ses",
      category: "email",
      title: "Deliverability, SNS Bounces & Senders",
      status,
      activeSummary: `${senderAddresses.length} custom sender(s) · ${trackingBase ? "Tracking active" : "Default tracking"}`,
      envVars: [
        "EMAIL_TRACKING_BASE",
        "SES_DAILY_LIMIT",
        "SES_SNS_TOPIC_ARN",
        "TEAM_EMAIL",
        "SUPPORT_EMAIL",
        "BILLING_EMAIL",
        "ABUSE_EMAIL",
      ],
      missingVars: missing,
      details: `Tracking base: ${trackingBase ? validHostFromUrl(trackingBase) : "fallback to site origin"} · SES daily cap: ${sesDaily || "unlimited"} · SNS ARN: ${snsTopic ? "verified topic configured" : "not restricted"}.`,
      remediation:
        missing.length > 0
          ? `Set ${missing.join(", ")} for verified bounce webhooks, open/click tracking, and quota protection.`
          : null,
    });
  })();

  // ---------------------------------------------------------------------------
  // 2. AI SUPPLIERS & MODELS
  // ---------------------------------------------------------------------------
  const rawAiProvider = trimmed(env, "AI_PROVIDER").toLowerCase();
  const aiProvider =
    rawAiProvider === "fake"
      ? "fake"
      : rawAiProvider === "workers-ai" || rawAiProvider === "workers"
        ? "workers-ai"
        : "bedrock";
  const aiEnabledEnv = env.AI_ENABLED !== "false";
  const aiImagesEnabledEnv = env.AI_IMAGES_ENABLED !== "false";
  const dbAiEnabled = db?.aiSettings ? db.aiSettings.enabled : aiEnabledEnv;

  const bedrockRegion =
    trimmed(env, "BEDROCK_REGION") ||
    trimmed(env, "AWS_BEDROCK_REGION") ||
    trimmed(env, "AWS_REGION") ||
    "us-east-1";
  const bedrockBearer =
    trimmed(env, "AWS_BEARER_TOKEN_BEDROCK") || trimmed(env, "BEDROCK_API_KEY");
  const bedrockApiMode =
    trimmed(env, "BEDROCK_API_MODE").toLowerCase() === "converse"
      ? "converse"
      : "converse-stream";
  const bedrockHasCreds = Boolean(bedrockBearer);

  const cfAiAccount = trimmed(env, "CF_AI_ACCOUNT_ID");
  const cfAiToken = trimmed(env, "CF_AI_API_TOKEN");
  const cfAiGateway = trimmed(env, "AI_GATEWAY_ID") || db?.aiSettings?.gateway_id || "";
  const workersAiReady = Boolean(workerReady || (cfAiAccount && cfAiToken));

  const explicitBedrockImageModel = trimmed(env, "BEDROCK_MODEL_IMAGE");
  const explicitImageProvider = trimmed(env, "AI_IMAGE_PROVIDER").toLowerCase();
  const imageProvider =
    explicitImageProvider === "fake"
      ? "fake"
      : explicitImageProvider === "workers-ai" || explicitImageProvider === "workers"
        ? "workers-ai"
        : explicitImageProvider === "bedrock"
          ? "bedrock"
          : aiProvider === "fake"
            ? "fake"
            : aiProvider === "workers-ai"
              ? "workers-ai"
              : !explicitBedrockImageModel &&
                  (workersAiReady || bedrockRegion.toLowerCase() === "eu-north-1")
                ? "workers-ai"
                : "bedrock";

  // Primary AI Supplier check
  (() => {
    const missing: string[] = [];
    let status: DiagnosticStatus = "ready";
    let details = "";
    let remediation: string | null = null;

    if (!aiEnabledEnv || !dbAiEnabled) {
      status = "off";
      details = !aiEnabledEnv
        ? "AI_ENABLED=false disables all AI generation across the platform."
        : "Platform ai_settings.enabled is switched OFF in the database.";
      remediation = "Re-enable AI in Admin → AI or set AI_ENABLED=true.";
    } else if (aiProvider === "fake") {
      status = prod ? "warning" : "off";
      details = "AI_PROVIDER=fake returns deterministic mock outputs (no external AI billing or generation).";
      remediation = prod ? "Set AI_PROVIDER=bedrock (or remove fake override) in production." : null;
    } else if (aiProvider === "bedrock") {
      if (!bedrockHasCreds) {
        status = "error";
        missing.push("AWS_BEARER_TOKEN_BEDROCK (or BEDROCK_API_KEY)");
        details = `Amazon Bedrock (${bedrockApiMode}) is selected in ${bedrockRegion}, but the Bedrock API key is missing.`;
        remediation = "Set AWS_BEARER_TOKEN_BEDROCK (or BEDROCK_API_KEY) and BEDROCK_REGION.";
      } else {
        details = `Amazon Bedrock active in ${bedrockRegion} via ${bedrockApiMode} (Bearer API key).${imageProvider === "workers-ai" ? " Images routed via Workers AI (FLUX.1 Schnell)." : ""}`;
      }
    } else {
      // workers-ai
      if (!workersAiReady) {
        status = "error";
        if (!cfAiAccount) missing.push("CF_AI_ACCOUNT_ID");
        if (!cfAiToken) missing.push("CF_AI_API_TOKEN");
        details = "Workers AI is active, but neither Worker proxy nor Cloudflare AI tokens are configured.";
        remediation = "Configure AI_WORKER_URL + WORKER_SHARED_SECRET or CF_AI_ACCOUNT_ID + CF_AI_API_TOKEN.";
      } else {
        details = workerReady
          ? `Workers AI routed via signed API worker (${validHostFromUrl(workerOrigin)}).`
          : `Workers AI direct REST via Cloudflare account.${cfAiGateway ? ` Gateway: ${cfAiGateway}.` : ""}`;
      }
    }

    checks.push({
      id: "ai_primary_supplier",
      category: "ai",
      title: "Primary AI Supplier & API Key",
      status,
      activeSummary: `${aiProvider}${aiProvider === "bedrock" ? ` (${bedrockRegion} · ${bedrockApiMode})` : ""} · ${!aiEnabledEnv || !dbAiEnabled ? "Disabled" : "Enabled"}`,
      envVars: [
        "AI_PROVIDER",
        "AI_IMAGE_PROVIDER",
        "AI_ENABLED",
        "BEDROCK_REGION",
        "BEDROCK_API_MODE",
        "AWS_BEARER_TOKEN_BEDROCK",
        "BEDROCK_API_KEY",
      ],
      missingVars: missing,
      details,
      remediation,
    });
  })();

  // Bedrock Model Routing & Image Pipeline check
  (() => {
    const regionalDefaults = defaultBedrockModelsForRegion(bedrockRegion);
    const expectedPrefix = bedrockRegionPrefix(bedrockRegion);
    const qualityModel = trimmed(env, "BEDROCK_MODEL_QUALITY") || regionalDefaults.quality;
    const fastModel = trimmed(env, "BEDROCK_MODEL_FAST") || regionalDefaults.fast;
    const visionModel =
      trimmed(env, "BEDROCK_MODEL_VISION") ||
      (isBedrockVisionModel(qualityModel) ? qualityModel : regionalDefaults.vision);
    const guardModel =
      trimmed(env, "BEDROCK_MODEL_GUARD") ||
      trimmed(env, "BEDROCK_MODEL_FAST") ||
      regionalDefaults.guard;
    const imageModel =
      imageProvider === "workers-ai"
        ? "@cf/black-forest-labs/flux-1-schnell (Workers AI)"
        : imageProvider === "fake"
          ? "fake-image"
          : explicitBedrockImageModel || regionalDefaults.image;
    const activeDbModels = db?.aiModelsCount ?? null;

    const mismatchDetails: string[] = [];
    for (const [slot, modelId] of [
      ["Quality", qualityModel],
      ["Fast", fastModel],
      ["Vision", visionModel],
      ["Guard", guardModel],
    ] as const) {
      const geoMatch = modelId.match(/^(us|eu|apac|ap)\./i);
      if (geoMatch) {
        const usedPrefix = geoMatch[1].toLowerCase() === "ap" ? "apac" : geoMatch[1].toLowerCase();
        if (usedPrefix !== expectedPrefix) {
          mismatchDetails.push(`${slot} ("${modelId}" uses "${usedPrefix}." instead of "${expectedPrefix}.")`);
        }
      } else if (/^(?:amazon\.nova-(?:micro|lite|pro)|mistral\.pixtral-large|anthropic\.claude-)/i.test(modelId)) {
        mismatchDetails.push(`${slot} ("${modelId}" needs "${expectedPrefix}." or "global." cross-region prefix)`);
      }
    }

    const novaCanvasUnsupportedInRegion =
      imageProvider === "bedrock" &&
      aiImagesEnabledEnv &&
      /^amazon\.nova-canvas/i.test(imageModel) &&
      bedrockRegion.toLowerCase() === "eu-north-1";
    const missingWorkersForImages =
      imageProvider === "workers-ai" && aiImagesEnabledEnv && !workersAiReady;

    const missing: string[] = [];
    if (missingWorkersForImages) {
      if (!workerOrigin) missing.push("AI_WORKER_URL / CF_AI_ACCOUNT_ID");
      if (!workerSecretSet) missing.push("WORKER_SHARED_SECRET / CF_AI_API_TOKEN");
    }

    let status: DiagnosticStatus = "ready";
    let remediation: string | null = null;
    if (mismatchDetails.length > 0 && aiProvider === "bedrock") {
      status = "error";
      remediation = `Update BEDROCK_MODEL_* env vars to match ${expectedPrefix}.* (or unset them to use ${bedrockRegion} defaults).`;
    } else if (missingWorkersForImages) {
      status = "error";
      remediation =
        "Image generation is routed to Cloudflare Workers AI (FLUX.1 Schnell), but Worker relay or CF_AI credentials are missing.";
    } else if (!aiImagesEnabledEnv) {
      status = "warning";
      remediation = "Set AI_IMAGES_ENABLED=true if AI image generation should be active.";
    } else if (aiProvider === "bedrock" && !bedrockHasCreds) {
      status = "warning";
    } else if (novaCanvasUnsupportedInRegion) {
      status = "warning";
      remediation =
        "amazon.nova-canvas-v1:0 is not natively hosted in eu-north-1 (and does not take an eu. prefix). Set AI_IMAGE_PROVIDER=workers-ai to use FLUX.1 Schnell, or AI_IMAGES_ENABLED=false.";
    }

    const providerBreakdown = db?.aiModelsByProvider
      ? Object.entries(db.aiModelsByProvider)
          .map(([k, v]) => `${k}: ${v}`)
          .join(", ")
      : "";

    checks.push({
      id: "ai_models_routing",
      category: "ai",
      title: "Bedrock Model Slots & Image Generation",
      status,
      activeSummary: `${qualityModel.split(".").pop() ?? qualityModel} / ${fastModel.split(".").pop() ?? fastModel}`,
      envVars: [
        "AI_IMAGE_PROVIDER",
        "BEDROCK_MODEL_QUALITY",
        "BEDROCK_MODEL_FAST",
        "BEDROCK_MODEL_VISION",
        "BEDROCK_MODEL_GUARD",
        "BEDROCK_MODEL_IMAGE",
        "AI_IMAGES_ENABLED",
        "ASSISTANT_ENABLED",
      ],
      missingVars: missing,
      details: [
        `Region prefix: ${expectedPrefix}.`,
        `Quality: ${qualityModel} · Fast: ${fastModel} · Vision: ${visionModel} · Guard: ${guardModel} · Image: ${imageModel}${!aiImagesEnabledEnv ? " (Images disabled via AI_IMAGES_ENABLED=false)" : ""}${activeDbModels !== null ? ` · DB enabled models: ${activeDbModels}${providerBreakdown ? ` (${providerBreakdown})` : ""}` : ""}.`,
        mismatchDetails.length > 0
          ? `Region/prefix mismatch: ${mismatchDetails.join("; ")}.`
          : "",
        novaCanvasUnsupportedInRegion
          ? "Note: amazon.nova-canvas-v1:0 uses no eu. prefix and is not hosted in eu-north-1."
          : "",
      ]
        .filter(Boolean)
        .join(" "),
      remediation,
    });
  })();

  // Workers AI & Cloudflare Gateway Fallback check
  (() => {
    const partialCf = Boolean((cfAiAccount && !cfAiToken) || (!cfAiAccount && cfAiToken));
    const needsWorkersAi = aiProvider === "workers-ai" || imageProvider === "workers-ai";
    const missing: string[] = [];
    if (partialCf || needsWorkersAi) {
      if (!cfAiAccount && !workerReady) missing.push("CF_AI_ACCOUNT_ID");
      if (!cfAiToken && !workerReady) missing.push("CF_AI_API_TOKEN");
    }

    checks.push({
      id: "ai_workers_gateway",
      category: "ai",
      title: "Workers AI & Cloudflare AI Gateway",
      status: missing.length > 0 ? (needsWorkersAi ? "error" : "warning") : workersAiReady ? "ready" : "off",
      activeSummary:
        imageProvider === "workers-ai" && aiProvider !== "workers-ai"
          ? `Images: FLUX.1 Schnell (${workerReady ? "API worker" : "Direct CF"})`
          : cfAiGateway
            ? `Gateway ${cfAiGateway}`
            : workersAiReady
              ? "Configured"
              : "Not configured",
      envVars: ["AI_IMAGE_PROVIDER", "CF_AI_ACCOUNT_ID", "CF_AI_API_TOKEN", "AI_GATEWAY_ID", "AI_CREDIT_NEURONS", "AI_DAILY_CAP_CREDITS"],
      missingVars: missing,
      details: workersAiReady
        ? `${imageProvider === "workers-ai" ? "Active for AI image generation (@cf/black-forest-labs/flux-1-schnell). " : ""}Cloudflare credentials available (${workerReady ? `via signed API worker ${validHostFromUrl(workerOrigin)}` : "direct CF API"}).${cfAiGateway ? ` Gateway ID: ${cfAiGateway}.` : ""}`
        : "Workers AI credentials are not set.",
      remediation: missing.length > 0 ? `Provide ${missing.join(" and ")}.` : null,
    });
  })();

  // ---------------------------------------------------------------------------
  // 3. DATABASE & AUTH
  // ---------------------------------------------------------------------------
  (() => {
    const url = trimmed(env, "NEXT_PUBLIC_SUPABASE_URL");
    const anonKey = trimmed(env, "NEXT_PUBLIC_SUPABASE_ANON_KEY");
    const serviceKey = trimmed(env, "SUPABASE_SERVICE_ROLE_KEY");
    const missing: string[] = [];
    if (!url) missing.push("NEXT_PUBLIC_SUPABASE_URL");
    if (!anonKey) missing.push("NEXT_PUBLIC_SUPABASE_ANON_KEY");
    if (!serviceKey) missing.push("SUPABASE_SERVICE_ROLE_KEY");

    let status: DiagnosticStatus = "ready";
    let details = "";
    let remediation: string | null = null;

    if (missing.length > 0) {
      status = url || anonKey ? "warning" : "error";
      details = `Missing Supabase environment variables (${missing.join(", ")}). Platform will use local fallback data if unconfigured.`;
      remediation = `Set ${missing.join(", ")} in your deployment environment.`;
    } else if (db && !db.supabaseConnected) {
      status = "error";
      details = `Supabase credentials are set for ${validHostFromUrl(url)}, but the query failed: ${db.supabaseError ?? "connection error"}.`;
      remediation = "Verify SUPABASE_SERVICE_ROLE_KEY, project availability, and network egress.";
    } else {
      details = `Connected to ${validHostFromUrl(url)}${db?.supabaseLatencyMs != null ? ` (${db.supabaseLatencyMs} ms)` : ""}.`;
    }

    checks.push({
      id: "db_supabase_core",
      category: "database",
      title: "Supabase Core & Service Role",
      status,
      activeSummary: url ? validHostFromUrl(url) : "Local fallback",
      envVars: ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "DATABASE_URL"],
      missingVars: missing,
      details,
      remediation,
    });
  })();

  (() => {
    const googleAuth = trimmed(env, "NEXT_PUBLIC_ENABLE_GOOGLE_AUTH") === "true";
    const otpPepper = hasValue(env, "OTP_PEPPER");
    const allowlist = trimmed(env, "ADMIN_IP_ALLOWLIST");
    const missing: string[] = [];
    if (prod && !otpPepper) missing.push("OTP_PEPPER");

    checks.push({
      id: "auth_admin_controls",
      category: "database",
      title: "Auth Options & Admin Controls",
      status: missing.length > 0 ? "warning" : "ready",
      activeSummary: `Google OAuth: ${googleAuth ? "On" : "Off"} · IP allowlist: ${allowlist ? "Restricted" : "Open"}`,
      envVars: ["NEXT_PUBLIC_ENABLE_GOOGLE_AUTH", "OTP_PEPPER", "ADMIN_HOST", "ADMIN_IP_ALLOWLIST"],
      missingVars: missing,
      details: `Google sign-in is ${googleAuth ? "enabled" : "disabled"}. OTP pepper is ${otpPepper ? "set" : "unset"}.${allowlist ? " Admin IP allowlist is active." : ""}`,
      remediation: missing.length > 0 ? "Set OTP_PEPPER to harden email OTP verification." : null,
    });
  })();

  // ---------------------------------------------------------------------------
  // 4. CLOUDFLARE WORKER, R2, KV & ANALYTICS
  // ---------------------------------------------------------------------------
  (() => {
    const missing: string[] = [];
    if (!workerOrigin) missing.push("AI_WORKER_URL / API_ORIGIN");
    if (!workerSecretSet) missing.push("WORKER_SHARED_SECRET");

    const status: DiagnosticStatus = workerReady
      ? "ready"
      : workerOrigin || workerSecretSet
        ? "error"
        : prod
          ? "warning"
          : "off";

    checks.push({
      id: "cf_api_worker",
      category: "cloudflare",
      title: "Cloudflare API Worker, R2 & KV Relay",
      status,
      activeSummary: workerOrigin ? validHostFromUrl(workerOrigin) : "Not configured",
      envVars: ["AI_WORKER_URL", "API_ORIGIN", "NEXT_PUBLIC_API_ORIGIN", "WORKER_SHARED_SECRET", "BACKUP_BUCKET", "EXPORT_BUCKET"],
      missingVars: missing,
      details: workerReady
        ? `Signed HMAC worker requests configured against ${validHostFromUrl(workerOrigin)}.`
        : "Worker relay is required for production R2 site publishing, KV hostname routing, and backup storage.",
      remediation: missing.length > 0 ? `Configure ${missing.join(" and ")}.` : null,
    });
  })();

  (() => {
    const analyticsToken = hasValue(env, "CLOUDFLARE_ANALYTICS_API_TOKEN");
    const zoneId = hasValue(env, "CF_SAAS_ZONE_ID") || hasValue(env, "CLOUDFLARE_ZONE_ID");
    const statsSalt = hasValue(env, "STATS_SALT_SECRET");
    const missing: string[] = [];
    if (!analyticsToken && !workerReady) missing.push("CLOUDFLARE_ANALYTICS_API_TOKEN");
    if (!zoneId && !workerReady) missing.push("CF_SAAS_ZONE_ID");

    checks.push({
      id: "cf_site_analytics",
      category: "cloudflare",
      title: "Site Traffic Analytics (Cloudflare)",
      status: workerReady || (analyticsToken && zoneId) ? "ready" : missing.length > 0 && prod ? "warning" : "off",
      activeSummary: workerReady
        ? "Worker GraphQL proxy"
        : analyticsToken && zoneId
          ? "Direct CF GraphQL"
          : "Unavailable",
      envVars: ["CLOUDFLARE_ANALYTICS_API_TOKEN", "CF_SAAS_ZONE_ID", "SITES_STATS_BINDING", "STATS_DATASET", "STATS_SALT_SECRET"],
      missingVars: missing,
      details: `Analytics token: ${analyticsToken ? "set" : "unset"} · Zone ID: ${zoneId ? "set" : "unset"} · Stats salt: ${statsSalt ? "set" : "unset"}.`,
      remediation:
        missing.length > 0
          ? "Configure worker relay or CLOUDFLARE_ANALYTICS_API_TOKEN + CF_SAAS_ZONE_ID."
          : null,
    });
  })();

  // ---------------------------------------------------------------------------
  // 5. DOMAINS & SSL
  // ---------------------------------------------------------------------------
  const domainsProvider =
    trimmed(env, "DOMAINS_PROVIDER").toLowerCase() === "cloudflare" ? "cloudflare" : "fake";
  const cnameTarget = trimmed(env, "CF_SAAS_CNAME_TARGET");
  const domainsZone = trimmed(env, "CF_SAAS_ZONE_ID");
  const domainsToken = hasValue(env, "CF_API_TOKEN_DOMAINS");
  const rootDomain = trimmed(env, "ROOT_DOMAIN") || "get-on.tech";

  (() => {
    const missing: string[] = [];
    let status: DiagnosticStatus = "ready";
    let details = "";
    let remediation: string | null = null;

    if (domainsProvider === "fake") {
      status = prod ? "warning" : "off";
      details = "DOMAINS_PROVIDER is set to fake (simulated custom hostnames & SSL issuance).";
      remediation = prod ? "Set DOMAINS_PROVIDER=cloudflare with CF_SAAS_CNAME_TARGET in production." : null;
    } else {
      if (!cnameTarget) missing.push("CF_SAAS_CNAME_TARGET");
      if (!workerReady) {
        if (!domainsZone) missing.push("CF_SAAS_ZONE_ID");
        if (!domainsToken) missing.push("CF_API_TOKEN_DOMAINS");
      }
      if (missing.length > 0) {
        status = "error";
        details = `Cloudflare Custom Hostnames enabled, but missing: ${missing.join(", ")}.`;
        remediation = `Set ${missing.join(", ")} (or configure the signed Cloudflare API worker).`;
      } else if (db?.domainHealth?.circuit_open) {
        status = "error";
        details = `Circuit breaker is OPEN (${db.domainHealth.consecutive_failures ?? 0} consecutive failures). Target: ${cnameTarget}.`;
        remediation = "Run the Domains diagnostic test and check Admin → Operations for failing API calls.";
      } else {
        details = `Cloudflare Custom Hostnames active (${workerReady ? "via API worker" : "direct API"}) · CNAME target: ${cnameTarget} · Root domain: ${rootDomain}.`;
      }
    }

    checks.push({
      id: "domains_cloudflare_saas",
      category: "domains",
      title: "Custom Hostnames & SSL (Cloudflare for SaaS)",
      status,
      activeSummary: `${domainsProvider}${cnameTarget ? ` → ${cnameTarget}` : ""}`,
      envVars: [
        "DOMAINS_PROVIDER",
        "CF_SAAS_CNAME_TARGET",
        "CF_SAAS_ZONE_ID",
        "CF_API_TOKEN_DOMAINS",
        "ROOT_DOMAIN",
        "DOH_ENDPOINTS",
        "RDAP_BOOTSTRAP_URL",
      ],
      missingVars: missing,
      details,
      remediation,
    });
  })();

  // ---------------------------------------------------------------------------
  // 6. BILLING & PAYMENTS
  // ---------------------------------------------------------------------------
  const paymentRaw = (trimmed(env, "PAYMENT_PROVIDER") || "fake").toLowerCase();
  const paymentProvider = paymentRaw === "pesapal" ? "pesapal" : paymentRaw === "fake" ? "fake" : paymentRaw;

  (() => {
    const pesapalEnv = trimmed(env, "PESAPAL_ENV").toLowerCase();
    const hasKey = hasValue(env, "PESAPAL_CONSUMER_KEY");
    const hasSecret = hasValue(env, "PESAPAL_CONSUMER_SECRET");
    const hasIpn = hasValue(env, "PESAPAL_IPN_ID");
    const callbackUrl = trimmed(env, "PESAPAL_CALLBACK_URL");
    const missing: string[] = [];

    let status: DiagnosticStatus = "ready";
    let details = "";
    let remediation: string | null = null;

    if (paymentProvider !== "pesapal" && paymentProvider !== "fake") {
      status = "error";
      details = `Unknown PAYMENT_PROVIDER="${paymentProvider}". Supported values: pesapal, fake.`;
      remediation = "Set PAYMENT_PROVIDER=pesapal or fake.";
    } else if (paymentProvider === "fake") {
      status = prod ? "warning" : "off";
      details = "PAYMENT_PROVIDER=fake runs local sandbox checkout instead of processing real cards/mobile money.";
      remediation = prod ? "Set PAYMENT_PROVIDER=pesapal with live credentials for real billing." : null;
    } else {
      if (pesapalEnv !== "sandbox" && pesapalEnv !== "live") missing.push("PESAPAL_ENV");
      if (!hasKey) missing.push("PESAPAL_CONSUMER_KEY");
      if (!hasSecret) missing.push("PESAPAL_CONSUMER_SECRET");
      if (!hasIpn) missing.push("PESAPAL_IPN_ID");

      if (!pesapalEnv || !hasKey || !hasSecret) {
        status = "error";
        details = `Pesapal selected (${pesapalEnv || "invalid env"}), but required credentials are missing.`;
        remediation = `Set ${missing.join(", ")}.`;
      } else if (!hasIpn) {
        status = "warning";
        details = `Pesapal (${pesapalEnv}) keys set, but PESAPAL_IPN_ID is empty (IPN webhooks may fail without registered ID).`;
        remediation = "Register an IPN callback URL and set PESAPAL_IPN_ID.";
      } else {
        details = `Pesapal ${pesapalEnv} credentials & IPN ID configured.${callbackUrl ? ` Custom callback: ${validHostFromUrl(callbackUrl)}.` : ""}`;
      }
    }

    checks.push({
      id: "billing_payments",
      category: "billing",
      title: "Payments Gateway (Pesapal)",
      status,
      activeSummary: paymentProvider === "pesapal" ? `pesapal (${pesapalEnv || "unset"})` : paymentProvider,
      envVars: [
        "PAYMENT_PROVIDER",
        "PESAPAL_ENV",
        "PESAPAL_CONSUMER_KEY",
        "PESAPAL_CONSUMER_SECRET",
        "PESAPAL_IPN_ID",
        "PESAPAL_IPN_URL",
        "PESAPAL_CALLBACK_URL",
      ],
      missingVars: missing,
      details,
      remediation,
    });
  })();

  // ---------------------------------------------------------------------------
  // 7. SECURITY, SECRETS & OPS
  // ---------------------------------------------------------------------------
  (() => {
    const enabledFlag = env.NEXT_PUBLIC_TURNSTILE_ENABLED;
    const turnstileEnabled =
      enabledFlag === "true" || (enabledFlag === undefined && prod);
    const siteKey = trimmed(env, "NEXT_PUBLIC_TURNSTILE_SITE_KEY");
    const secretKey = trimmed(env, "TURNSTILE_SECRET_KEY");
    const usesTestKey =
      TURNSTILE_TEST_VALUES.has(siteKey) || TURNSTILE_TEST_VALUES.has(secretKey);

    const missing: string[] = [];
    let status: DiagnosticStatus = "ready";
    let details = "";
    let remediation: string | null = null;

    if (!turnstileEnabled) {
      status = prod ? "warning" : "off";
      details = "Turnstile verification is disabled (NEXT_PUBLIC_TURNSTILE_ENABLED=false).";
      remediation = prod ? "Enable Turnstile in production to protect contact and lead forms from bots." : null;
    } else if (usesTestKey && prod) {
      status = "warning";
      details = "Turnstile is active using Cloudflare dummy test keys (always passes verification).";
      remediation = "Replace test keys with production Cloudflare Turnstile keys.";
    } else {
      if (!siteKey) missing.push("NEXT_PUBLIC_TURNSTILE_SITE_KEY");
      if (!secretKey && !workerReady) missing.push("TURNSTILE_SECRET_KEY");
      if (missing.length > 0) {
        status = "warning";
        details = `Turnstile enabled, but missing ${missing.join(", ")} — verification falls open.`;
        remediation = `Set ${missing.join(" and ")}.`;
      } else {
        details = `Turnstile active (${secretKey ? "direct siteverify" : "via API worker"}).`;
      }
    }

    checks.push({
      id: "security_turnstile",
      category: "security",
      title: "Cloudflare Turnstile Bot Protection",
      status,
      activeSummary: turnstileEnabled
        ? usesTestKey
          ? "Test key mode"
          : missing.length === 0
            ? "Enforced"
            : "Fallback open"
        : "Disabled",
      envVars: ["NEXT_PUBLIC_TURNSTILE_ENABLED", "NEXT_PUBLIC_TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY"],
      missingVars: missing,
      details,
      remediation,
    });
  })();

  (() => {
    const secretKeys = [
      "FORM_TOKEN_SECRET",
      "DOWNLOAD_TOKEN_SECRET",
      "MARKETING_TOKEN_SECRET",
      "IP_HASH_SALT",
      "REFERRAL_HASH_SALT",
    ];
    const missing: string[] = [];
    const defaultsUsed: string[] = [];

    for (const key of secretKeys) {
      const value = trimmed(env, key);
      if (!value) {
        missing.push(key);
      } else if (KNOWN_DEV_PLACEHOLDERS.has(value)) {
        defaultsUsed.push(key);
      }
    }

    const fieldKeysRaw = trimmed(env, "FIELD_KEYS");
    let hasFieldKey = false;
    try {
      const parsed = JSON.parse(fieldKeysRaw || "{}") as Record<string, unknown>;
      hasFieldKey = Object.values(parsed).some((v) => typeof v === "string" && v.trim().length > 0);
    } catch {
      hasFieldKey = false;
    }
    if (!hasFieldKey && prod) {
      missing.push("FIELD_KEYS");
    }

    const problems = [...missing, ...defaultsUsed.map((k) => `${k} (dev default)`)];
    const status: DiagnosticStatus =
      problems.length > 0 ? (prod ? "error" : "warning") : "ready";

    checks.push({
      id: "security_signing_secrets",
      category: "security",
      title: "HMAC Signing Secrets & Encryption Keys",
      status,
      activeSummary: problems.length === 0 ? "All secrets hardened" : `${problems.length} secret(s) need attention`,
      envVars: [...secretKeys, "SECURITY_TOKEN_SECRET", "TRANSFER_TOKEN_PEPPER", "FIELD_KEYS"],
      missingVars: problems,
      details:
        problems.length === 0
          ? "Form tokens, download links, unsubscribe tokens, IP/referral salts, and field keys are set."
          : `Unset or default-placeholder secrets: ${problems.join(", ")}.`,
      remediation:
        problems.length > 0
          ? "Generate unique 32+ byte random secrets for each flagged variable before serving live traffic."
          : null,
    });
  })();

  (() => {
    const cronSecret = trimmed(env, "CRON_SECRET") || trimmed(env, "JOBS_SECRET");
    const heartbeat = trimmed(env, "HEARTBEAT_URL");
    const missing: string[] = [];
    if (!cronSecret) missing.push("CRON_SECRET / JOBS_SECRET");

    const originLooksLocal = /^https?:\/\/(localhost|127\.0\.0\.1)/i.test(appOrigin);
    let status: DiagnosticStatus = "ready";
    if (!cronSecret) status = prod ? "error" : "warning";
    else if (originLooksLocal && prod) status = "warning";

    checks.push({
      id: "ops_cron_origins",
      category: "security",
      title: "Cron Auth, Canonical Origin & Heartbeat",
      status,
      activeSummary: `${validHostFromUrl(appOrigin)} · Cron: ${cronSecret ? "Protected" : "Missing"}`,
      envVars: ["CRON_SECRET", "JOBS_SECRET", "APP_ORIGIN", "NEXT_PUBLIC_SITE_URL", "HEARTBEAT_URL"],
      missingVars: missing,
      details: `Canonical origin: ${appOrigin} · Background jobs secret: ${cronSecret ? "set" : "missing"} · Heartbeat monitor: ${heartbeat ? "configured" : "not set"}.`,
      remediation:
        missing.length > 0
          ? "Set CRON_SECRET or JOBS_SECRET so scheduled email, domain, and AI cleanup jobs can authenticate."
          : null,
    });
  })();

  // Build summary counts
  const byCategory: DiagnosticSummaryCounts["byCategory"] = {
    email: emptyCategorySummary(),
    ai: emptyCategorySummary(),
    database: emptyCategorySummary(),
    cloudflare: emptyCategorySummary(),
    domains: emptyCategorySummary(),
    billing: emptyCategorySummary(),
    security: emptyCategorySummary(),
  };

  let ready = 0;
  let warning = 0;
  let error = 0;
  let off = 0;

  for (const check of checks) {
    byCategory[check.category].total += 1;
    if (check.status === "ready") {
      ready += 1;
      byCategory[check.category].ready += 1;
    } else if (check.status === "warning") {
      warning += 1;
      byCategory[check.category].warning += 1;
    } else if (check.status === "error") {
      error += 1;
      byCategory[check.category].error += 1;
    } else {
      off += 1;
      byCategory[check.category].off += 1;
    }
  }

  return {
    generatedAt: (options?.now ?? new Date()).toISOString(),
    checks,
    summary: {
      total: checks.length,
      ready,
      warning,
      error,
      off,
      byCategory,
    },
    runtime: {
      nodeEnv: env.NODE_ENV ?? "development",
      isProduction: prod,
      appOrigin,
      workerOrigin: workerOrigin ? validHostFromUrl(workerOrigin) : "not set",
      emailEffectiveTransactional: transactionalTransport,
      emailEffectiveMarketing: marketingTransport,
      aiProvider,
      domainsProvider,
      paymentProvider,
    },
  };
}
