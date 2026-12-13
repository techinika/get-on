import { createHash, createHmac, randomUUID } from "node:crypto";
import {
  AiError,
  toAiError,
  type AgentToolCall,
  type AiImageResult,
  type AiMessage,
  type AiModerationResult,
  type AiProvider,
  type AiResult,
  type AiUsage,
  type ChatWithToolsInput,
  type ChatWithToolsOutput,
  type DescribeImageInput,
  type GenerateImageInput,
  type GenerateStructuredInput,
  type GenerateTextInput,
  type ModerateInput,
} from "@get-on/ai";

export type BedrockConfig = {
  region: string;
  bearerToken?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  sessionToken?: string;
  baseUrl?: string;
};

type ConverseContentBlock =
  | { text: string }
  | {
      image: {
        format: "png" | "jpeg" | "gif" | "webp";
        source: { bytes: string };
      };
    }
  | {
      toolUse: {
        toolUseId: string;
        name: string;
        input: Record<string, unknown>;
      };
    }
  | {
      toolResult: {
        toolUseId: string;
        content: Array<{ text: string }>;
        status?: "success" | "error";
      };
    };

type ConverseMessage = {
  role: "user" | "assistant";
  content: ConverseContentBlock[];
};

function timeoutSignal(timeoutMs: number): {
  signal: AbortSignal;
  clear: () => void;
} {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return { signal: controller.signal, clear: () => clearTimeout(timer) };
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return createHmac("sha256", key).update(data, "utf8").digest();
}

function hmacSha256Hex(key: Buffer | string, data: string): string {
  return createHmac("sha256", key).update(data, "utf8").digest("hex");
}

