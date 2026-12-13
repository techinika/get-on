import { DEFAULT_BEDROCK_MODELS } from "@get-on/ai";

export type AiProviderName = "fake" | "bedrock" | "workers-ai";

export type BedrockEnvConfig = {
  region: string;
  bearerToken: string;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken: string;
  models: {
    quality: string;
    fast: string;
    vision: string;
    guard: string;
    image: string;
  };
};

export type AiConfig = {
  provider: AiProviderName;
  enabled: boolean;
  imagesEnabled: boolean;
  accountId: string;
  apiToken: string;
  gatewayId: string;
  workerUrl?: string;
  workerSecret?: string;
  bedrock: BedrockEnvConfig;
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

  const bedrockRegion = (
    process.env.BEDROCK_REGION ||
    process.env.AWS_BEDROCK_REGION ||
    process.env.AWS_REGION ||
    "us-east-1"
  ).trim();
  const bedrockBearerToken = (
    process.env.AWS_BEARER_TOKEN_BEDROCK ||
    process.env.BEDROCK_API_KEY ||
    ""
  ).trim();
  const bedrockAccessKeyId = (
    process.env.BEDROCK_ACCESS_KEY_ID ||
    process.env.AWS_ACCESS_KEY_ID ||
    ""
  ).trim();
  const bedrockSecretAccessKey = (
    process.env.BEDROCK_SECRET_ACCESS_KEY ||
    process.env.AWS_SECRET_ACCESS_KEY ||
    ""
  ).trim();
  const bedrockSessionToken = (
    process.env.BEDROCK_SESSION_TOKEN ||
    process.env.AWS_SESSION_TOKEN ||
    ""
  ).trim();

  const bedrock: BedrockEnvConfig = {
    region: bedrockRegion || "us-east-1",
    bearerToken: bedrockBearerToken,
    accessKeyId: bedrockAccessKeyId,
    secretAccessKey: bedrockSecretAccessKey,
    sessionToken: bedrockSessionToken,
    models: {
      quality:
        process.env.BEDROCK_MODEL_QUALITY?.trim() || DEFAULT_BEDROCK_MODELS.quality,
      fast:
        process.env.BEDROCK_MODEL_FAST?.trim() || DEFAULT_BEDROCK_MODELS.fast,
      vision:
        process.env.BEDROCK_MODEL_VISION?.trim() ||
        process.env.BEDROCK_MODEL_QUALITY?.trim() ||
        DEFAULT_BEDROCK_MODELS.vision,
      guard:
        process.env.BEDROCK_MODEL_GUARD?.trim() ||
        process.env.BEDROCK_MODEL_FAST?.trim() ||
        DEFAULT_BEDROCK_MODELS.guard,
      image:
        process.env.BEDROCK_MODEL_IMAGE?.trim() || DEFAULT_BEDROCK_MODELS.image,
    },
  };

  const explicitProvider = (process.env.AI_PROVIDER ?? "").trim().toLowerCase();
  const provider: AiProviderName =
    explicitProvider === "fake"
      ? "fake"
      : explicitProvider === "workers-ai" || explicitProvider === "workers"
        ? "workers-ai"
        : "bedrock";

  return {
    provider,
    enabled: process.env.AI_ENABLED !== "false",
    imagesEnabled: process.env.AI_IMAGES_ENABLED !== "false",
    accountId,
    apiToken,
    gatewayId: process.env.AI_GATEWAY_ID ?? "",
    workerUrl,
    workerSecret,
    bedrock,
    creditNeurons: integer(process.env.AI_CREDIT_NEURONS, 100),
    dailyCapCredits: integer(process.env.AI_DAILY_CAP_CREDITS, 50000),
    usdPerNeuron: number(process.env.AI_USD_PER_NEURON, 0.000011),
  };
}

export function hasAiProviderCredentials(config: AiConfig = aiConfig()): boolean {
  if (config.provider === "fake") return true;
  if (config.provider === "bedrock") {
    return Boolean(
      config.bedrock.bearerToken.trim() ||
        (config.bedrock.accessKeyId.trim() && config.bedrock.secretAccessKey.trim()),
    );
  }
  return Boolean(
    (config.workerUrl?.trim() && config.workerSecret?.trim()) ||
      (config.accountId.trim() && config.apiToken.trim()),
  );
}
