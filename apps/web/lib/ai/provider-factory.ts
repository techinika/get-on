import { FakeAiProvider, type AiProvider } from "@get-on/ai";
import { BedrockAiProvider } from "./bedrock";
import { aiConfig, type AiConfig } from "./config";
import { WorkersAiProvider } from "./provider";

export function createAiProvider(config: AiConfig = aiConfig()): AiProvider {
  if (config.provider === "fake") {
    return new FakeAiProvider();
  }
  if (config.provider === "bedrock") {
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