function rfc3986Encode(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function canonicalUriForPath(pathname: string): string {
  return pathname
    .split("/")
    .map((segment) => (segment ? rfc3986Encode(decodeURIComponent(segment)) : ""))
    .join("/") || "/";
}

function amzTimestamps(now: Date): { amzDate: string; dateStamp: string } {
  const iso = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

function stripCodeFence(text: string): string {
  const trimmed = text.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match?.[1] ?? trimmed;
}

function extractJsonObjectFromText(text: string): unknown {
  const stripped = stripCodeFence(text);
  try {
    return JSON.parse(stripped);
  } catch {
    const startObj = stripped.indexOf("{");
    const endObj = stripped.lastIndexOf("}");
    if (startObj >= 0 && endObj > startObj) {
      return JSON.parse(stripped.slice(startObj, endObj + 1));
    }
    const startArr = stripped.indexOf("[");
    const endArr = stripped.lastIndexOf("]");
    if (startArr >= 0 && endArr > startArr) {
      return JSON.parse(stripped.slice(startArr, endArr + 1));
    }
    throw new Error("Could not parse JSON");
  }
}

function imageFormatFromMime(mime: string): "png" | "jpeg" | "gif" | "webp" {
  const lower = mime.toLowerCase();
  if (lower.includes("png")) return "png";
  if (lower.includes("webp")) return "webp";
  if (lower.includes("gif")) return "gif";
  return "jpeg";
}

function messageText(content: AiMessage["content"]): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (part && typeof part === "object" && "text" in part) {
          return String((part as { text?: unknown }).text ?? "");
        }
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  return "";
}

function messageBlocks(msg: AiMessage): ConverseContentBlock[] {
  const blocks: ConverseContentBlock[] = [];
  if (msg.role === "tool") {
    const text = messageText(msg.content) || "{}";
    blocks.push({
      toolResult: {
        toolUseId: msg.tool_call_id?.trim() || "tool_0",
        content: [{ text }],
      },
    });
    return blocks;
  }

  if (typeof msg.content === "string") {
    const trimmed = msg.content.trim();
    if (trimmed) blocks.push({ text: trimmed });
  } else if (Array.isArray(msg.content)) {
    for (const part of msg.content) {
      if (!part || typeof part !== "object") continue;
      if (part.type === "text" && typeof part.text === "string" && part.text.trim()) {
        blocks.push({ text: part.text });
      } else if (
        part.type === "toolUse" &&
        part.toolUse &&
        typeof part.toolUse === "object"
      ) {
        blocks.push({
          toolUse: part.toolUse as Extract<ConverseContentBlock, { toolUse: unknown }>["toolUse"],
        });
      }
    }
  }

  return blocks;
}

function toConversePayload(rawMessages: AiMessage[]): {
  system: Array<{ text: string }>;
  messages: ConverseMessage[];
} {
  const system: Array<{ text: string }> = [];
  const messages: ConverseMessage[] = [];

  for (const raw of rawMessages) {
    if (raw.role === "system") {
      const text = messageText(raw.content).trim();
      if (text) system.push({ text });
      continue;
    }

    const role: "user" | "assistant" = raw.role === "assistant" ? "assistant" : "user";
    const blocks = messageBlocks(raw);
    if (blocks.length === 0) continue;

    const last = messages[messages.length - 1];
    if (last && last.role === role) {
      last.content.push(...blocks);
    } else {
      messages.push({ role, content: blocks });
    }
  }

  if (messages.length === 0) {
    messages.push({ role: "user", content: [{ text: "Continue." }] });
  } else if (messages[0]!.role !== "user") {
    messages.unshift({ role: "user", content: [{ text: "Begin." }] });
  }

  return { system, messages };
}

function usageFromBedrock(rawUsage: unknown): AiUsage {
  const rec =
    rawUsage && typeof rawUsage === "object"
      ? (rawUsage as Record<string, unknown>)
      : {};
  const input = Number(rec.inputTokens ?? rec.input_tokens ?? 0);
  const output = Number(rec.outputTokens ?? rec.output_tokens ?? 0);
  const total = Number(rec.totalTokens ?? rec.total_tokens ?? 0);
  const inputTokens = Number.isFinite(input) && input > 0 ? Math.round(input) : undefined;
  const outputTokens = Number.isFinite(output) && output > 0 ? Math.round(output) : undefined;
  const totalTokens =
    Number.isFinite(total) && total > 0
      ? Math.round(total)
      : inputTokens !== undefined || outputTokens !== undefined
        ? (inputTokens ?? 0) + (outputTokens ?? 0)
        : undefined;
  return {
    ...(inputTokens !== undefined ? { inputTokens } : {}),
    ...(outputTokens !== undefined ? { outputTokens } : {}),
    ...(totalTokens !== undefined ? { totalTokens } : {}),
  };
}

function sanitiseToolName(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");
  return (cleaned || "structured_output").slice(0, 64);
}

function snapCanvasDimension(value: number | undefined, fallback: number): number {
  const raw = typeof value === "number" && Number.isFinite(value) ? value : fallback;
  const clamped = Math.min(2048, Math.max(320, Math.round(raw)));
  return Math.round(clamped / 16) * 16;
}

export function signBedrockRequest(options: {
  method: string;
  url: URL;
  body: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  now?: Date;
}): Record<string, string> {
  const { amzDate, dateStamp } = amzTimestamps(options.now ?? new Date());
  const payloadHash = sha256Hex(options.body);
  const host = options.url.host;
  const canonicalHeadersList: Array<[string, string]> = [
    ["content-type", "application/json"],
    ["host", host],
    ["x-amz-content-sha256", payloadHash],
    ["x-amz-date", amzDate],
  ];
  if (options.sessionToken?.trim()) {
    canonicalHeadersList.push(["x-amz-security-token", options.sessionToken.trim()]);
  }
  canonicalHeadersList.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  const canonicalHeaders = canonicalHeadersList
    .map(([key, value]) => `${key}:${value}\n`)
    .join("");
  const signedHeaders = canonicalHeadersList.map(([key]) => key).join(";");

  const canonicalUri = canonicalUriForPath(options.url.pathname);
  const canonicalRequest = [
    options.method.toUpperCase(),
    canonicalUri,
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/${options.region}/bedrock/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmacSha256(`AWS4${options.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, options.region);
  const kService = hmacSha256(kRegion, "bedrock");
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = hmacSha256Hex(kSigning, stringToSign);

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
    Authorization: `AWS4-HMAC-SHA256 Credential=${options.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
  if (options.sessionToken?.trim()) {
    headers["x-amz-security-token"] = options.sessionToken.trim();
  }
  return headers;
}

export class BedrockAiProvider implements AiProvider {
  readonly id = "bedrock";
  private readonly config: BedrockConfig;

  constructor(config: BedrockConfig) {
    this.config = {
      ...config,
      region: config.region.trim() || "us-east-1",
    };
  }

  private baseUrl(): string {
    return (
      this.config.baseUrl?.replace(/\/+$/, "") ||
      `https://bedrock-runtime.${this.config.region}.amazonaws.com`
    );
  }

  private async request(
    path: string,
    body: Record<string, unknown>,
    timeoutMs: number,
  ): Promise<Record<string, unknown>> {
    const bearer = this.config.bearerToken?.trim();
    const accessKeyId = this.config.accessKeyId?.trim();
    const secretAccessKey = this.config.secretAccessKey?.trim();

    if (!bearer && !(accessKeyId && secretAccessKey)) {
      throw new AiError("AI_NOT_CONFIGURED", {
        details: { reason: "missing_bedrock_credentials" },
      });
    }

    const serialized = JSON.stringify(body);
    const url = new URL(`${this.baseUrl()}${path}`);
    const headers: Record<string, string> = bearer
      ? {
          "Content-Type": "application/json",
          Authorization: `Bearer ${bearer}`,
        }
      : signBedrockRequest({
          method: "POST",
          url,
          body: serialized,
          region: this.config.region,
          accessKeyId: accessKeyId!,
          secretAccessKey: secretAccessKey!,
          sessionToken: this.config.sessionToken,
        });

    const timer = timeoutSignal(timeoutMs);
    try {
      const response = await fetch(url.toString(), {
        method: "POST",
        headers,
        body: serialized,
        signal: timer.signal,
      });

      const rawText = await response.text();
      let parsed: Record<string, unknown> = {};
      try {
        const json = rawText ? (JSON.parse(rawText) as unknown) : {};
        if (json && typeof json === "object") {
          parsed = json as Record<string, unknown>;
        }
      } catch {
        parsed = {};
      }

      if (!response.ok) {
        const errMessage =
          typeof parsed.message === "string"
            ? parsed.message
            : typeof parsed.Message === "string"
              ? parsed.Message
              : rawText || `Amazon Bedrock returned ${response.status}`;
        const errCode =
          response.headers.get("x-amzn-errortype") ??
          (typeof parsed.__type === "string" ? parsed.__type : undefined) ??
          String(response.status);

        if (response.status === 429 || /throttling|too many/i.test(`${errCode} ${errMessage}`)) {
          throw new AiError("AI_RATE_LIMIT", {
            message: errMessage,
            status: response.status,
            providerCode: errCode,
          });
        }
        if (/guardrail|content.*filter|safety|blocked/i.test(`${errCode} ${errMessage}`)) {
          throw new AiError("AI_REFUSED", {
            message: errMessage,
            status: response.status,
            providerCode: errCode,
          });
        }
        throw toAiError({
          status: response.status,
          code: errCode,
          message: errMessage,
        });
      }

      return parsed;
    } catch (error) {
      if (error instanceof AiError) throw error;
      if (
        error instanceof Error &&
        (error.name === "AbortError" || error.name === "TimeoutError")
      ) {
        throw new AiError("AI_TIMEOUT", { cause: error });
      }
      throw toAiError(error);
    } finally {
      timer.clear();
    }
  }

  private async converse(
    modelId: string,
    payload: {
      system?: Array<{ text: string }>;
      messages: ConverseMessage[];
      maxTokens?: number;
      temperature?: number;
      toolConfig?: Record<string, unknown>;
      timeoutMs?: number;
    },
  ): Promise<{
    text: string;
    toolCalls: AgentToolCall[];
    usage: AiUsage;
    stopReason?: string;
    raw: Record<string, unknown>;
  }> {
    if (!modelId) {
      throw new AiError("AI_PROVIDER_ERROR", {
        details: { reason: "missing_bedrock_model_id" },
      });
    }

    const inferenceConfig: Record<string, unknown> = {};
    if (payload.maxTokens && payload.maxTokens > 0) {
      inferenceConfig.maxTokens = payload.maxTokens;
    }
    if (payload.temperature !== undefined) {
      inferenceConfig.temperature = payload.temperature;
    }

    const body: Record<string, unknown> = {
      messages: payload.messages,
      ...(payload.system && payload.system.length > 0 ? { system: payload.system } : {}),
      ...(Object.keys(inferenceConfig).length > 0 ? { inferenceConfig } : {}),
      ...(payload.toolConfig ? { toolConfig: payload.toolConfig } : {}),
    };

    const raw = await this.request(
      `/model/${rfc3986Encode(modelId)}/converse`,
      body,
      payload.timeoutMs ?? 60000,
    );

    const stopReason = typeof raw.stopReason === "string" ? raw.stopReason : undefined;
    if (stopReason === "content_filtered" || stopReason === "guardrail_intervened") {
      throw new AiError("AI_REFUSED", {
        details: { stopReason },
      });
    }

    const output =
      raw.output && typeof raw.output === "object"
        ? (raw.output as Record<string, unknown>)
        : {};
    const message =
      output.message && typeof output.message === "object"
        ? (output.message as Record<string, unknown>)
        : {};
    const blocks = Array.isArray(message.content) ? message.content : [];

    const textParts: string[] = [];
    const toolCalls: AgentToolCall[] = [];

    for (const block of blocks) {
      if (!block || typeof block !== "object") continue;
      const item = block as Record<string, unknown>;
      if (typeof item.text === "string") {
        textParts.push(item.text);
      } else if (item.toolUse && typeof item.toolUse === "object") {
        const use = item.toolUse as Record<string, unknown>;
        const name = typeof use.name === "string" ? use.name : "";
        if (name) {
          toolCalls.push({
            id: typeof use.toolUseId === "string" ? use.toolUseId : randomUUID(),
            name,
            arguments:
              use.input && typeof use.input === "object"
                ? use.input
                : typeof use.input === "string"
                  ? (() => {
                      try {
                        return JSON.parse(use.input);
                      } catch {
                        return { _raw: use.input };
                      }
                    })()
                  : {},
          });
        }
      }
    }

    return {
      text: textParts.join("").trim(),
      toolCalls,
      usage: usageFromBedrock(raw.usage),
      stopReason,
      raw,
    };
  }

  async generateText(input: GenerateTextInput): Promise<AiResult<string>> {
    const { system, messages } = toConversePayload(input.messages);
    const result = await this.converse(input.modelId, {
      system,
      messages,
      maxTokens: input.maxTokens,
      temperature: input.temperature,
      timeoutMs: input.timeoutMs,
    });
    if (!result.text) {
      throw new AiError("AI_PROVIDER_ERROR", {
        details: { reason: "empty_response" },
      });
    }
    return {
      value: result.text,
      text: result.text,
      usage: result.usage,
      modelId: input.modelId,
      raw: result.raw,
    };
  }

  async generateStructured(
    input: GenerateStructuredInput,
  ): Promise<AiResult<unknown>> {
    const toolName = sanitiseToolName(input.schemaName || "structured_output");
    const { system, messages } = toConversePayload(input.messages);
    const schema =
      input.jsonSchema && typeof input.jsonSchema === "object"
        ? (input.jsonSchema as Record<string, unknown>)
        : { type: "object", properties: {} };

    const result = await this.converse(input.modelId, {
      system,
      messages,
      maxTokens: input.maxTokens,
      temperature: input.temperature,
      timeoutMs: input.timeoutMs,
      toolConfig: {
        tools: [
          {
            toolSpec: {
              name: toolName,
              description: "Return valid structured JSON matching the schema exactly.",
              inputSchema: { json: schema },
            },
          },
        ],
        toolChoice: { tool: { name: toolName } },
      },
    });

    const matchingCall = result.toolCalls.find((call) => call.name === toolName) ?? result.toolCalls[0];
    if (matchingCall) {
      return {
        value: matchingCall.arguments,
        usage: result.usage,
        modelId: input.modelId,
        raw: result.raw,
      };
    }

    if (result.text) {
      try {
        return {
          value: extractJsonObjectFromText(result.text),
          usage: result.usage,
          modelId: input.modelId,
          raw: result.raw,
        };
      } catch {
        throw new AiError("AI_BAD_RESULT");
      }
    }

    throw new AiError("AI_BAD_RESULT");
  }

  async describeImage(input: DescribeImageInput): Promise<AiResult<string>> {
    const cleanBase64 = input.imageBase64
      .replace(/^data:image\/[a-z0-9.+-]+;base64,/i, "")
      .replace(/\s+/g, "");
    const result = await this.converse(input.modelId, {
      messages: [
        {
          role: "user",
          content: [
            { text: input.prompt || "Describe this picture in one clear sentence." },
            {
              image: {
                format: imageFormatFromMime(input.mime),
                source: { bytes: cleanBase64 },
              },
            },
          ],
        },
      ],
      maxTokens: input.maxTokens ?? 160,
      timeoutMs: input.timeoutMs ?? 45000,
    });
    if (!result.text) {
      throw new AiError("AI_PROVIDER_ERROR", {
        details: { reason: "empty_vision_response" },
      });
    }
    return {
      value: result.text,
      text: result.text,
      usage: { ...result.usage, images: 1 },
      modelId: input.modelId,
      raw: result.raw,
    };
  }

  async generateImage(input: GenerateImageInput): Promise<AiImageResult> {
    if (!input.modelId) {
      throw new AiError("AI_PROVIDER_ERROR", {
        details: { reason: "image_model_missing" },
      });
    }

    const width = snapCanvasDimension(input.width, 1024);
    const height = snapCanvasDimension(input.height, 1024);

    const raw = await this.request(
      `/model/${rfc3986Encode(input.modelId)}/invoke`,
      {
        taskType: "TEXT_IMAGE",
        textToImageParams: {
          text: input.prompt.slice(0, 1024),
        },
        imageGenerationConfig: {
          numberOfImages: 1,
          quality: "standard",
          width,
          height,
        },
      },
      input.timeoutMs ?? 90000,
    );

    const errText = typeof raw.error === "string" ? raw.error : "";
    if (errText) {
      if (/filter|safety|blocked|policy/i.test(errText)) {
        throw new AiError("AI_REFUSED", { message: errText });
      }
      throw new AiError("AI_PROVIDER_ERROR", { message: errText });
    }

    const images = Array.isArray(raw.images) ? raw.images : [];
    const first = typeof images[0] === "string" ? images[0].replace(/\s+/g, "") : "";
    if (!first) {
      throw new AiError("AI_BAD_RESULT");
    }

    return {
      imageBase64: first,
      mime: "image/png",
      usage: { images: 1 },
      modelId: input.modelId,
      raw,
    };
  }

  async moderate(input: ModerateInput): Promise<AiModerationResult> {
    if (!input.modelId) {
      throw new AiError("AI_PROVIDER_ERROR", {
        details: { reason: "guard_model_missing" },
      });
    }

    try {
      const result = await this.converse(input.modelId, {
        system: [
          {
            text: 'You are a website safety classifier. Classify the user content and reply ONLY with JSON: {"safe": boolean, "categories": string[]}. Mark safe=false only for clearly illegal, violent, sexual, self-harm, hateful, CSAM, malware, or severe abuse content.',
          },
        ],
        messages: [
          {
            role: "user",
            content: [{ text: input.text.slice(0, 8000) }],
          },
        ],
        maxTokens: 150,
        temperature: 0,
        timeoutMs: input.timeoutMs ?? 25000,
      });

      const parsed = extractJsonObjectFromText(result.text) as Record<string, unknown>;
      return {
        safe: parsed.safe !== false,
        categories: Array.isArray(parsed.categories) ? parsed.categories.map(String) : [],
        usage: result.usage,
        raw: result.raw,
      };
    } catch (error) {
      if (isRefusalError(error)) {
        return {
          safe: false,
          categories: ["SAFETY_REFUSED"],
        };
      }
      if (error instanceof AiError && error.code === "AI_BAD_RESULT") {
        return { safe: true, categories: [] };
      }
      throw error;
    }
  }

  async chatWithTools(
    input: ChatWithToolsInput,
  ): Promise<ChatWithToolsOutput> {
    const { system, messages } = toConversePayload(input.messages);
    const hasTools = Boolean(input.tools && input.tools.length > 0 && input.toolChoice !== "none");

    let toolConfig: Record<string, unknown> | undefined;
    if (hasTools && input.tools) {
      const bedrockTools = input.tools.map((tool) => ({
        toolSpec: {
          name: tool.name,
          description: tool.description || tool.name,
          inputSchema: {
            json:
              tool.inputSchema && typeof tool.inputSchema === "object"
                ? tool.inputSchema
                : { type: "object", properties: {} },
          },
        },
      }));
      let toolChoice: Record<string, unknown> | undefined;
      if (input.toolChoice === "required") {
        toolChoice = { any: {} };
      } else if (input.toolChoice === "auto") {
        toolChoice = { auto: {} };
      } else if (input.toolChoice && typeof input.toolChoice === "object") {
        const tc = input.toolChoice as Record<string, unknown>;
        const fn = tc.function && typeof tc.function === "object"
          ? (tc.function as Record<string, unknown>)
          : tc;
        if (typeof fn.name === "string" && fn.name.trim()) {
          toolChoice = { tool: { name: fn.name.trim() } };
        }
      }
      toolConfig = {
        tools: bedrockTools,
        ...(toolChoice ? { toolChoice } : {}),
      };
    }

    const result = await this.converse(input.modelId, {
      system,
      messages,
      maxTokens: input.maxTokens,
      temperature: input.temperature,
      timeoutMs: input.timeoutMs,
      toolConfig,
    });

    return {
      text: result.text,
      toolCalls: result.toolCalls,
      usage: result.usage,
      modelId: input.modelId,
      raw: result.raw,
    };
  }
}

function isRefusalError(error: unknown): boolean {
  return error instanceof AiError && error.code === "AI_REFUSED";
}
