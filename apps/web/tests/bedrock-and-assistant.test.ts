import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BEDROCK_MODEL_SEEDS,
  DEFAULT_BEDROCK_MODELS,
  adaptBedrockModelIdForRegion,
  bedrockCatalogSeeds,
  bedrockModelSeeds,
  bedrockRegionPrefix,
  defaultBedrockModelsForRegion,
  isAiError,
  isBedrockVisionModel,
  modelFor,
} from "@get-on/ai";
import { BedrockAiProvider } from "@/lib/ai/bedrock";
import { aiConfig, hasAiProviderCredentials } from "@/lib/ai/config";
import { createAiProvider } from "@/lib/ai/provider-factory";
import { loadAiModels } from "@/lib/ai/settings";
import { textTask } from "@/lib/ai/tasks";
import { buildAgentPrompt } from "@/lib/agent/prompt";

function jsonResponse(
  body: unknown,
  status = 200,
  headers?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...(headers ?? {}) },
  });
}

function encodeAwsEventStreamFrame(
  headers: Record<string, string>,
  payload: unknown,
): Buffer {
  const headerChunks: Buffer[] = [];
  for (const [name, value] of Object.entries(headers)) {
    const nameBuf = Buffer.from(name, "utf8");
    const valBuf = Buffer.from(value, "utf8");
    const entry = Buffer.alloc(1 + nameBuf.length + 1 + 2 + valBuf.length);
    let pos = 0;
    entry.writeUInt8(nameBuf.length, pos);
    pos += 1;
    nameBuf.copy(entry, pos);
    pos += nameBuf.length;
    entry.writeUInt8(7, pos); // UTF-8 string type
    pos += 1;
    entry.writeUInt16BE(valBuf.length, pos);
    pos += 2;
    valBuf.copy(entry, pos);
    headerChunks.push(entry);
  }

  const headersBuf = Buffer.concat(headerChunks);
  const payloadBuf = Buffer.from(JSON.stringify(payload), "utf8");
  const totalLength = 12 + headersBuf.length + payloadBuf.length + 4;
  const frame = Buffer.alloc(totalLength);

  frame.writeUInt32BE(totalLength, 0);
  frame.writeUInt32BE(headersBuf.length, 4);
  frame.writeUInt32BE(0, 8); // prelude CRC (ignored in decoder)
  headersBuf.copy(frame, 12);
  payloadBuf.copy(frame, 12 + headersBuf.length);
  frame.writeUInt32BE(0, totalLength - 4); // message CRC

  return frame;
}

