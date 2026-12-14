import { FakeAiProvider, type AiProvider } from "@get-on/ai";
import { BedrockAiProvider } from "./bedrock";
import { aiConfig, type AiConfig, type AiProviderName } from "./config";
import { WorkersAiProvider } from "./provider";

export function createAiProviderForName(
  providerName: AiProviderName,
  config: AiConfig = aiConfig(),
): AiProvider {
  if (providerName === "fake") {
    return new FakeAiProvider();
  }
  if (providerName === "bedrock") {
    return new BedrockAiProvider({
      region: config.bedrock.region,
      bearerToken: config.bedrock.bearerToken,
      apiMode: config.bedrock.apiMode,
    });
  }
  return new WorkersAiProvider({
    accountId: config.accountId,
    apiToken: config.apiToken,
    gatewayId: config.gatewayId,
    workerUrl: config.workerUrl,
    workerSecret: config.workerSecret,
  });
}

export function createAiProvider(config: AiConfig = aiConfig()): AiProvider {
  return createAiProviderForName(config.provider, config);
}

export function createImageAiProvider(
  config: AiConfig = aiConfig(),
): AiProvider {
  return createAiProviderForName(config.imageProvider, config);
}
