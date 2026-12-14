import { randomUUID } from "node:crypto";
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

export type BedrockApiMode = "converse-stream" | "converse";

export type BedrockConfig = {
  region: string;
  bearerToken?: string;
  apiMode?: BedrockApiMode;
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

type ParsedConverseResult = {
  text: string;
  toolCalls: AgentToolCall[];
  usage: AiUsage;
  stopReason?: string;
  raw: Record<string, unknown>;
};

function timeoutSignal(timeoutMs: number): {
  signal: AbortSignal;
  clear: () => void;
} {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return { signal: controller.signal, clear: () => clearTimeout(timer) };
}

function rfc3986Encode(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function stripReasoningTags(text: string): string {
  return text
    .replace(/<(?:reasoning|think)>[\s\S]*?<\/(?:reasoning|think)>/gi, "")
    .trim();
}

function stripCodeFence(text: string): string {
  const trimmed = stripReasoningTags(text);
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

function isUnsupportedToolChoiceError(error: unknown): boolean {
  if (!(error instanceof AiError)) return false;
  const statusMatch = error.status === 400 || /validation/i.test(error.providerCode ?? "");
  if (!statusMatch) return false;
  return /tool(?:_|\s)?choice|toolconfig|tool\s+use|not\s+supported|unsupported/i.test(
    error.message,
  );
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

function throwMappedBedrockHttpError(
  status: number,
  errCode: string,
  errMessage: string,
): never {
  if (status === 429 || /throttling|too many/i.test(`${errCode} ${errMessage}`)) {
    throw new AiError("AI_RATE_LIMIT", {
      message: errMessage,
      status,
      providerCode: errCode,
    });
  }
  if (/guardrail|content.*filter|safety|blocked/i.test(`${errCode} ${errMessage}`)) {
    throw new AiError("AI_REFUSED", {
      message: errMessage,
      status,
      providerCode: errCode,
    });
  }
  throw toAiError({
    status,
    code: errCode,
    message: errMessage,
  });
}

function parseEventStreamHeaders(
  frame: Buffer,
  headersLength: number,
): Record<string, string | number | boolean> {
  const headers: Record<string, string | number | boolean> = {};
  let pos = 12;
  const end = Math.min(frame.length - 4, 12 + headersLength);

  while (pos < end) {
    const nameLen = frame.readUInt8(pos);
    pos += 1;
    if (pos + nameLen >= end) break;
    const name = frame.toString("utf8", pos, pos + nameLen);
    pos += nameLen;
    if (pos >= end) break;
    const valueType = frame.readUInt8(pos);
    pos += 1;

    switch (valueType) {
      case 0:
        headers[name] = true;
        break;
      case 1:
        headers[name] = false;
        break;
      case 2:
        headers[name] = frame.readInt8(pos);
        pos += 1;
        break;
      case 3:
        headers[name] = frame.readInt16BE(pos);
        pos += 2;
        break;
      case 4:
        headers[name] = frame.readInt32BE(pos);
        pos += 4;
        break;
      case 5:
        pos += 8;
        break;
      case 6: {
        const len = frame.readUInt16BE(pos);
        pos += 2 + len;
        break;
      }
      case 7: {
        const len = frame.readUInt16BE(pos);
        pos += 2;
        headers[name] = frame.toString("utf8", pos, Math.min(end, pos + len));
        pos += len;
        break;
      }
      case 8:
        pos += 8;
        break;
      case 9:
        pos += 16;
        break;
      default:
        return headers;
    }
  }
  return headers;
}

class ConverseStreamAccumulator {
  private readonly textParts: string[] = [];
  private readonly activeTools = new Map<
    number,
    { toolUseId: string; name: string; inputChunks: string[]; rawInput?: unknown }
  >();
  private readonly completedTools: AgentToolCall[] = [];
  private usage: AiUsage = {};
  private stopReason: string | undefined;
  private eventCount = 0;

  private finalizeToolBlock(index: number): void {
    const pending = this.activeTools.get(index);
    if (!pending) return;
    this.activeTools.delete(index);

    const joined = pending.inputChunks.join("").trim();
    let parsedArgs: Record<string, unknown> | unknown = {};
    if (pending.rawInput !== undefined) {
      parsedArgs = pending.rawInput;
    } else if (joined) {
      try {
        parsedArgs = JSON.parse(joined);
      } catch {
        parsedArgs = { _raw: joined };
      }
    }

    this.completedTools.push({
      id: pending.toolUseId || randomUUID(),
      name: pending.name,
      arguments: parsedArgs,
    });
  }

  handleEvent(
    headers: Record<string, string | number | boolean>,
    payload: Record<string, unknown>,
  ): void {
    this.eventCount += 1;
    const messageType = String(headers[":message-type"] ?? "event");

    if (messageType === "exception" || messageType === "error") {
      const exceptionType = String(
        headers[":exception-type"] ??
          headers[":error-code"] ??
          payload.__type ??
          "BedrockStreamException",
      );
      const errMessage =
        typeof payload.message === "string"
          ? payload.message
          : typeof payload.Message === "string"
            ? payload.Message
            : `Amazon Bedrock stream error: ${exceptionType}`;
      const status = /throttl/i.test(exceptionType)
        ? 429
        : /validation/i.test(exceptionType)
          ? 400
          : /accessDenied|unauthorized/i.test(exceptionType)
            ? 403
            : 502;
      throwMappedBedrockHttpError(status, exceptionType, errMessage);
    }

    const eventType = String(headers[":event-type"] ?? "");
    const blockIdx =
      typeof payload.contentBlockIndex === "number" ? payload.contentBlockIndex : 0;

    if (eventType === "contentBlockStart") {
      const start =
        payload.start && typeof payload.start === "object"
          ? (payload.start as Record<string, unknown>)
          : {};
      if (start.toolUse && typeof start.toolUse === "object") {
        const tu = start.toolUse as Record<string, unknown>;
        this.activeTools.set(blockIdx, {
          toolUseId: typeof tu.toolUseId === "string" ? tu.toolUseId : randomUUID(),
          name: typeof tu.name === "string" ? tu.name : "",
          inputChunks: [],
        });
      }
      return;
    }

    if (eventType === "contentBlockDelta") {
      const delta =
        payload.delta && typeof payload.delta === "object"
          ? (payload.delta as Record<string, unknown>)
          : {};
      if (typeof delta.text === "string") {
        this.textParts.push(delta.text);
      }
      if (delta.toolUse && typeof delta.toolUse === "object") {
        const tu = delta.toolUse as Record<string, unknown>;
        let entry = this.activeTools.get(blockIdx);
        if (!entry) {
          entry = {
            toolUseId: randomUUID(),
            name: typeof tu.name === "string" ? tu.name : "",
            inputChunks: [],
          };
          this.activeTools.set(blockIdx, entry);
        }
        if (typeof tu.input === "string") {
          entry.inputChunks.push(tu.input);
        } else if (tu.input && typeof tu.input === "object") {
          entry.rawInput = tu.input;
        }
      }
      return;
    }

    if (eventType === "contentBlockStop") {
      this.finalizeToolBlock(blockIdx);
      return;
    }

    if (eventType === "messageStop") {
      if (typeof payload.stopReason === "string") {
        this.stopReason = payload.stopReason;
      }
      return;
    }

    if (eventType === "metadata") {
      const parsed = usageFromBedrock(payload.usage);
      this.usage = {
        ...this.usage,
        ...parsed,
      };
    }
  }

  finish(): ParsedConverseResult {
    for (const index of [...this.activeTools.keys()]) {
      this.finalizeToolBlock(index);
    }

    if (
      this.stopReason === "content_filtered" ||
      this.stopReason === "guardrail_intervened"
    ) {
      throw new AiError("AI_REFUSED", {
        details: { stopReason: this.stopReason },
      });
    }

    return {
      text: stripReasoningTags(this.textParts.join("")),
      toolCalls: this.completedTools.filter((call) => call.name.length > 0),
      usage: this.usage,
      stopReason: this.stopReason,
      raw: {
        stream: true,
        events: this.eventCount,
        stopReason: this.stopReason,
        usage: this.usage,
      },
    };
  }
}

function parseJsonConversePayload(raw: Record<string, unknown>): ParsedConverseResult {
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
    text: stripReasoningTags(textParts.join("")),
    toolCalls,
    usage: usageFromBedrock(raw.usage),
    stopReason,
    raw,
  };
}

export async function readConverseEventStream(
  response: Response,
): Promise<ParsedConverseResult> {
  const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
  if (contentType.includes("application/json")) {
    const parsed = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    return parseJsonConversePayload(parsed);
  }

  const acc = new ConverseStreamAccumulator();
  let buffer = Buffer.alloc(0);

  const processAvailableFrames = () => {
    while (buffer.length >= 16) {
      const totalLength = buffer.readUInt32BE(0);
      const headersLength = buffer.readUInt32BE(4);
      if (totalLength < 16 || headersLength > totalLength - 16) {
        throw new AiError("AI_BAD_RESULT", {
          details: { reason: "invalid_eventstream_frame" },
        });
      }
      if (buffer.length < totalLength) {
        break;
      }

      const frame = buffer.subarray(0, totalLength);
      buffer = buffer.subarray(totalLength);

      const headers = parseEventStreamHeaders(frame, headersLength);
      const payloadBuf = frame.subarray(12 + headersLength, totalLength - 4);
      const payloadText = payloadBuf.toString("utf8").trim();
      let payload: Record<string, unknown> = {};
      if (payloadText) {
        try {
          const decoded = JSON.parse(payloadText) as unknown;
          if (decoded && typeof decoded === "object") {
            payload = decoded as Record<string, unknown>;
          }
        } catch {
          payload = {};
        }
      }
      acc.handleEvent(headers, payload);
    }
  };

  if (response.body) {
    const reader = response.body.getReader();
    while (true) {
      const { value, done } = await reader.read();
      if (value && value.byteLength > 0) {
        buffer = Buffer.concat([buffer, Buffer.from(value)]);
        // If a proxy returned plain JSON without application/json content-type, handle once read finishes
        if (buffer[0] !== 0x7b) {
          processAvailableFrames();
        }
      }
      if (done) break;
    }
  } else {
    const raw = Buffer.from(await response.arrayBuffer());
    buffer = raw;
  }

  if (buffer.length > 0) {
    const trimmedText = buffer.toString("utf8").trim();
    if (trimmedText.startsWith("{")) {
      try {
        const parsed = JSON.parse(trimmedText) as Record<string, unknown>;
        return parseJsonConversePayload(parsed);
      } catch {
        // Fall through to frame processing
      }
    }
    processAvailableFrames();
  }

  return acc.finish();
}

export class BedrockAiProvider implements AiProvider {
  readonly id = "bedrock";
  private readonly config: BedrockConfig;

  constructor(config: BedrockConfig) {
    this.config = {
      ...config,
      region: config.region.trim() || "us-east-1",
      apiMode: config.apiMode === "converse" ? "converse" : "converse-stream",
    };
  }

  private baseUrl(): string {
    return (
      this.config.baseUrl?.replace(/\/+$/, "") ||
      `https://bedrock-runtime.${this.config.region}.amazonaws.com`
    );
  }

  private bearerHeader(): string {
    const bearer = this.config.bearerToken?.trim();
    if (!bearer) {
      throw new AiError("AI_NOT_CONFIGURED", {
        details: { reason: "missing_bedrock_api_key" },
      });
    }
    return `Bearer ${bearer}`;
  }

  private async requestJsonEndpoint(
    path: string,
    body: Record<string, unknown>,
    timeoutMs: number,
  ): Promise<Record<string, unknown>> {
    const authorization = this.bearerHeader();
    const url = new URL(`${this.baseUrl()}${path}`);
    const timer = timeoutSignal(timeoutMs);

    try {
      const response = await fetch(url.toString(), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: authorization,
        },
        body: JSON.stringify(body),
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
        throwMappedBedrockHttpError(response.status, errCode, errMessage);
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
  ): Promise<ParsedConverseResult> {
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

    if (this.config.apiMode === "converse") {
      const raw = await this.requestJsonEndpoint(
        `/model/${rfc3986Encode(modelId)}/converse`,
        body,
        payload.timeoutMs ?? 60000,
      );
      return parseJsonConversePayload(raw);
    }

    const authorization = this.bearerHeader();
    const url = new URL(`${this.baseUrl()}/model/${rfc3986Encode(modelId)}/converse-stream`);
    const timer = timeoutSignal(payload.timeoutMs ?? 60000);

    try {
      const response = await fetch(url.toString(), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: authorization,
        },
        body: JSON.stringify(body),
        signal: timer.signal,
      });

      if (!response.ok) {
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
        throwMappedBedrockHttpError(response.status, errCode, errMessage);
      }

      return await readConverseEventStream(response);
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

    const tools = [
      {
        toolSpec: {
          name: toolName,
          description: "Return valid structured JSON matching the schema exactly.",
          inputSchema: { json: schema },
        },
      },
    ];

    let result: ParsedConverseResult;
    try {
      result = await this.converse(input.modelId, {
        system,
        messages,
        maxTokens: input.maxTokens,
        temperature: input.temperature,
        timeoutMs: input.timeoutMs,
        toolConfig: {
          tools,
          toolChoice: { tool: { name: toolName } },
        },
      });
    } catch (error) {
      if (!isUnsupportedToolChoiceError(error)) {
        throw error;
      }

      const jsonInstruction = {
        text: `You MUST call the "${toolName}" tool or reply ONLY with a single valid JSON object matching this JSON Schema: ${JSON.stringify(schema)}`,
      };
      try {
        result = await this.converse(input.modelId, {
          system: [...system, jsonInstruction],
          messages,
          maxTokens: input.maxTokens,
          temperature: input.temperature,
          timeoutMs: input.timeoutMs,
          toolConfig: {
            tools,
            toolChoice: { auto: {} },
          },
        });
      } catch (autoError) {
        if (!isUnsupportedToolChoiceError(autoError)) {
          throw autoError;
        }
        result = await this.converse(input.modelId, {
          system: [
            ...system,
            {
              text: `Reply ONLY with a single valid JSON object matching this JSON Schema (no markdown fences or commentary): ${JSON.stringify(schema)}`,
            },
          ],
          messages,
          maxTokens: input.maxTokens,
          temperature: input.temperature,
          timeoutMs: input.timeoutMs,
        });
      }
    }

    const matchingCall =
      result.toolCalls.find((call) => call.name === toolName) ?? result.toolCalls[0];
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

    const raw = await this.requestJsonEndpoint(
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
    const hasTools = Boolean(
      input.tools && input.tools.length > 0 && input.toolChoice !== "none",
    );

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
        const fn =
          tc.function && typeof tc.function === "object"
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

    let result: ParsedConverseResult;
    try {
      result = await this.converse(input.modelId, {
        system,
        messages,
        maxTokens: input.maxTokens,
        temperature: input.temperature,
        timeoutMs: input.timeoutMs,
        toolConfig,
      });
    } catch (error) {
      if (
        toolConfig &&
        toolConfig.toolChoice &&
        !("auto" in (toolConfig.toolChoice as Record<string, unknown>)) &&
        isUnsupportedToolChoiceError(error)
      ) {
        result = await this.converse(input.modelId, {
          system,
          messages,
          maxTokens: input.maxTokens,
          temperature: input.temperature,
          timeoutMs: input.timeoutMs,
          toolConfig: {
            ...toolConfig,
            toolChoice: { auto: {} },
          },
        });
      } else {
        throw error;
      }
    }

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