function eventStreamResponse(
  frames: Array<{ headers: Record<string, string>; payload: unknown }>,
  chunkSize = 19,
): Response {
  const full = Buffer.concat(
    frames.map((f) => encodeAwsEventStreamFrame(f.headers, f.payload)),
  );
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < full.length; i += chunkSize) {
        controller.enqueue(full.subarray(i, Math.min(i + chunkSize, full.length)));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { "content-type": "application/vnd.amazon.eventstream" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Amazon Bedrock AI integration", () => {
  it("defaults AI provider to Amazon Bedrock ConverseStream with API key auth", () => {
    vi.stubEnv("AI_PROVIDER", "");
    vi.stubEnv("AWS_BEARER_TOKEN_BEDROCK", "test-bedrock-bearer");
    vi.stubEnv("BEDROCK_REGION", "us-west-2");

    const cfg = aiConfig();
    expect(cfg.provider).toBe("bedrock");
    expect(cfg.bedrock.region).toBe("us-west-2");
    expect(cfg.bedrock.apiMode).toBe("converse-stream");
    expect(cfg.bedrock.bearerToken).toBe("test-bedrock-bearer");
    expect(cfg.bedrock.models.quality).toBe(DEFAULT_BEDROCK_MODELS.quality);
    expect(hasAiProviderCredentials(cfg)).toBe(true);
    expect(createAiProvider(cfg).id).toBe("bedrock");

    const qualityModel = modelFor(
      "writer",
      { needsJson: true, preferQuality: true },
      BEDROCK_MODEL_SEEDS,
    );
    expect(qualityModel?.id).toBe("bedrock-writer-pro");
    expect(qualityModel?.modelId).toBe(DEFAULT_BEDROCK_MODELS.quality);
    expect(qualityModel?.supportsJson).toBe(true);

    const customSeeds = bedrockModelSeeds({
      quality: "us.anthropic.claude-opus-4-5-20251101-v1:0",
    });
    expect(
      modelFor("writer", { preferQuality: true }, customSeeds)?.modelId,
    ).toBe("us.anthropic.claude-opus-4-5-20251101-v1:0");
  });

  it("auto-selects EU cross-region inference IDs in eu-north-1 while leaving image and global IDs unprefixed", async () => {
    expect(bedrockRegionPrefix("eu-north-1")).toBe("eu");
    expect(bedrockRegionPrefix("ap-southeast-1")).toBe("apac");
    expect(bedrockRegionPrefix("us-east-1")).toBe("us");

    expect(defaultBedrockModelsForRegion("eu-north-1")).toEqual({
      quality: "global.moonshotai.kimi-k3.1",
      fast: "openai.gpt-oss-20b-1:0",
      vision: "eu.amazon.nova-pro-v1:0",
      guard: "openai.gpt-oss-20b-1:0",
      image: "amazon.nova-canvas-v1:0",
    });

    expect(
      adaptBedrockModelIdForRegion("us.amazon.nova-pro-v1:0", "eu-north-1"),
    ).toBe("eu.amazon.nova-pro-v1:0");
    expect(
      adaptBedrockModelIdForRegion("amazon.nova-lite-v1:0", "eu-north-1"),
    ).toBe("eu.amazon.nova-lite-v1:0");
    expect(
      adaptBedrockModelIdForRegion("mistral.pixtral-large-2502-v1:0", "eu-north-1"),
    ).toBe("eu.mistral.pixtral-large-2502-v1:0");
    expect(
      adaptBedrockModelIdForRegion("moonshotai.kimi-k3.1", "eu-north-1"),
    ).toBe("global.moonshotai.kimi-k3.1");
    expect(
      adaptBedrockModelIdForRegion("moonshotai.kimi-k2.5", "eu-north-1"),
    ).toBe("moonshotai.kimi-k2.5");
    expect(adaptBedrockModelIdForRegion("zai.glm-5", "eu-north-1")).toBe("zai.glm-5");
    expect(adaptBedrockModelIdForRegion("amazon.nova-canvas-v1:0", "eu-north-1")).toBe(
      "amazon.nova-canvas-v1:0",
    );

    vi.stubEnv("AI_PROVIDER", "bedrock");
    vi.stubEnv("AI_IMAGE_PROVIDER", "");
    vi.stubEnv("AWS_BEARER_TOKEN_BEDROCK", "test-bedrock-bearer");
    vi.stubEnv("BEDROCK_REGION", "eu-north-1");
    vi.stubEnv("BEDROCK_MODEL_QUALITY", "");
    vi.stubEnv("BEDROCK_MODEL_FAST", "");
    vi.stubEnv("BEDROCK_MODEL_VISION", "");
    vi.stubEnv("BEDROCK_MODEL_GUARD", "");
    vi.stubEnv("BEDROCK_MODEL_IMAGE", "");

    const cfg = aiConfig();
    expect(cfg.bedrock.region).toBe("eu-north-1");
    expect(cfg.imageProvider).toBe("workers-ai");
    expect(cfg.bedrock.models.quality).toBe("global.moonshotai.kimi-k3.1");
    expect(cfg.bedrock.models.fast).toBe("openai.gpt-oss-20b-1:0");
    expect(cfg.bedrock.models.vision).toBe("global.moonshotai.kimi-k3.1");
    expect(cfg.bedrock.models.image).toBe("amazon.nova-canvas-v1:0");

    // Verify loadAiModels normalizes existing US-prefixed DB rows for eu-north-1
    // and routes image generation to FLUX.1 Schnell when imageProvider is workers-ai
    const fakeAdmin = {
      from: () => ({
        select: () => ({
          eq: () => ({
            order: async () => ({
              data: [
                {
                  id: "bedrock-nova-pro",
                  provider: "bedrock",
                  model_id: "us.amazon.nova-pro-v1:0",
                  purposes: ["writer", "brief", "vision"],
                  neurons_per_m_input: 800,
                  neurons_per_m_output: 3200,
                  neurons_per_image: null,
                  context_tokens: 300000,
                  max_output_tokens: 10000,
                  supports_json: true,
                  supports_vision: true,
                  enabled: true,
                  fallback_id: "bedrock-gpt-oss-20b",
                  notes: null,
                  verified_at: null,
                },
                {
                  id: "bedrock-image-canvas",
                  provider: "bedrock",
                  model_id: "amazon.nova-canvas-v1:0",
                  purposes: ["image"],
                  neurons_per_m_input: null,
                  neurons_per_m_output: null,
                  neurons_per_image: 173,
                  context_tokens: 4096,
                  max_output_tokens: 0,
                  supports_json: false,
                  supports_vision: false,
                  enabled: true,
                  fallback_id: null,
                  notes: null,
                  verified_at: null,
                },
              ],
            }),
          }),
        }),
      }),
    } as unknown as Parameters<typeof loadAiModels>[0];

    const loaded = await loadAiModels(fakeAdmin, cfg);
    expect(loaded.find((m) => m.id === "bedrock-nova-pro")?.modelId).toBe(
      "eu.amazon.nova-pro-v1:0",
    );
    expect(modelFor("image", {}, loaded)?.modelId).toBe(
      "@cf/black-forest-labs/flux-1-schnell",
    );
    // Missing guard/fast slots should also be filled from approved regional Bedrock seeds
    expect(modelFor("guard", {}, loaded)?.modelId).toBe("openai.gpt-oss-20b-1:0");
    expect(modelFor("writer", { preferCheap: true }, loaded)?.modelId).toBe(
      "openai.gpt-oss-20b-1:0",
    );

    vi.stubEnv("AI_IMAGE_PROVIDER", "bedrock");
    const bedrockImageCfg = aiConfig();
    expect(bedrockImageCfg.imageProvider).toBe("bedrock");
    const loadedBedrockImages = await loadAiModels(fakeAdmin, bedrockImageCfg);
    expect(modelFor("image", {}, loadedBedrockImages)?.modelId).toBe(
      "amazon.nova-canvas-v1:0",
    );
  });

  it("decodes chunked ConverseStream binary eventstream responses for text, structured tool output, and tool chat", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;

      if (url.includes("/converse-stream") && body.toolConfig) {
        const toolConfig = body.toolConfig as {
          toolChoice?: { tool?: { name?: string } };
        };
        if (toolConfig.toolChoice?.tool?.name === "page_generation") {
          return eventStreamResponse([
            {
              headers: { ":message-type": "event", ":event-type": "contentBlockStart" },
              payload: {
                contentBlockIndex: 0,
                start: {
                  toolUse: { toolUseId: "tu-1", name: "page_generation" },
                },
              },
            },
            {
              headers: { ":message-type": "event", ":event-type": "contentBlockDelta" },
              payload: {
                contentBlockIndex: 0,
                delta: { toolUse: { input: '{"blocks":[{"type":"hero",' } },
              },
            },
            {
              headers: { ":message-type": "event", ":event-type": "contentBlockDelta" },
              payload: {
                contentBlockIndex: 0,
                delta: { toolUse: { input: '"heading":"Streamed on Bedrock"}]}' } },
              },
            },
            {
              headers: { ":message-type": "event", ":event-type": "contentBlockStop" },
              payload: { contentBlockIndex: 0 },
            },
            {
              headers: { ":message-type": "event", ":event-type": "messageStop" },
              payload: { stopReason: "tool_use" },
            },
            {
              headers: { ":message-type": "event", ":event-type": "metadata" },
              payload: { usage: { inputTokens: 120, outputTokens: 45, totalTokens: 165 } },
            },
          ]);
        }

        return eventStreamResponse([
          {
            headers: { ":message-type": "event", ":event-type": "contentBlockDelta" },
            payload: { contentBlockIndex: 0, delta: { text: "Updating your " } },
          },
          {
            headers: { ":message-type": "event", ":event-type": "contentBlockDelta" },
            payload: { contentBlockIndex: 0, delta: { text: "website." } },
          },
          {
            headers: { ":message-type": "event", ":event-type": "contentBlockStart" },
            payload: {
              contentBlockIndex: 1,
              start: { toolUse: { toolUseId: "tu-chat", name: "edit_page" } },
            },
          },
          {
            headers: { ":message-type": "event", ":event-type": "contentBlockDelta" },
            payload: {
              contentBlockIndex: 1,
              delta: { toolUse: { input: '{"pageId":"p-1"}' } },
            },
          },
          {
            headers: { ":message-type": "event", ":event-type": "contentBlockStop" },
            payload: { contentBlockIndex: 1 },
          },
          {
            headers: { ":message-type": "event", ":event-type": "messageStop" },
            payload: { stopReason: "tool_use" },
          },
          {
            headers: { ":message-type": "event", ":event-type": "metadata" },
            payload: { usage: { inputTokens: 80, outputTokens: 25, totalTokens: 105 } },
          },
        ]);
      }

      return eventStreamResponse([
        {
          headers: { ":message-type": "event", ":event-type": "messageStart" },
          payload: { role: "assistant" },
        },
        {
          headers: { ":message-type": "event", ":event-type": "contentBlockDelta" },
          payload: { contentBlockIndex: 0, delta: { text: "Freshly brewed copy " } },
        },
        {
          headers: { ":message-type": "event", ":event-type": "contentBlockDelta" },
          payload: { contentBlockIndex: 0, delta: { text: "from Claude on Bedrock." } },
        },
        {
          headers: { ":message-type": "event", ":event-type": "messageStop" },
          payload: { stopReason: "end_turn" },
        },
        {
          headers: { ":message-type": "event", ":event-type": "metadata" },
          payload: { usage: { inputTokens: 40, outputTokens: 12, totalTokens: 52 } },
        },
      ]);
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
      `https://bedrock-runtime.us-east-1.amazonaws.com/model/${encodeURIComponent(DEFAULT_BEDROCK_MODELS.quality)}/converse-stream`,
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
      blocks: [{ type: "hero", heading: "Streamed on Bedrock" }],
    });
    expect(structured.usage).toEqual({ inputTokens: 120, outputTokens: 45, totalTokens: 165 });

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

  it("supports Nova Canvas images and optional non-streaming converse mode with Bedrock API key", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/invoke")) {
        return jsonResponse({
          images: [
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
          ],
        });
      }
      return jsonResponse({
        output: {
          message: { role: "assistant", content: [{ text: "Non-stream response" }] },
        },
        usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
        stopReason: "end_turn",
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const provider = new BedrockAiProvider({
      region: "us-east-1",
      bearerToken: "bedrock-key-123",
      apiMode: "converse",
    });
    const text = await provider.generateText({
      modelId: DEFAULT_BEDROCK_MODELS.fast,
      messages: [{ role: "user", content: "Hi" }],
    });
    expect(text.value).toBe("Non-stream response");

    const image = await provider.generateImage({
      modelId: "amazon.nova-canvas-v1:0",
      prompt: "Minimalist ceramic studio",
      width: 1024,
      height: 1024,
    });
    expect(image.mime).toBe("image/png");
    expect(image.usage.images).toBe(1);
    const [imgUrl, imgInit] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect(imgUrl).toBe(
      "https://bedrock-runtime.us-east-1.amazonaws.com/model/amazon.nova-canvas-v1%3A0/invoke",
    );
    expect((imgInit.headers as Record<string, string>).Authorization).toBe(
      "Bearer bedrock-key-123",
    );
  });

  it("maps Bedrock throttling, stream exceptions, and timeouts to AiError codes", async () => {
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
      vi.fn(async () =>
        eventStreamResponse([
          {
            headers: {
              ":message-type": "exception",
              ":exception-type": "throttlingException",
            },
            payload: { message: "Too many tokens per minute" },
          },
        ]),
      ),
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

  it("handles GPT-OSS text-only vision fallback, reasoning blocks, and toolChoice fallbacks cleanly", async () => {
    vi.stubEnv("AI_PROVIDER", "bedrock");
    vi.stubEnv("BEDROCK_REGION", "eu-north-1");
    vi.stubEnv("AWS_BEARER_TOKEN_BEDROCK", "test-bedrock-bearer");
    vi.stubEnv("BEDROCK_MODEL_QUALITY", "openai.gpt-oss-120b-1:0");
    vi.stubEnv("BEDROCK_MODEL_FAST", "openai.gpt-oss-20b-1:0");
    vi.stubEnv("BEDROCK_MODEL_VISION", "");
    vi.stubEnv("BEDROCK_MODEL_GUARD", "");

    const gptCfg = aiConfig();
    expect(gptCfg.bedrock.models.quality).toBe("openai.gpt-oss-120b-1:0");
    expect(gptCfg.bedrock.models.fast).toBe("openai.gpt-oss-20b-1:0");
    expect(gptCfg.bedrock.models.guard).toBe("openai.gpt-oss-20b-1:0");
    expect(gptCfg.bedrock.models.vision).toBe("eu.amazon.nova-pro-v1:0");

    const gptSeeds = bedrockModelSeeds(
      {
        quality: "openai.gpt-oss-120b-1:0",
        fast: "openai.gpt-oss-20b-1:0",
        vision: "eu.amazon.nova-pro-v1:0",
        guard: "openai.gpt-oss-20b-1:0",
      },
      "eu-north-1",
    );
    expect(modelFor("writer", { preferQuality: true }, gptSeeds)?.modelId).toBe(
      "openai.gpt-oss-120b-1:0",
    );
    expect(modelFor("writer", { preferQuality: true }, gptSeeds)?.supportsVision).toBe(false);
    expect(modelFor("vision", { needsVision: true }, gptSeeds)?.modelId).toBe(
      "eu.amazon.nova-pro-v1:0",
    );

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        toolConfig?: { toolChoice?: Record<string, unknown> };
      };
      if (body.toolConfig?.toolChoice && "tool" in body.toolConfig.toolChoice) {
        return jsonResponse(
          { message: "toolChoice of type tool is not supported for this model" },
          400,
          { "x-amzn-errortype": "ValidationException" },
        );
      }
      if (body.toolConfig?.toolChoice && "any" in body.toolConfig.toolChoice) {
        return jsonResponse(
          { message: "toolChoice any is not supported" },
          400,
          { "x-amzn-errortype": "ValidationException" },
        );
      }

      if (body.toolConfig?.toolChoice && "auto" in body.toolConfig.toolChoice) {
        return eventStreamResponse([
          {
            headers: { ":message-type": "event", ":event-type": "contentBlockDelta" },
            payload: {
              contentBlockIndex: 0,
              delta: { reasoningContent: { text: "Internal chain of thought..." } },
            },
          },
          {
            headers: { ":message-type": "event", ":event-type": "contentBlockDelta" },
            payload: {
              contentBlockIndex: 1,
              delta: { text: '<reasoning>Hidden</reasoning>{"title":"Built with GPT-OSS"}' },
            },
          },
          {
            headers: { ":message-type": "event", ":event-type": "messageStop" },
            payload: { stopReason: "end_turn" },
          },
          {
            headers: { ":message-type": "event", ":event-type": "metadata" },
            payload: { usage: { inputTokens: 60, outputTokens: 20, totalTokens: 80 } },
          },
        ]);
      }

      return jsonResponse({});
    });
    vi.stubGlobal("fetch", fetchMock);

    const provider = new BedrockAiProvider({
      region: "eu-north-1",
      bearerToken: "bedrock-key-123",
    });

    const structured = await provider.generateStructured({
      modelId: "openai.gpt-oss-120b-1:0",
      messages: [{ role: "user", content: "Generate title JSON" }],
      schemaName: "title_schema",
      jsonSchema: { type: "object", properties: { title: { type: "string" } } },
    });
    expect(structured.value).toEqual({ title: "Built with GPT-OSS" });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const chatOut = await provider.chatWithTools({
      modelId: "openai.gpt-oss-120b-1:0",
      messages: [{ role: "user", content: "Help" }],
      tools: [
        {
          name: "create_site",
          description: "Create site",
          inputSchema: { type: "object", properties: {} },
        },
      ],
      toolChoice: "required",
    });
    expect(chatOut.text).toBe('{"title":"Built with GPT-OSS"}');
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("exposes all 39 approved Bedrock models including best Anthropic Claude 5.x and OpenAI GPT-5/GPT-6 models", async () => {
    const euCatalog = bedrockCatalogSeeds("eu-north-1");
    expect(euCatalog).toHaveLength(39);
    expect(euCatalog.some((m) => m.id === "bedrock-claude-sonnet-5-5" && m.modelId === "eu.anthropic.claude-sonnet-5-5")).toBe(true);
    expect(euCatalog.some((m) => m.id === "bedrock-claude-opus-5-5" && m.modelId === "eu.anthropic.claude-opus-5-5")).toBe(true);
    expect(euCatalog.some((m) => m.id === "bedrock-claude-haiku-5-5" && m.modelId === "eu.anthropic.claude-haiku-5-5")).toBe(true);
    expect(euCatalog.some((m) => m.id === "bedrock-claude-fable-5-2" && m.modelId === "eu.anthropic.claude-fable-5-2")).toBe(true);
    expect(euCatalog.some((m) => m.id === "bedrock-gpt-6-3-astra" && m.modelId === "global.openai.gpt-6.3-astra")).toBe(true);
    expect(euCatalog.some((m) => m.id === "bedrock-gpt-6-luna" && m.modelId === "global.openai.gpt-6-luna")).toBe(true);
    expect(euCatalog.some((m) => m.id === "bedrock-gpt-5-5" && m.modelId === "global.openai.gpt-5.5")).toBe(true);

    expect(adaptBedrockModelIdForRegion("openai.gpt-6.3-astra", "eu-north-1")).toBe("global.openai.gpt-6.3-astra");
    expect(adaptBedrockModelIdForRegion("anthropic.claude-sonnet-5-5", "eu-north-1")).toBe("eu.anthropic.claude-sonnet-5-5");

    expect(
      euCatalog.some((m) =>
        /grok|glm-5\.3|glm-5\.4|ergo|nova.*sonic|pegasus/i.test(m.modelId),
      ),
    ).toBe(false);

    const enabledByDefault = euCatalog.filter((m) => m.enabled).map((m) => m.id).sort();
    expect(enabledByDefault).toEqual(["bedrock-gpt-oss-20b", "bedrock-kimi-k3-1"]);

    // Vision support check across multimodal vs text-only models
    expect(isBedrockVisionModel("eu.anthropic.claude-sonnet-5-5")).toBe(true);
    expect(isBedrockVisionModel("global.openai.gpt-6.3-astra")).toBe(true);
    expect(isBedrockVisionModel("global.moonshotai.kimi-k3.1")).toBe(true);
    expect(isBedrockVisionModel("moonshotai.kimi-k2.5")).toBe(true);
    expect(isBedrockVisionModel("eu.mistral.pixtral-large-2502-v1:0")).toBe(true);
    expect(isBedrockVisionModel("eu.amazon.nova-pro-v1:0")).toBe(true);
    expect(isBedrockVisionModel("eu.amazon.nova-lite-v1:0")).toBe(true);

    expect(isBedrockVisionModel("openai.gpt-oss-120b-1:0")).toBe(false);
    expect(isBedrockVisionModel("openai.gpt-oss-20b-1:0")).toBe(false);
    expect(isBedrockVisionModel("zai.glm-5")).toBe(false);
    expect(isBedrockVisionModel("zai.glm-4.7")).toBe(false);
    expect(isBedrockVisionModel("zai.glm-4.7-flash")).toBe(false);
    expect(isBedrockVisionModel("qwen.qwen3-coder-480b-a35b-v1:0")).toBe(false);
    expect(isBedrockVisionModel("mistral.devstral-2-123b")).toBe(false);
    expect(isBedrockVisionModel("deepseek.v3.2")).toBe(false);
    expect(isBedrockVisionModel("eu.amazon.nova-micro-v1:0")).toBe(false);

    vi.stubEnv("AI_PROVIDER", "bedrock");
    vi.stubEnv("BEDROCK_REGION", "eu-north-1");
    vi.stubEnv("AI_IMAGE_PROVIDER", "workers-ai");
    const cfg = aiConfig();
    const fakeAdmin = {
      from: () => ({
        select: () => ({
          eq: () => ({
            order: async () => ({
              data: euCatalog
                .filter((m) => m.enabled)
                .map((m) => ({
                  id: m.id,
                  provider: m.provider,
                  model_id: m.modelId,
                  purposes: m.purposes,
                  neurons_per_m_input: m.neuronsPerMInput,
                  neurons_per_m_output: m.neuronsPerMOutput,
                  neurons_per_image: m.neuronsPerImage,
                  context_tokens: m.contextTokens,
                  max_output_tokens: m.maxOutputTokens,
                  supports_json: m.supportsJson,
                  supports_vision: m.supportsVision,
                  enabled: m.enabled,
                  fallback_id: m.fallbackId,
                  notes: m.notes,
                  verified_at: m.verifiedAt,
                })),
            }),
          }),
        }),
      }),
    } as unknown as Parameters<typeof loadAiModels>[0];

    const loaded = await loadAiModels(fakeAdmin, cfg);
    expect(loaded.some((m) => m.id === "bedrock-writer-fast")).toBe(false);
    expect(modelFor("guard", {}, loaded)?.modelId).toBe("openai.gpt-oss-20b-1:0");
    expect(modelFor("writer", { preferCheap: true }, loaded)?.modelId).toBe(
      "openai.gpt-oss-20b-1:0",
    );
    expect(modelFor("writer", { preferQuality: true }, loaded)?.modelId).toBe(
      "global.moonshotai.kimi-k3.1",
    );
    expect(modelFor("vision", { needsVision: true }, loaded)?.modelId).toBe(
      "global.moonshotai.kimi-k3.1",
    );
  });
});
