import { createHmac, createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BEDROCK_MODEL_SEEDS,
  DEFAULT_BEDROCK_MODELS,
  bedrockModelSeeds,
  isAiError,
  modelFor,
} from "@get-on/ai";
import { BedrockAiProvider, signBedrockRequest } from "@/lib/ai/bedrock";
import { aiConfig, hasAiProviderCredentials } from "@/lib/ai/config";
import { createAiProvider } from "@/lib/ai/provider-factory";
import { textTask } from "@/lib/ai/tasks";
import { buildAgentPrompt } from "@/lib/agent/prompt";

function jsonResponse(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...(headers ?? {}) },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Amazon Bedrock AI integration", () => {
  it("defaults AI provider to Amazon Bedrock with frontier coding & website models", () => {
    vi.stubEnv("AI_PROVIDER", "");
    vi.stubEnv("AWS_BEARER_TOKEN_BEDROCK", "test-bedrock-bearer");
    vi.stubEnv("BEDROCK_REGION", "us-west-2");

    const cfg = aiConfig();
    expect(cfg.provider).toBe("bedrock");
    expect(cfg.bedrock.region).toBe("us-west-2");
    expect(cfg.bedrock.models.quality).toBe(DEFAULT_BEDROCK_MODELS.quality);
    expect(hasAiProviderCredentials(cfg)).toBe(true);
    expect(createAiProvider(cfg).id).toBe("bedrock");

    const qualityModel = modelFor("writer", { needsJson: true, preferQuality: true }, BEDROCK_MODEL_SEEDS);
    expect(qualityModel?.id).toBe("bedrock-writer-pro");
    expect(qualityModel?.modelId).toBe(DEFAULT_BEDROCK_MODELS.quality);
    expect(qualityModel?.supportsJson).toBe(true);

    const customSeeds = bedrockModelSeeds({
      quality: "us.anthropic.claude-opus-4-5-20251101-v1:0",
    });
    expect(modelFor("writer", { preferQuality: true }, customSeeds)?.modelId).toBe(
      "us.anthropic.claude-opus-4-5-20251101-v1:0",
    );
  });

  it("supports Bearer token Converse API for generateText, chatWithTools, and generateStructured", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      if (url.includes("/converse") && body.toolConfig) {
        const toolConfig = body.toolConfig as { toolChoice?: { tool?: { name?: string } } };
        if (toolConfig.toolChoice?.tool?.name === "page_generation") {
          return jsonResponse({
            output: {
              message: {
                role: "assistant",
                content: [
                  {
                    toolUse: {
                      toolUseId: "tu-1",
                      name: "page_generation",
                      input: { blocks: [{ type: "hero", heading: "Built on Bedrock" }] },
                    },
                  },
                ],
              },
            },
            usage: { inputTokens: 120, outputTokens: 45, totalTokens: 165 },
            stopReason: "tool_use",
          });
        }
        return jsonResponse({
          output: {
            message: {
              role: "assistant",
              content: [
                { text: "Updating your website." },
                {
                  toolUse: {
                    toolUseId: "tu-chat",
                    name: "edit_page",
                    input: { pageId: "p-1" },
                  },
                },
              ],
            },
          },
          usage: { inputTokens: 80, outputTokens: 25, totalTokens: 105 },
          stopReason: "tool_use",
        });
      }
      return jsonResponse({
        output: {
          message: {
            role: "assistant",
            content: [{ text: "Freshly brewed copy from Claude on Bedrock." }],
          },
        },
        usage: { inputTokens: 40, outputTokens: 12, totalTokens: 52 },
        stopReason: "end_turn",
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const provider = new BedrockAiProvider({
      region: "us-east-1",
      bearerToken: "bedrock-key-123",
    });

    const textResult = await provider.generateText({
      modelId: DEFAULT_BEDROCK_MODELS.quality,
      messages: [
        { role: "system", content: "Be concise." },
        { role: "user", content: "Write a headline." },
      ],
    });
    expect(textResult.value).toBe("Freshly brewed copy from Claude on Bedrock.");
    expect(textResult.usage).toEqual({ inputTokens: 40, outputTokens: 12, totalTokens: 52 });

    const [firstUrl, firstInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(firstUrl).toBe(
      `https://bedrock-runtime.us-east-1.amazonaws.com/model/${encodeURIComponent(DEFAULT_BEDROCK_MODELS.quality)}/converse`,
    );
    expect((firstInit.headers as Record<string, string>).Authorization).toBe(
      "Bearer bedrock-key-123",
    );

    const structured = await provider.generateStructured({
      modelId: DEFAULT_BEDROCK_MODELS.quality,
      messages: [{ role: "user", content: "Make a page." }],
      schemaName: "page_generation",
      jsonSchema: { type: "object", properties: { blocks: { type: "array" } } },
    });
    expect(structured.value).toEqual({
      blocks: [{ type: "hero", heading: "Built on Bedrock" }],
    });

    const toolsResult = await provider.chatWithTools({
      modelId: DEFAULT_BEDROCK_MODELS.quality,
      messages: [{ role: "user", content: "Edit page p-1" }],
      tools: [
        {
          name: "edit_page",
          description: "Edit a page",
          inputSchema: { type: "object", properties: { pageId: { type: "string" } } },
        },
      ],
    });
    expect(toolsResult.text).toBe("Updating your website.");
    expect(toolsResult.toolCalls).toEqual([
      { id: "tu-chat", name: "edit_page", arguments: { pageId: "p-1" } },
    ]);
  });

  it("computes valid AWS SigV4 signatures with single-encoded model path URIs and invokes Nova Canvas for images", async () => {
    const fixedNow = new Date("2026-12-13T10:15:30.000Z");
    const url = new URL(
      "https://bedrock-runtime.us-east-1.amazonaws.com/model/us.anthropic.claude-sonnet-4-5-20250929-v1%3A0/converse",
    );
    const body = '{"messages":[{"role":"user","content":[{"text":"Hi"}]}]}';
    const headers = signBedrockRequest({
      method: "POST",
      url,
      body,
      region: "us-east-1",
      accessKeyId: "AKIAEXAMPLE",
      secretAccessKey: "SECRETKEYEXAMPLE",
      now: fixedNow,
    });

    const payloadHash = createHash("sha256").update(body, "utf8").digest("hex");
    expect(headers["x-amz-date"]).toBe("20261213T101530Z");
    expect(headers["x-amz-content-sha256"]).toBe(payloadHash);
    expect(headers.Authorization).toContain(
      "AWS4-HMAC-SHA256 Credential=AKIAEXAMPLE/20261213/us-east-1/bedrock/aws4_request",
    );

    const canonicalRequest = [
      "POST",
      "/model/us.anthropic.claude-sonnet-4-5-20250929-v1%3A0/converse",
      "",
      `content-type:application/json\nhost:bedrock-runtime.us-east-1.amazonaws.com\nx-amz-content-sha256:${payloadHash}\nx-amz-date:20261213T101530Z\n`,
      "content-type;host;x-amz-content-sha256;x-amz-date",
      payloadHash,
    ].join("\n");
    const stringToSign = [
      "AWS4-HMAC-SHA256",
      "20261213T101530Z",
      "20261213/us-east-1/bedrock/aws4_request",
      createHash("sha256").update(canonicalRequest, "utf8").digest("hex"),
    ].join("\n");
    const kDate = createHmac("sha256", "AWS4SECRETKEYEXAMPLE").update("20261213").digest();
    const kRegion = createHmac("sha256", kDate).update("us-east-1").digest();
    const kService = createHmac("sha256", kRegion).update("bedrock").digest();
    const kSigning = createHmac("sha256", kService).update("aws4_request").digest();
    const expectedSig = createHmac("sha256", kSigning).update(stringToSign).digest("hex");
    expect(headers.Authorization).toContain(`Signature=${expectedSig}`);

    const imageFetch = vi.fn(async () =>
      jsonResponse({ images: ["iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="] }),
    );
    vi.stubGlobal("fetch", imageFetch);

    const provider = new BedrockAiProvider({
      region: "us-east-1",
      accessKeyId: "AKIAEXAMPLE",
      secretAccessKey: "SECRETKEYEXAMPLE",
    });
    const image = await provider.generateImage({
      modelId: "amazon.nova-canvas-v1:0",
      prompt: "Minimalist ceramic studio",
      width: 1024,
      height: 1024,
    });
    expect(image.mime).toBe("image/png");
    expect(image.usage.images).toBe(1);
    const [imgUrl, imgInit] = imageFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(imgUrl).toBe(
      "https://bedrock-runtime.us-east-1.amazonaws.com/model/amazon.nova-canvas-v1%3A0/invoke",
    );
    expect((imgInit.headers as Record<string, string>).Authorization).toContain("AWS4-HMAC-SHA256");
  });

  it("maps Bedrock throttling and timeouts to AI_RATE_LIMIT and AI_TIMEOUT", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ message: "Rate exceeded" }, 429)),
    );
    await expect(
      new BedrockAiProvider({ region: "us-east-1", bearerToken: "k" }).generateText({
        modelId: DEFAULT_BEDROCK_MODELS.fast,
        messages: [{ role: "user", content: "Hi" }],
      }),
    ).rejects.toSatisfy((error) => isAiError(error) && error.code === "AI_RATE_LIMIT");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new DOMException("Timed out", "AbortError");
      }),
    );
    await expect(
      new BedrockAiProvider({ region: "us-east-1", bearerToken: "k" }).generateText({
        modelId: DEFAULT_BEDROCK_MODELS.fast,
        messages: [{ role: "user", content: "Hi" }],
      }),
    ).rejects.toSatisfy((error) => isAiError(error) && error.code === "AI_TIMEOUT");
  });
});

describe("Expanded assistant input limits (> 2000 chars)", () => {
  it("supports up to 8000 characters in agent.chat and buildAgentPrompt", () => {
    const task = textTask("agent.chat");
    expect(task?.maxChars).toBe(8000);
    expect(task?.maxOutputTokens).toBeGreaterThanOrEqual(2000);

    const longMessage = "Website design requirement: ".repeat(150); // ~4200 chars (> 2000)
    expect(longMessage.length).toBeGreaterThan(3500);
    const prompt = buildAgentPrompt(
      [
        {
          id: "m-1",
          role: "user",
          content: longMessage,
          credits: 0,
          requestId: null,
          createdAt: new Date().toISOString(),
        },
      ],
      {
        route: "/dashboard",
        pageTitle: "Home",
        projectName: "Studio",
        teamName: "Team",
      },
    );
    expect(prompt).toContain(longMessage.trim());
  });
});
