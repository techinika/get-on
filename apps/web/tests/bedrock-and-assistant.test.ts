import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BEDROCK_MODEL_SEEDS,
  DEFAULT_BEDROCK_MODELS,
  adaptBedrockModelIdForRegion,
  bedrockModelSeeds,
  bedrockRegionPrefix,
  defaultBedrockModelsForRegion,
  isAiError,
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
      quality: "eu.anthropic.claude-sonnet-4-5-20250929-v1:0",
      fast: "eu.anthropic.claude-haiku-4-5-20251001-v1:0",
      vision: "eu.anthropic.claude-sonnet-4-5-20250929-v1:0",
      guard: "eu.anthropic.claude-haiku-4-5-20251001-v1:0",
      image: "amazon.nova-canvas-v1:0",
    });

    expect(
      adaptBedrockModelIdForRegion("us.anthropic.claude-sonnet-4-5-20250929-v1:0", "eu-north-1"),
    ).toBe("eu.anthropic.claude-sonnet-4-5-20250929-v1:0");
    expect(
      adaptBedrockModelIdForRegion("anthropic.claude-haiku-4-5-20251001-v1:0", "eu-north-1"),
    ).toBe("eu.anthropic.claude-haiku-4-5-20251001-v1:0");
    expect(
      adaptBedrockModelIdForRegion("global.anthropic.claude-sonnet-4-5-20250929-v1:0", "eu-north-1"),
    ).toBe("global.anthropic.claude-sonnet-4-5-20250929-v1:0");
    expect(adaptBedrockModelIdForRegion("amazon.nova-canvas-v1:0", "eu-north-1")).toBe(
      "amazon.nova-canvas-v1:0",
    );

    vi.stubEnv("AI_PROVIDER", "bedrock");
    vi.stubEnv("AWS_BEARER_TOKEN_BEDROCK", "test-bedrock-bearer");
    vi.stubEnv("BEDROCK_REGION", "eu-north-1");
    vi.stubEnv("BEDROCK_MODEL_QUALITY", "");
    vi.stubEnv("BEDROCK_MODEL_FAST", "");
    vi.stubEnv("BEDROCK_MODEL_VISION", "");
    vi.stubEnv("BEDROCK_MODEL_GUARD", "");
    vi.stubEnv("BEDROCK_MODEL_IMAGE", "");

    const cfg = aiConfig();
    expect(cfg.bedrock.region).toBe("eu-north-1");
    expect(cfg.bedrock.models.quality).toBe("eu.anthropic.claude-sonnet-4-5-20250929-v1:0");
    expect(cfg.bedrock.models.fast).toBe("eu.anthropic.claude-haiku-4-5-20251001-v1:0");
    expect(cfg.bedrock.models.image).toBe("amazon.nova-canvas-v1:0");

    // Verify loadAiModels normalizes existing US-prefixed DB rows for eu-north-1
    const fakeAdmin = {
      from: () => ({
        select: () => ({
          eq: () => ({
            order: async () => ({
              data: [
                {
                  id: "bedrock-writer-pro",
                  provider: "bedrock",
                  model_id: "us.anthropic.claude-sonnet-4-5-20250929-v1:0",
                  purposes: ["writer", "brief", "vision"],
                  neurons_per_m_input: 3000,
                  neurons_per_m_output: 15000,
                  neurons_per_image: null,
                  context_tokens: 200000,
                  max_output_tokens: 16384,
                  supports_json: true,
                  supports_vision: true,
                  enabled: true,
                  fallback_id: "bedrock-writer-fast",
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
    expect(loaded.find((m) => m.id === "bedrock-writer-pro")?.modelId).toBe(
      "eu.anthropic.claude-sonnet-4-5-20250929-v1:0",
    );
    expect(loaded.find((m) => m.id === "bedrock-image-canvas")?.modelId).toBe(
      "amazon.nova-canvas-v1:0",
    );
    // Missing guard/fast slots should also be filled from regional Bedrock seeds
    expect(modelFor("guard", {}, loaded)?.modelId).toBe(
      "eu.anthropic.claude-haiku-4-5-20251001-v1:0",
    );
    expect(modelFor("writer", { preferCheap: true }, loaded)?.modelId).toBe(
      "eu.anthropic.claude-haiku-4-5-20251001-v1:0",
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
});
