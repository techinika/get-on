export type AiProviderName = "fake" | "workers-ai";

export type AiConfig = {
  provider: AiProviderName;
  enabled: boolean;
  imagesEnabled: boolean;
  accountId: string;
  apiToken: string;
  gatewayId: string;
  workerUrl?: string;
  workerSecret?: string;
  creditNeurons: number;
  dailyCapCredits: number;
  usdPerNeuron: number;
};

function integer(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : fallback;
}

function number(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

export function aiConfig(): AiConfig {
  const explicitWorkerUrl = (
    process.env.AI_WORKER_URL ||
    process.env.API_ORIGIN ||
    ""
  )
    .trim()
    .replace(/\/+$/, "");
  const workerSecret = (process.env.WORKER_SHARED_SECRET ?? "").trim();
  const appOrigin = (
    process.env.APP_ORIGIN ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    ""
  ).trim();
  const inferredWorkerUrl =
    !explicitWorkerUrl &&
    workerSecret &&
    /(?:^|\/\/)(?:www\.)?get-on\.tech(?:\/|$)/i.test(appOrigin)
      ? "https://api.get-on.tech"
      : "";
  const workerUrl = explicitWorkerUrl || inferredWorkerUrl;
  const accountId = process.env.CF_AI_ACCOUNT_ID ?? "";
  const apiToken = process.env.CF_AI_API_TOKEN ?? "";
  const explicitProvider = (process.env.AI_PROVIDER ?? "").trim().toLowerCase();
  const hasWorkersCreds = Boolean((workerUrl && workerSecret) || (accountId && apiToken));
  const isProd = process.env.NODE_ENV === "production";
  const provider: AiProviderName =
    explicitProvider === "fake"
      ? "fake"
      : explicitProvider === "workers-ai" || hasWorkersCreds || isProd
        ? "workers-ai"
        : "fake";

  return {
    provider,
    enabled: process.env.AI_ENABLED !== "false",
    imagesEnabled: process.env.AI_IMAGES_ENABLED !== "false",
    accountId,
    apiToken,
    gatewayId: process.env.AI_GATEWAY_ID ?? "",
    workerUrl,
    workerSecret,
    creditNeurons: integer(process.env.AI_CREDIT_NEURONS, 100),
    dailyCapCredits: integer(process.env.AI_DAILY_CAP_CREDITS, 50000),
    usdPerNeuron: number(process.env.AI_USD_PER_NEURON, 0.000011),
  };
}

export function hasAiProviderCredentials(config: AiConfig = aiConfig()): boolean {
  if (config.provider === "fake") return true;
  return Boolean(
    (config.workerUrl?.trim() && config.workerSecret?.trim()) ||
      (config.accountId.trim() && config.apiToken.trim()),
  );
}
