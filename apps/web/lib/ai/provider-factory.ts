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
      accessKeyId: config.bedrock.accessKeyId,
      secretAccessKey: config.bedrock.secretAccessKey,
      sessionToken: config.bedrock.sessionToken,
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
