import { defaultBedrockModelsForRegion } from "@get-on/ai";
import type { BedrockApiMode } from "./bedrock";

export type AiProviderName = "fake" | "bedrock" | "workers-ai";

export type BedrockEnvConfig = {
  region: string;
  bearerToken: string;
  apiMode: BedrockApiMode;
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
  ).trim() || "us-east-1";
  const regionalDefaults = defaultBedrockModelsForRegion(bedrockRegion);
  const bedrockBearerToken = (
    process.env.AWS_BEARER_TOKEN_BEDROCK ||
    process.env.BEDROCK_API_KEY ||
    ""
  ).trim();
  const rawApiMode = (process.env.BEDROCK_API_MODE ?? "").trim().toLowerCase();
  const apiMode: BedrockApiMode =
    rawApiMode === "converse" ? "converse" : "converse-stream";

  const bedrock: BedrockEnvConfig = {
    region: bedrockRegion,
    bearerToken: bedrockBearerToken,
    apiMode,
    models: {
      quality:
        process.env.BEDROCK_MODEL_QUALITY?.trim() || regionalDefaults.quality,
      fast:
        process.env.BEDROCK_MODEL_FAST?.trim() || regionalDefaults.fast,
      vision:
        process.env.BEDROCK_MODEL_VISION?.trim() ||
        process.env.BEDROCK_MODEL_QUALITY?.trim() ||
        regionalDefaults.vision,
      guard:
        process.env.BEDROCK_MODEL_GUARD?.trim() ||
        process.env.BEDROCK_MODEL_FAST?.trim() ||
        regionalDefaults.guard,
      image:
        process.env.BEDROCK_MODEL_IMAGE?.trim() || regionalDefaults.image,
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
    return Boolean(config.bedrock.bearerToken.trim());
  }
  return Boolean(
    (config.workerUrl?.trim() && config.workerSecret?.trim()) ||
      (config.accountId.trim() && config.apiToken.trim()),
  );
}
