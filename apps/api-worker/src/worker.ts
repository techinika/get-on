import {
  contentTypeFor,
  fetchCloudflareSiteAnalytics,
  normalizeAnalyticsHostnames,
  resolveAnalyticsDateWindow,
  sha256Hex,
  verifyWorkerRequest,
} from "@get-on/site-server";
import type {
  AiRunOptions,
  ApiWorkerEnv,
  ExecutionContextLike,
  JobMessageBody,
  MessageBatchLike,
  R2BucketLike,
  ScheduledControllerLike,
} from "./env.js";

const DEFAULT_CRON_JOBS = [
  "email.outbox",
  "email.retry",
  "ai.monthly",
  "ai.expire",
  "ai.payloads",
  "domains.verify",
  "domains.poll",
  "domains.health",
  "domains.plan",
  "domains.cleanup",
];

const CRON_JOB_MAP: Record<string, string[]> = {
  "* * * * *": ["site.generate"],
  "*/5 * * * *": ["email.outbox", "email.retry", "domains.verify", "domains.poll", "ai.payloads"],
  "0 * * * *": ["domains.health", "ai.expire"],
  "0 1 * * *": DEFAULT_CRON_JOBS,
};

const MODEL_ID_RE = /^@[a-z0-9_-]+\/[a-z0-9._/-]+$/i;

const SECURITY_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex",
};

function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const aBytes = enc.encode(a);
  const bBytes = enc.encode(b);
  const maxLen = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < maxLen; i += 1) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
}

function jsonResponse(
  status: number,
  body: Record<string, unknown>,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...SECURITY_HEADERS,
      ...extraHeaders,
    },
  });
}

function resolveBearerAuthorized(request: Request, env: ApiWorkerEnv): boolean {
  const secret = (env.CRON_SECRET || env.JOBS_SECRET || "").trim();
  if (!secret) return false;
  const auth = request.headers.get("authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return false;
  const token = auth.slice("Bearer ".length).trim();
  if (!token) return false;
  return constantTimeEqual(secret, token);
}

function jobsForCronExpression(cron: string): string[] {
  return CRON_JOB_MAP[cron.trim()] ?? DEFAULT_CRON_JOBS;
}

function appOriginOf(env: ApiWorkerEnv): string | null {
  const raw = (env.APP_ORIGIN ?? "").trim().replace(/\/+$/, "");
  return raw || null;
}

function cronSecretOf(env: ApiWorkerEnv): string {
  return (env.CRON_SECRET || env.JOBS_SECRET || "").trim();
}

async function verifySignedEdgePayload(
  request: Request,
  rawBody: string | Uint8Array,
  env: ApiWorkerEnv,
  requireConfiguredSecret = false,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const secret = (env.WORKER_SHARED_SECRET ?? "").trim();
  if (!secret) {
    if (requireConfiguredSecret) {
      return { ok: false, status: 503, error: "WORKER_SHARED_SECRET_NOT_CONFIGURED" };
    }
    return { ok: true };
  }
  const host = request.headers.get("x-gs-host") ?? "";
  const ip = request.headers.get("x-gs-ip") ?? "";
  const ts = request.headers.get("x-gs-ts") ?? "";
  const sig = request.headers.get("x-gs-sig") ?? "";
  if (!host || !ts || !sig) {
    return { ok: false, status: 401, error: "missing_worker_signature" };
  }
  const bodyHash = await sha256Hex(rawBody);
  const valid = await verifyWorkerRequest(secret, { ts, host, ip, bodyHash, sig });
  if (!valid) {
    return { ok: false, status: 403, error: "invalid_worker_signature" };
  }
  return { ok: true };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function streamToBytes(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined;
}

const DEFAULT_IMAGE_MODEL = "@cf/black-forest-labs/flux-1-schnell";

function cleanBase64Image(value: string): string {
  return value
    .replace(/^data:image\/[a-z0-9.+-]+;base64,/i, "")
    .replace(/\s+/g, "");
}

function detectImageMimeFromBase64(base64: string): string {
  const sample = base64.slice(0, 32);
  try {
    const bin = atob(sample);
    if (bin.length >= 4) {
      const b0 = bin.charCodeAt(0);
      const b1 = bin.charCodeAt(1);
      const b2 = bin.charCodeAt(2);
      const b3 = bin.charCodeAt(3);
      if (b0 === 0x89 && b1 === 0x50 && b2 === 0x4e && b3 === 0x47) return "image/png";
      if (b0 === 0xff && b1 === 0xd8 && b2 === 0xff) return "image/jpeg";
      if (bin.startsWith("RIFF") && bin.slice(8, 12) === "WEBP") return "image/webp";
      if (bin.startsWith("GIF8")) return "image/gif";
    }
  } catch {
    // Fall back to jpeg when base64 prefix cannot be inspected
  }
  return "image/jpeg";
}

function binaryToBytes(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  if (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((entry) => typeof entry === "number" && entry >= 0 && entry <= 255)
  ) {
    return new Uint8Array(value);
  }
  return null;
}

function extractNormalizedImage(value: unknown): string | null {
  if (typeof value === "string") {
    const cleaned = cleanBase64Image(value);
    return cleaned.length > 0 ? cleaned : null;
  }
  const bytes = binaryToBytes(value);
  if (bytes && bytes.length > 0) {
    return bytesToBase64(bytes);
  }
  return null;
}

async function normalizeModelRunResult(rawResult: unknown): Promise<Record<string, unknown>> {
  if (
    (typeof ReadableStream !== "undefined" && rawResult instanceof ReadableStream) ||
    (rawResult &&
      typeof rawResult === "object" &&
      typeof (rawResult as { getReader?: unknown }).getReader === "function")
  ) {
    const bytes = await streamToBytes(rawResult as ReadableStream<Uint8Array>);
    return { result: { image: bytesToBase64(bytes) } };
  }
  if (typeof Response !== "undefined" && rawResult instanceof Response) {
    const bytes = new Uint8Array(await rawResult.arrayBuffer());
    return { result: { image: bytesToBase64(bytes) } };
  }
  if (typeof Blob !== "undefined" && rawResult instanceof Blob) {
    const bytes = new Uint8Array(await rawResult.arrayBuffer());
    return { result: { image: bytesToBase64(bytes) } };
  }
  const directBytes = binaryToBytes(rawResult);
  if (directBytes) {
    return { result: { image: bytesToBase64(directBytes) } };
  }
  if (rawResult && typeof rawResult === "object") {
    const obj = rawResult as Record<string, unknown>;
    const inner =
      obj.result && typeof obj.result === "object"
        ? (obj.result as Record<string, unknown>)
        : obj;
    const usage =
      inner.usage && typeof inner.usage === "object"
        ? inner.usage
        : obj.usage && typeof obj.usage === "object"
          ? obj.usage
          : undefined;
    const maybeImage = extractNormalizedImage(inner.image ?? obj.image);
    if (maybeImage) {
      return {
        result: {
          ...(inner !== obj ? inner : obj),
          image: maybeImage,
        },
        ...(usage ? { usage } : {}),
      };
    }
    if ("result" in obj) {
      return obj;
    }
    return { result: obj, ...(usage ? { usage } : {}) };
  }
  return { result: { response: String(rawResult ?? "") } };
}

function buildAiRunOptions(
  gatewayIdRaw: unknown,
  metadataRaw: unknown,
  env: ApiWorkerEnv,
): AiRunOptions | undefined {
  const gatewayId =
    typeof gatewayIdRaw === "string" && gatewayIdRaw.trim()
      ? gatewayIdRaw.trim()
      : (env.AI_GATEWAY_ID ?? "").trim();
  if (!gatewayId) return undefined;

  const metadata =
    metadataRaw && typeof metadataRaw === "object" && !Array.isArray(metadataRaw)
      ? Object.fromEntries(
          Object.entries(metadataRaw as Record<string, unknown>)
            .filter(([, v]) => typeof v === "string" && v.length > 0)
            .map(([k, v]) => [k, String(v)]),
        )
      : undefined;

  return {
    gateway: {
      id: gatewayId,
      skipCache: true,
      collectLog: false,
      ...(metadata && Object.keys(metadata).length > 0 ? { metadata } : {}),
    },
  };
}

function mapAiErrorResponse(error: unknown): Response {
  const rec =
    error && typeof error === "object"
      ? (error as { status?: number; code?: string | number; message?: string; name?: string })
      : {};
  const message =
    typeof rec.message === "string" && rec.message
      ? rec.message
      : error instanceof Error
        ? error.message
        : "Workers AI request failed";
  const lower = message.toLowerCase();
  const isRateLimit =
    rec.status === 429 ||
    String(rec.code ?? "") === "3036" ||
    lower.includes("rate limit") ||
    lower.includes("too many requests");
  const isTimeout =
    rec.name === "AbortError" ||
    rec.name === "TimeoutError" ||
    lower.includes("timed out");
  const status = isRateLimit ? 429 : isTimeout ? 504 : rec.status && rec.status >= 400 ? rec.status : 502;
  return jsonResponse(status, {
    errors: [
      {
        code: rec.code ?? (isRateLimit ? 3036 : status),
        message,
      },
    ],
  });
}

function normalizeChatResponse(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object") {
    return { choices: [], usage: {} };
  }
  const obj = raw as Record<string, unknown>;
  if (Array.isArray(obj.choices)) {
    return obj;
  }
  const nested =
    obj.result && typeof obj.result === "object"
      ? (obj.result as Record<string, unknown>)
      : obj;

  const responseVal = nested.response;
  const content =
    typeof responseVal === "string"
      ? responseVal
      : responseVal && typeof responseVal === "object"
        ? JSON.stringify(responseVal)
        : typeof nested.content === "string"
          ? nested.content
          : "";
  const toolCalls = Array.isArray(nested.tool_calls) ? nested.tool_calls : undefined;
  const usage =
    nested.usage && typeof nested.usage === "object" ? nested.usage : obj.usage ?? {};

  return {
    choices: [
      {
        message: {
          role: "assistant",
          content,
          ...(toolCalls ? { tool_calls: toolCalls } : {}),
        },
      },
    ],
    usage,
  };
}

async function handleAiChatCompletions(
  request: Request,
  env: ApiWorkerEnv,
): Promise<Response> {
  if (!env.AI) {
    return jsonResponse(503, {
      errors: [{ code: "AI_BINDING_MISSING", message: "Cloudflare Workers AI binding is not configured." }],
    });
  }
  const rawBody = await request.text();
  const verified = await verifySignedEdgePayload(request, rawBody, env, true);
  if (!verified.ok) {
    return jsonResponse(verified.status, {
      errors: [{ code: verified.status, message: verified.error }],
    });
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return jsonResponse(400, { errors: [{ code: 400, message: "Invalid JSON body." }] });
  }

  const model = typeof parsed.model === "string" ? parsed.model.trim() : "";
  if (!model || !MODEL_ID_RE.test(model)) {
    return jsonResponse(400, { errors: [{ code: 400, message: "Invalid model identifier." }] });
  }

  const inputs: Record<string, unknown> = {
    messages: Array.isArray(parsed.messages) ? parsed.messages : [],
  };
  if (Array.isArray(parsed.tools) && parsed.tools.length > 0) {
    inputs.tools = parsed.tools;
    if (parsed.tool_choice !== undefined) inputs.tool_choice = parsed.tool_choice;
  }
  if (typeof parsed.max_tokens === "number") inputs.max_tokens = parsed.max_tokens;
  if (typeof parsed.temperature === "number") inputs.temperature = parsed.temperature;
  if (parsed.response_format && typeof parsed.response_format === "object") {
    inputs.response_format = parsed.response_format;
  }

  const runOptions = buildAiRunOptions(parsed.gatewayId, parsed.metadata, env);

  try {
    const rawResult = await env.AI.run(model, inputs, runOptions);
    return jsonResponse(200, normalizeChatResponse(rawResult));
  } catch (error) {
    return mapAiErrorResponse(error);
  }
}

async function handleAiModelRun(
  request: Request,
  env: ApiWorkerEnv,
  modelFromPath?: string,
): Promise<Response> {
  if (!env.AI) {
    return jsonResponse(503, {
      errors: [{ code: "AI_BINDING_MISSING", message: "Cloudflare Workers AI binding is not configured." }],
    });
  }
  const rawBody = await request.text();
  const verified = await verifySignedEdgePayload(request, rawBody, env, true);
  if (!verified.ok) {
    return jsonResponse(verified.status, {
      errors: [{ code: verified.status, message: verified.error }],
    });
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return jsonResponse(400, { errors: [{ code: 400, message: "Invalid JSON body." }] });
  }

  const model = (
    (typeof parsed.model === "string" ? parsed.model : modelFromPath) ?? ""
  ).trim();
  if (!model || !MODEL_ID_RE.test(model)) {
    return jsonResponse(400, { errors: [{ code: 400, message: "Invalid model identifier." }] });
  }

  const inputs =
    parsed.inputs && typeof parsed.inputs === "object" && !Array.isArray(parsed.inputs)
      ? (parsed.inputs as Record<string, unknown>)
      : Object.fromEntries(
          Object.entries(parsed).filter(
            ([key]) => key !== "model" && key !== "gatewayId" && key !== "metadata",
          ),
        );

  const runOptions = buildAiRunOptions(parsed.gatewayId, parsed.metadata, env);

  try {
    const rawResult = await env.AI.run(model, inputs, runOptions);
    return jsonResponse(200, await normalizeModelRunResult(rawResult));
  } catch (error) {
    return mapAiErrorResponse(error);
  }
}

async function handleAiImageGenerate(
  request: Request,
  env: ApiWorkerEnv,
): Promise<Response> {
  if (!env.AI) {
    return jsonResponse(503, {
      errors: [{ code: "AI_BINDING_MISSING", message: "Cloudflare Workers AI binding is not configured." }],
    });
  }
  const rawBody = await request.text();
  const verified = await verifySignedEdgePayload(request, rawBody, env, true);
  if (!verified.ok) {
    return jsonResponse(verified.status, {
      errors: [{ code: verified.status, message: verified.error }],
    });
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return jsonResponse(400, { errors: [{ code: 400, message: "Invalid JSON body." }] });
  }

  const rawModel = typeof parsed.model === "string" ? parsed.model.trim() : "";
  const model = rawModel || DEFAULT_IMAGE_MODEL;
  if (!MODEL_ID_RE.test(model)) {
    return jsonResponse(400, { errors: [{ code: 400, message: "Invalid model identifier." }] });
  }

  const rawInputs =
    parsed.inputs && typeof parsed.inputs === "object" && !Array.isArray(parsed.inputs)
      ? (parsed.inputs as Record<string, unknown>)
      : parsed;
  const prompt = typeof rawInputs.prompt === "string" ? rawInputs.prompt.trim() : "";
  if (!prompt || prompt.length > 4000) {
    return jsonResponse(400, {
      errors: [{ code: 400, message: "A valid image prompt (1-4000 chars) is required." }],
    });
  }

  const isFlux = model.toLowerCase().includes("flux");
  const inputs: Record<string, unknown> = { prompt };
  const stepsVal =
    typeof rawInputs.steps === "number" && Number.isFinite(rawInputs.steps)
      ? Math.max(1, Math.min(20, Math.round(rawInputs.steps)))
      : undefined;
  const numStepsVal =
    typeof rawInputs.num_steps === "number" && Number.isFinite(rawInputs.num_steps)
      ? Math.max(1, Math.min(20, Math.round(rawInputs.num_steps)))
      : stepsVal;

  if (isFlux) {
    if (stepsVal !== undefined) {
      inputs.steps = Math.min(8, stepsVal);
    }
  } else {
    if (numStepsVal !== undefined) inputs.num_steps = numStepsVal;
    if (typeof rawInputs.width === "number" && Number.isFinite(rawInputs.width)) {
      inputs.width = Math.max(256, Math.min(2048, Math.round(rawInputs.width)));
    }
    if (typeof rawInputs.height === "number" && Number.isFinite(rawInputs.height)) {
      inputs.height = Math.max(256, Math.min(2048, Math.round(rawInputs.height)));
    }
  }

  const runOptions = buildAiRunOptions(parsed.gatewayId, parsed.metadata, env);

  try {
    const rawResult = await env.AI.run(model, inputs, runOptions);
    if (typeof rawResult === "string") {
      const cleaned = cleanBase64Image(rawResult);
      if (!cleaned) {
        return jsonResponse(502, {
          errors: [{ code: "AI_BAD_RESULT", message: "Image model returned empty output." }],
        });
      }
      return jsonResponse(200, {
        result: { image: cleaned },
        mime: detectImageMimeFromBase64(cleaned),
        model,
      });
    }

    const normalized = await normalizeModelRunResult(rawResult);
    const resultObj =
      normalized.result && typeof normalized.result === "object"
        ? (normalized.result as Record<string, unknown>)
        : {};
    const image = extractNormalizedImage(resultObj.image);
    if (!image) {
      return jsonResponse(502, {
        errors: [{ code: "AI_BAD_RESULT", message: "Image model returned empty output." }],
      });
    }
    return jsonResponse(200, {
      result: { image },
      mime: detectImageMimeFromBase64(image),
      model,
      ...(normalized.usage && typeof normalized.usage === "object"
        ? { usage: normalized.usage }
        : resultObj.usage && typeof resultObj.usage === "object"
          ? { usage: resultObj.usage }
          : {}),
    });
  } catch (error) {
    return mapAiErrorResponse(error);
  }
}

async function relaySignedPost(
  request: Request,
  upstreamPath: string,
  env: ApiWorkerEnv,
): Promise<Response> {
  const appOrigin = appOriginOf(env);
  if (!appOrigin) {
    return jsonResponse(503, { ok: false, error: "APP_ORIGIN_NOT_CONFIGURED" });
  }

  const rawBody = await request.text();
  const verified = await verifySignedEdgePayload(request, rawBody, env);
  if (!verified.ok) {
    return jsonResponse(verified.status, { ok: false, error: verified.error });
  }

  const forwardHeaders = new Headers();
  for (const name of [
    "content-type",
    "x-gs-host",
    "x-gs-ip",
    "x-gs-ua",
    "x-gs-ts",
    "x-gs-sig",
  ]) {
    const value = request.headers.get(name);
    if (value !== null) {
      forwardHeaders.set(name, value);
    }
  }

  try {
    const upstream = await fetch(`${appOrigin}${upstreamPath}`, {
      method: "POST",
      headers: forwardHeaders,
      body: rawBody,
    });
    const text = await upstream.text();
    const contentType = upstream.headers.get("content-type");
    return new Response(text, {
      status: upstream.status,
      headers: {
        ...(contentType ? { "Content-Type": contentType } : {}),
        ...SECURITY_HEADERS,
      },
    });
  } catch {
    return jsonResponse(503, { ok: false, error: "UPSTREAM_UNAVAILABLE" });
  }
}

async function relayWebhookPost(
  request: Request,
  upstreamPath: string,
  env: ApiWorkerEnv,
): Promise<Response> {
  const appOrigin = appOriginOf(env);
  if (!appOrigin) {
    return jsonResponse(503, { ok: false, error: "APP_ORIGIN_NOT_CONFIGURED" });
  }

  const rawBody = await request.text();
  const forwardHeaders = new Headers();
  for (const [key, value] of request.headers.entries()) {
    const lower = key.toLowerCase();
    if (
      lower === "content-type" ||
      lower.startsWith("x-amz-sns-") ||
      lower === "user-agent"
    ) {
      forwardHeaders.set(key, value);
    }
  }

  try {
    const upstream = await fetch(`${appOrigin}${upstreamPath}`, {
      method: "POST",
      headers: forwardHeaders,
      body: rawBody,
    });
    const text = await upstream.text();
    const contentType = upstream.headers.get("content-type");
    return new Response(text, {
      status: upstream.status,
      headers: {
        ...(contentType ? { "Content-Type": contentType } : {}),
        ...SECURITY_HEADERS,
      },
    });
  } catch {
    return jsonResponse(503, { ok: false, error: "UPSTREAM_UNAVAILABLE" });
  }
}

async function handleAnalyticsSite(
  request: Request,
  env: ApiWorkerEnv,
): Promise<Response> {
  const rawBody = await request.text();
  const verified = await verifySignedEdgePayload(request, rawBody, env, true);
  if (!verified.ok) {
    return jsonResponse(verified.status, {
      ok: false,
      error: verified.error,
    });
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return jsonResponse(400, { ok: false, error: "INVALID_JSON" });
  }

  const hostnames = normalizeAnalyticsHostnames(
    Array.isArray(parsed.hostnames)
      ? parsed.hostnames.filter((v): v is string => typeof v === "string")
      : [],
  );
  if (hostnames.length === 0) {
    return jsonResponse(400, { ok: false, error: "NO_HOSTNAMES" });
  }

  const apiToken = (
    env.CLOUDFLARE_ANALYTICS_API_TOKEN ||
    env.CLOUDFLARE_API_TOKEN ||
    ""
  ).trim();
  if (!apiToken) {
    return jsonResponse(503, { ok: false, error: "ANALYTICS_NOT_CONFIGURED" });
  }

  const resolvedWindow = resolveAnalyticsDateWindow({
    range: typeof parsed.range === "string" ? parsed.range : undefined,
    from: typeof parsed.from === "string" ? parsed.from : undefined,
    to: typeof parsed.to === "string" ? parsed.to : undefined,
  });
  if (!resolvedWindow.ok) {
    return jsonResponse(400, {
      ok: false,
      error: resolvedWindow.errorCode,
      message: resolvedWindow.errorMessage,
    });
  }

  const zoneId =
    typeof parsed.zoneId === "string" && parsed.zoneId.trim()
      ? parsed.zoneId.trim()
      : (env.CLOUDFLARE_ZONE_ID || env.CF_SAAS_ZONE_ID || "").trim() || undefined;
  const rootDomain =
    typeof parsed.rootDomain === "string" && parsed.rootDomain.trim()
      ? parsed.rootDomain.trim()
      : (env.ROOT_DOMAIN ?? "get-on.tech").trim();

  const analytics = await fetchCloudflareSiteAnalytics({
    apiToken,
    hostnames,
    range: resolvedWindow.range,
    ...(resolvedWindow.range === "custom"
      ? { from: resolvedWindow.from, to: resolvedWindow.to }
      : {}),
    zoneId,
    rootDomain,
  });

  if (!analytics.ok) {
    const status =
      analytics.errorCode === "INVALID_DATE_RANGE"
        ? 400
        : analytics.errorCode === "CLOUDFLARE_UNAUTHORIZED"
          ? 403
          : analytics.errorCode === "ANALYTICS_NOT_CONFIGURED" ||
              analytics.errorCode === "ZONE_NOT_CONFIGURED"
            ? 503
            : 502;
    return jsonResponse(status, {
      ok: false,
      error: analytics.errorCode ?? "CLOUDFLARE_GRAPHQL_ERROR",
      message: analytics.errorMessage,
    });
  }

  return jsonResponse(200, analytics as unknown as Record<string, unknown>);
}

const EMAIL_FROM_BY_STREAM: Record<string, string> = {
  transactional: "no-reply@mail.get-on.tech",
  billing: "billing@mail.get-on.tech",
  marketing: "no-reply@mail.get-on.tech",
};

function emailFromAddress(env: ApiWorkerEnv, stream: string, fromName?: string): string {
  const base =
    stream === "billing" && env.EMAIL_FROM_BILLING?.trim()
      ? env.EMAIL_FROM_BILLING.trim()
      : stream === "marketing" && env.EMAIL_FROM_MARKETING?.trim()
        ? env.EMAIL_FROM_MARKETING.trim()
        : stream === "transactional" && env.EMAIL_FROM_TRANSACTIONAL?.trim()
          ? env.EMAIL_FROM_TRANSACTIONAL.trim()
          : (EMAIL_FROM_BY_STREAM[stream] ?? EMAIL_FROM_BY_STREAM.transactional);
  const cleanName = (fromName ?? "")
    .replace(/[\r\n\u0000-\u001F\u007F<>"\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80)
    .trim();
  if (!cleanName) return base;
  const display = /[,.;:@()[\]]/.test(cleanName) ? `"${cleanName}"` : cleanName;
  return `${display} <${base}>`;
}

async function deliverEmailPayload(
  env: ApiWorkerEnv,
  payload: Record<string, unknown>,
): Promise<{ ok: boolean; status: number; id?: string; error?: string; retryable?: boolean }> {
  const to = typeof payload.to === "string" ? payload.to.trim() : "";
  const subject = typeof payload.subject === "string" ? payload.subject.trim() : "";
  const html = typeof payload.html === "string" ? payload.html : "";
  const text = typeof payload.text === "string" ? payload.text : "";
  const rawFromName = typeof payload.fromName === "string" ? payload.fromName : "";
  const cleanFromName = rawFromName
    .replace(/[\r\n\u0000-\u001F\u007F<>"\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80)
    .trim();
  const kind = typeof payload.kind === "string" && payload.kind.trim() ? payload.kind.trim() : "transactional";
  const stream =
    typeof payload.stream === "string" && payload.stream in EMAIL_FROM_BY_STREAM
      ? payload.stream
      : kind.startsWith("billing_")
        ? "billing"
        : "transactional";
  const replyTo = typeof payload.replyTo === "string" && payload.replyTo.trim()
    ? payload.replyTo.trim()
    : "team@get-on.tech";

  if (!to || !subject || (!html && !text)) {
    return { ok: false, status: 400, error: "INVALID_EMAIL_PAYLOAD", retryable: false };
  }

  const resendKey = (env.RESEND_API_KEY ?? "").trim();
  if (resendKey) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: emailFromAddress(env, stream, cleanFromName),
          to,
          subject,
          html: html || `<pre>${text}</pre>`,
          text: text || subject,
          reply_to: replyTo,
          tags: [
            { name: "kind", value: kind },
            { name: "stream", value: stream },
          ],
        }),
      });
      if (!res.ok) {
        const retryable = res.status === 429 || res.status >= 500;
        const errBody = await res.text().catch(() => "");
        return {
          ok: false,
          status: res.status,
          error: `RESEND_HTTP_${res.status}${errBody ? `: ${errBody.slice(0, 120)}` : ""}`,
          retryable,
        };
      }
      const data = (await res.json().catch(() => null)) as { id?: string } | null;
      return {
        ok: true,
        status: 200,
        id: String(data?.id ?? `worker_resend_${Date.now()}`),
      };
    } catch {
      return { ok: false, status: 503, error: "RESEND_UNREACHABLE", retryable: true };
    }
  }

  const relayUrl = (env.EMAIL_RELAY_URL ?? "").trim();
  if (relayUrl) {
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (env.EMAIL_RELAY_SECRET) {
        headers.Authorization = `Bearer ${env.EMAIL_RELAY_SECRET.trim()}`;
      }
      const res = await fetch(relayUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({
          to,
          subject,
          html,
          text,
          replyTo,
          ...(cleanFromName ? { fromName: cleanFromName } : {}),
          kind,
          stream,
        }),
      });
      if (!res.ok) {
        return {
          ok: false,
          status: res.status,
          error: `RELAY_HTTP_${res.status}`,
          retryable: res.status === 429 || res.status >= 500,
        };
      }
      const data = (await res.json().catch(() => null)) as { id?: string } | null;
      return { ok: true, status: 200, id: String(data?.id ?? `worker_relay_${Date.now()}`) };
    } catch {
      return { ok: false, status: 503, error: "RELAY_UNREACHABLE", retryable: true };
    }
  }

  return { ok: false, status: 503, error: "EMAIL_PROVIDER_NOT_CONFIGURED", retryable: true };
}

async function handleEmailSend(
  request: Request,
  env: ApiWorkerEnv,
  forceAsync = false,
): Promise<Response> {
  const rawBody = await request.text();
  const bearerOk = resolveBearerAuthorized(request, env);
  if (!bearerOk) {
    const verified = await verifySignedEdgePayload(request, rawBody, env, true);
    if (!verified.ok) {
      return jsonResponse(verified.status, { ok: false, error: verified.error });
    }
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return jsonResponse(400, { ok: false, error: "INVALID_JSON" });
  }

  const url = new URL(request.url);
  const wantsAsync = forceAsync || url.searchParams.get("async") === "1" || parsed.async === true;
  if (wantsAsync && env.JOBS_QUEUE) {
    const to = typeof parsed.to === "string" ? parsed.to.trim() : "";
    const subject = typeof parsed.subject === "string" ? parsed.subject.trim() : "";
    const html = typeof parsed.html === "string" ? parsed.html : "";
    const text = typeof parsed.text === "string" ? parsed.text : "";
    if (!to || !subject || (!html && !text)) {
      return jsonResponse(400, { ok: false, error: "INVALID_EMAIL_PAYLOAD", retryable: false });
    }
    await env.JOBS_QUEUE.send({
      job: "email.send",
      payload: parsed,
      enqueuedAt: new Date().toISOString(),
    });
    return jsonResponse(202, { ok: true, queued: true });
  }

  const result = await deliverEmailPayload(env, parsed);
  if (!result.ok) {
    return jsonResponse(result.status, {
      ok: false,
      error: result.error ?? "EMAIL_SEND_FAILED",
      retryable: result.retryable === true,
    });
  }
  return jsonResponse(200, { ok: true, id: result.id });
}

function resolveBucket(env: ApiWorkerEnv): R2BucketLike | null {
  return env.ASSETS_BUCKET ?? env.SITES_BUCKET ?? env.get_on_sites ?? null;
}

function sanitizeStorageKey(raw: string | null | undefined): string | null {
  const key = (raw ?? "").trim().replace(/^\/+/, "");
  if (!key || key.length > 512) return null;
  if (key.includes("..") || key.includes("\\") || key.includes("\0")) return null;
  if (!/^[a-zA-Z0-9._/@-]+$/.test(key)) return null;
  return key;
}

async function handleStorageObject(
  request: Request,
  env: ApiWorkerEnv,
): Promise<Response> {
  const bucket = resolveBucket(env);
  if (!bucket) {
    return jsonResponse(503, { ok: false, error: "STORAGE_NOT_CONFIGURED" });
  }
  const url = new URL(request.url);

  if (request.method === "GET" || request.method === "HEAD") {
    const verified = await verifySignedEdgePayload(request, "", env, true);
    if (!verified.ok) {
      return jsonResponse(verified.status, { ok: false, error: verified.error });
    }
    const key = sanitizeStorageKey(url.searchParams.get("key"));
    if (!key) return jsonResponse(400, { ok: false, error: "INVALID_KEY" });
    const object = await bucket.get(key);
    if (!object) return jsonResponse(404, { ok: false, error: "OBJECT_NOT_FOUND" });
    const contentType = object.httpMetadata?.contentType || contentTypeFor(key);
    const headers: Record<string, string> = {
      "Content-Type": contentType,
      ...SECURITY_HEADERS,
    };
    if (object.httpEtag || object.etag) {
      headers.ETag = object.httpEtag ?? `"${String(object.etag).replace(/^"|"$/g, "")}"`;
    }
    if (request.method === "HEAD") {
      return new Response(null, { status: 200, headers });
    }
    return new Response(await object.arrayBuffer(), { status: 200, headers });
  }

  if (request.method === "PUT") {
    const key = sanitizeStorageKey(url.searchParams.get("key"));
    if (!key) return jsonResponse(400, { ok: false, error: "INVALID_KEY" });
    const bytes = new Uint8Array(await request.arrayBuffer());
    const verified = await verifySignedEdgePayload(request, bytes, env, true);
    if (!verified.ok) {
      return jsonResponse(verified.status, { ok: false, error: verified.error });
    }
    const contentType =
      request.headers.get("content-type")?.trim() || contentTypeFor(key);
    await bucket.put(key, bytes, {
      httpMetadata: {
        contentType,
        ...(key.startsWith("media/")
          ? { cacheControl: "public, max-age=31536000, immutable" }
          : {}),
      },
    });
    return jsonResponse(200, { ok: true, key, size: bytes.byteLength });
  }

  if (request.method === "DELETE") {
    const rawBody = await request.text();
    const verified = await verifySignedEdgePayload(request, rawBody, env, true);
    if (!verified.ok) {
      return jsonResponse(verified.status, { ok: false, error: verified.error });
    }
    const keys: string[] = [];
    const singleKey = sanitizeStorageKey(url.searchParams.get("key"));
    if (singleKey) keys.push(singleKey);
    if (rawBody.trim()) {
      try {
        const parsed = JSON.parse(rawBody) as { keys?: unknown };
        if (Array.isArray(parsed.keys)) {
          for (const entry of parsed.keys) {
            const clean = sanitizeStorageKey(typeof entry === "string" ? entry : "");
            if (clean) keys.push(clean);
          }
        }
      } catch {
        return jsonResponse(400, { ok: false, error: "INVALID_JSON" });
      }
    }
    if (keys.length === 0) {
      return jsonResponse(400, { ok: false, error: "INVALID_KEY" });
    }
    await bucket.delete(keys.length === 1 ? keys[0]! : keys);
    const edgeCache = (
      globalThis as {
        caches?: {
          default?: {
            delete(req: Request): Promise<boolean>;
          };
        };
      }
    ).caches?.default;
    if (edgeCache && typeof edgeCache.delete === "function") {
      const origins = new Set<string>([url.origin]);
      if (env.API_ORIGIN?.trim()) {
        origins.add(env.API_ORIGIN.trim().replace(/\/+$/, ""));
      }
      await Promise.all(
        keys
          .filter((k) => k.startsWith("media/"))
          .flatMap((k) =>
            [...origins].map((origin) =>
              edgeCache.delete(new Request(`${origin}/${k}`, { method: "GET" })).catch(() => false),
            ),
          ),
      );
    }
    return jsonResponse(200, { ok: true, deleted: keys.length });
  }

  return jsonResponse(405, { ok: false, error: "METHOD_NOT_ALLOWED" }, { Allow: "GET, HEAD, PUT, DELETE" });
}

async function handlePublicMedia(
  request: Request,
  pathname: string,
  env: ApiWorkerEnv,
  ctx?: ExecutionContextLike,
): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return jsonResponse(405, { ok: false, error: "METHOD_NOT_ALLOWED" }, { Allow: "GET, HEAD" });
  }
  const rel = pathname.slice("/media/".length);
  const safeRel = sanitizeStorageKey(rel);
  if (!safeRel) {
    return new Response("Not found", { status: 404, headers: SECURITY_HEADERS });
  }
  const r2Key = `media/${safeRel}`;
  const bucket = resolveBucket(env);

  const globalCaches = (globalThis as { caches?: { default?: { match(req: Request): Promise<Response | undefined>; put(req: Request, res: Response): Promise<void> } } }).caches?.default;
  const cacheKey = new Request(request.url, { method: "GET" });
  if (globalCaches) {
    const hit = await globalCaches.match(cacheKey).catch(() => undefined);
    if (hit) {
      if (request.method === "HEAD") {
        return new Response(null, { status: hit.status, headers: hit.headers });
      }
      return hit;
    }
  }

  if (bucket) {
    const object = await bucket.get(r2Key);
    if (object) {
      const contentType = object.httpMetadata?.contentType || contentTypeFor(safeRel);
      const headers: Record<string, string> = {
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=31536000, immutable",
        "Access-Control-Allow-Origin": "*",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox",
      };
      if (object.httpEtag || object.etag) {
        headers.ETag = object.httpEtag ?? `"${String(object.etag).replace(/^"|"$/g, "")}"`;
      }
      const res = new Response(
        request.method === "HEAD" ? null : await object.arrayBuffer(),
        { status: 200, headers },
      );
      if (globalCaches && request.method === "GET") {
        ctx?.waitUntil(globalCaches.put(cacheKey, res.clone()).catch(() => undefined));
      }
      return res;
    }
  }

  return new Response("Not found", {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

async function handleKvOperation(
  request: Request,
  pathname: string,
  env: ApiWorkerEnv,
): Promise<Response> {
  if (!env.SITES_KV) {
    return jsonResponse(503, { ok: false, error: "KV_NOT_CONFIGURED" });
  }
  const url = new URL(request.url);

  if (pathname === "/kv/keys") {
    if (request.method !== "GET") {
      return jsonResponse(405, { ok: false, error: "METHOD_NOT_ALLOWED" }, { Allow: "GET" });
    }
    const verified = await verifySignedEdgePayload(request, "", env, true);
    if (!verified.ok) {
      return jsonResponse(verified.status, { ok: false, error: verified.error });
    }
    if (typeof env.SITES_KV.list !== "function") {
      return jsonResponse(503, { ok: false, error: "KV_LIST_UNSUPPORTED" });
    }
    const prefix = url.searchParams.get("prefix") ?? undefined;
    const cursor = url.searchParams.get("cursor") ?? undefined;
    const limitRaw = Number(url.searchParams.get("limit") ?? 1000);
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(1000, Math.floor(limitRaw)) : 1000;
    const listed = await env.SITES_KV.list({ prefix, cursor, limit });
    return jsonResponse(200, {
      ok: true,
      keys: listed.keys.map((item) => item.name),
      cursor: listed.list_complete ? null : (listed.cursor ?? null),
    });
  }

  const key = (url.searchParams.get("key") ?? "").trim();
  if (!key || key.length > 512) {
    return jsonResponse(400, { ok: false, error: "INVALID_KEY" });
  }

  if (request.method === "GET") {
    const verified = await verifySignedEdgePayload(request, "", env, true);
    if (!verified.ok) {
      return jsonResponse(verified.status, { ok: false, error: verified.error });
    }
    const value = await env.SITES_KV.get(key, "json");
    if (value === null || value === undefined) {
      return jsonResponse(404, { ok: false, error: "KEY_NOT_FOUND" });
    }
    return jsonResponse(200, { ok: true, key, value });
  }

  if (request.method === "PUT") {
    const rawBody = await request.text();
    const verified = await verifySignedEdgePayload(request, rawBody, env, true);
    if (!verified.ok) {
      return jsonResponse(verified.status, { ok: false, error: verified.error });
    }
    if (typeof env.SITES_KV.put !== "function") {
      return jsonResponse(503, { ok: false, error: "KV_PUT_UNSUPPORTED" });
    }
    await env.SITES_KV.put(key, rawBody);
    return jsonResponse(200, { ok: true, key });
  }

  if (request.method === "DELETE") {
    const rawBody = await request.text();
    const verified = await verifySignedEdgePayload(request, rawBody, env, true);
    if (!verified.ok) {
      return jsonResponse(verified.status, { ok: false, error: verified.error });
    }
    if (typeof env.SITES_KV.delete !== "function") {
      return jsonResponse(503, { ok: false, error: "KV_DELETE_UNSUPPORTED" });
    }
    await env.SITES_KV.delete(key);
    return jsonResponse(200, { ok: true, key });
  }

  return jsonResponse(405, { ok: false, error: "METHOD_NOT_ALLOWED" }, { Allow: "GET, PUT, DELETE" });
}

const TURNSTILE_TEST_SECRETS = new Set([
  "1x0000000000000000000000000000000AA",
  "2x0000000000000000000000000000000AA",
]);

async function handleTurnstileVerify(
  request: Request,
  env: ApiWorkerEnv,
): Promise<Response> {
  const rawBody = await request.text();
  const verified = await verifySignedEdgePayload(request, rawBody, env, true);
  if (!verified.ok) {
    return jsonResponse(verified.status, { ok: false, error: verified.error });
  }

  let parsed: { token?: unknown; ip?: unknown; action?: unknown; hostname?: unknown; secret?: unknown };
  try {
    parsed = JSON.parse(rawBody) as typeof parsed;
  } catch {
    return jsonResponse(400, { ok: false, reason: "failed" });
  }

  const secret =
    (env.TURNSTILE_SECRET_KEY ?? "").trim() ||
    (typeof parsed.secret === "string" ? parsed.secret.trim() : "");
  if (!secret) {
    return jsonResponse(200, { ok: true });
  }
  if (TURNSTILE_TEST_SECRETS.has(secret)) {
    return jsonResponse(200, { ok: true });
  }
  const token = typeof parsed.token === "string" ? parsed.token.trim() : "";
  if (!token) {
    return jsonResponse(200, { ok: false, reason: "missing" });
  }

  const form = new URLSearchParams({ secret, response: token });
  if (typeof parsed.ip === "string" && parsed.ip.trim()) {
    form.set("remoteip", parsed.ip.trim());
  }

  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form,
    });
    if (!res.ok) {
      return jsonResponse(200, { ok: false, reason: "unavailable" });
    }
    const data = (await res.json()) as { success?: boolean; action?: string; hostname?: string };
    if (!data.success) {
      return jsonResponse(200, { ok: false, reason: "failed" });
    }
    if (
      typeof parsed.action === "string" &&
      parsed.action &&
      data.action &&
      data.action !== parsed.action
    ) {
      return jsonResponse(200, { ok: false, reason: "failed" });
    }
    if (
      typeof parsed.hostname === "string" &&
      parsed.hostname &&
      data.hostname &&
      data.hostname !== parsed.hostname
    ) {
      return jsonResponse(200, { ok: false, reason: "failed" });
    }
    return jsonResponse(200, { ok: true });
  } catch {
    return jsonResponse(200, { ok: false, reason: "unavailable" });
  }
}

async function handleDomainsCloudflareProxy(
  request: Request,
  env: ApiWorkerEnv,
): Promise<Response> {
  const rawBody = await request.text();
  const verified = await verifySignedEdgePayload(request, rawBody, env, true);
  if (!verified.ok) {
    return jsonResponse(verified.status, {
      success: false,
      errors: [{ code: verified.status, message: verified.error }],
    });
  }

  let parsed: { path?: unknown; method?: unknown; body?: unknown; zoneId?: unknown; apiToken?: unknown };
  try {
    parsed = JSON.parse(rawBody) as typeof parsed;
  } catch {
    return jsonResponse(400, {
      success: false,
      errors: [{ code: 400, message: "Invalid JSON body." }],
    });
  }

  const rawPath = typeof parsed.path === "string" ? parsed.path.trim() : "";
  const defaultZoneId = (env.CF_SAAS_ZONE_ID || env.CLOUDFLARE_ZONE_ID || "").trim();
  const requestedZoneId =
    typeof parsed.zoneId === "string" && parsed.zoneId.trim()
      ? parsed.zoneId.trim()
      : defaultZoneId;
  if (rawPath.includes("__ZONE__") && !requestedZoneId) {
    return jsonResponse(503, {
      success: false,
      errors: [{ code: 503, message: "DOMAINS_ZONE_NOT_CONFIGURED" }],
    });
  }
  const resolvedPath = rawPath.includes("__ZONE__") && requestedZoneId
    ? rawPath.replace("__ZONE__", encodeURIComponent(requestedZoneId))
    : rawPath;

  if (!/^\/zones\/[a-zA-Z0-9_-]+\/(?:custom_hostnames(?:\/fallback_origin|\/[a-zA-Z0-9_-]+)?|workers\/routes)(?:\?.*)?$/.test(resolvedPath)) {
    return jsonResponse(400, {
      success: false,
      errors: [{ code: 400, message: "Unsupported Cloudflare domain endpoint." }],
    });
  }

  const apiToken = (
    env.CF_API_TOKEN_DOMAINS ||
    (typeof parsed.apiToken === "string" ? parsed.apiToken : "") ||
    env.CLOUDFLARE_API_TOKEN ||
    ""
  ).trim();
  if (!apiToken) {
    return jsonResponse(503, {
      success: false,
      errors: [{ code: 503, message: "DOMAINS_API_TOKEN_NOT_CONFIGURED" }],
    });
  }

  const method =
    typeof parsed.method === "string" &&
    ["GET", "POST", "PATCH", "DELETE"].includes(parsed.method.toUpperCase())
      ? parsed.method.toUpperCase()
      : "GET";
  const forwardBody = typeof parsed.body === "string" ? parsed.body : undefined;

  try {
    const upstream = await fetch(`https://api.cloudflare.com/client/v4${resolvedPath}`, {
      method,
      headers: {
        Authorization: `Bearer ${apiToken}`,
        "Content-Type": "application/json",
      },
      ...(forwardBody !== undefined && method !== "GET" ? { body: forwardBody } : {}),
    });
    const text = await upstream.text();
    const retryAfter = upstream.headers.get("retry-after");
    return new Response(text, {
      status: upstream.status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        ...(retryAfter ? { "Retry-After": retryAfter } : {}),
        ...SECURITY_HEADERS,
      },
    });
  } catch {
    return jsonResponse(502, {
      success: false,
      errors: [{ code: 502, message: "CLOUDFLARE_UPSTREAM_UNREACHABLE" }],
    });
  }
}

async function dispatchJobsToOrigin(
  env: ApiWorkerEnv,
  jobs: string[],
  payload?: Record<string, unknown>,
): Promise<{ status: number; body: string; ok: boolean; retryable: boolean }> {
  const appOrigin = appOriginOf(env);
  const secret = cronSecretOf(env);
  if (!appOrigin || !secret) {
    return {
      status: 503,
      body: JSON.stringify({ ok: false, error: "CRON_UPSTREAM_NOT_CONFIGURED" }),
      ok: false,
      retryable: true,
    };
  }
  try {
    const res = await fetch(`${appOrigin}/api/cron/jobs`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify({
        jobs,
        ...(payload ? { payload } : {}),
      }),
    });
    const body = await res.text();
    let parsedOk: boolean | undefined;
    if (body.trim()) {
      try {
        const parsed = JSON.parse(body) as { ok?: unknown };
        if (parsed && typeof parsed === "object" && typeof parsed.ok === "boolean") {
          parsedOk = parsed.ok;
        }
      } catch {
        // Ignore non-JSON body
      }
    }
    const ok = res.status >= 200 && res.status < 300 && res.status !== 207 && parsedOk !== false;
    const retryable =
      res.status === 207 ||
      res.status === 429 ||
      res.status >= 500 ||
      (parsedOk === false && (res.status < 400 || res.status >= 500));
    return { status: res.status, body, ok, retryable };
  } catch {
    return {
      status: 503,
      body: JSON.stringify({ ok: false, error: "CRON_UPSTREAM_UNREACHABLE" }),
      ok: false,
      retryable: true,
    };
  }
}

export function createApiWorker() {
  return {
    async fetch(
      request: Request,
      env: ApiWorkerEnv,
      ctx?: ExecutionContextLike,
    ): Promise<Response> {
      const url = new URL(request.url);
      const pathname = url.pathname.replace(/\/+$/, "") || "/";

      if (pathname === "/health" || pathname === "/_gs/health") {
        if (request.method !== "GET" && request.method !== "HEAD") {
          return new Response("Method not allowed", {
            status: 405,
            headers: { Allow: "GET, HEAD", ...SECURITY_HEADERS },
          });
        }
        return jsonResponse(200, { ok: true, service: "get-on-api" });
      }

      if (pathname.startsWith("/media/")) {
        return handlePublicMedia(request, pathname, env, ctx);
      }

      if (pathname === "/storage/object") {
        return handleStorageObject(request, env);
      }

      if (pathname === "/kv/value" || pathname === "/kv/keys") {
        return handleKvOperation(request, pathname, env);
      }

      if (pathname === "/turnstile/verify") {
        if (request.method !== "POST") {
          return jsonResponse(405, { ok: false, error: "METHOD_NOT_ALLOWED" }, { Allow: "POST" });
        }
        return handleTurnstileVerify(request, env);
      }

      if (pathname === "/domains/cloudflare") {
        if (request.method !== "POST") {
          return jsonResponse(405, { ok: false, error: "METHOD_NOT_ALLOWED" }, { Allow: "POST" });
        }
        return handleDomainsCloudflareProxy(request, env);
      }

      if (pathname === "/ai/v1/chat/completions") {
        if (request.method !== "POST") {
          return jsonResponse(405, { ok: false, error: "METHOD_NOT_ALLOWED" }, { Allow: "POST" });
        }
        return handleAiChatCompletions(request, env);
      }

      if (pathname === "/ai/images/generate") {
        if (request.method !== "POST") {
          return jsonResponse(405, { ok: false, error: "METHOD_NOT_ALLOWED" }, { Allow: "POST" });
        }
        return handleAiImageGenerate(request, env);
      }

      if (pathname === "/ai/run" || pathname.startsWith("/ai/run/")) {
        if (request.method !== "POST") {
          return jsonResponse(405, { ok: false, error: "METHOD_NOT_ALLOWED" }, { Allow: "POST" });
        }
        const modelFromPath =
          pathname.length > "/ai/run/".length ? pathname.slice("/ai/run/".length) : undefined;
        return handleAiModelRun(request, env, modelFromPath);
      }

      if (pathname.startsWith("/api/public/forms/")) {
        if (request.method !== "POST") {
          return jsonResponse(405, { ok: false, error: "METHOD_NOT_ALLOWED" }, { Allow: "POST" });
        }
        const formId = pathname.slice("/api/public/forms/".length);
        if (!formId || formId.includes("/")) {
          return jsonResponse(404, { ok: false, error: "FORM_NOT_FOUND" });
        }
        return relaySignedPost(request, `/api/public/forms/${encodeURIComponent(formId)}`, env);
      }

      if (pathname === "/api/stats/ingest") {
        if (request.method !== "POST") {
          return jsonResponse(405, { ok: false, error: "METHOD_NOT_ALLOWED" }, { Allow: "POST" });
        }
        return relaySignedPost(request, "/api/stats/ingest", env);
      }

      if (pathname === "/analytics/site") {
        if (request.method !== "POST") {
          return jsonResponse(405, { ok: false, error: "METHOD_NOT_ALLOWED" }, { Allow: "POST" });
        }
        return handleAnalyticsSite(request, env);
      }

      if (pathname === "/email/send") {
        if (request.method !== "POST") {
          return jsonResponse(405, { ok: false, error: "METHOD_NOT_ALLOWED" }, { Allow: "POST" });
        }
        return handleEmailSend(request, env, false);
      }

      if (pathname === "/email/enqueue") {
        if (request.method !== "POST") {
          return jsonResponse(405, { ok: false, error: "METHOD_NOT_ALLOWED" }, { Allow: "POST" });
        }
        return handleEmailSend(request, env, true);
      }

      if (pathname === "/webhooks/resend" || pathname === "/api/webhooks/resend") {
        if (request.method !== "POST") {
          return jsonResponse(405, { ok: false, error: "METHOD_NOT_ALLOWED" }, { Allow: "POST" });
        }
        return relayWebhookPost(request, "/api/webhooks/resend", env);
      }

      if (pathname === "/webhooks/ses" || pathname === "/api/webhooks/ses") {
        if (request.method !== "POST") {
          return jsonResponse(405, { ok: false, error: "METHOD_NOT_ALLOWED" }, { Allow: "POST" });
        }
        return relayWebhookPost(request, "/api/webhooks/ses", env);
      }

      if (
        pathname === "/cron/trigger" ||
        pathname === "/jobs/run" ||
        pathname === "/queues/enqueue"
      ) {
        if (request.method !== "POST") {
          return jsonResponse(405, { ok: false, error: "METHOD_NOT_ALLOWED" }, { Allow: "POST" });
        }
        if (!resolveBearerAuthorized(request, env)) {
          return jsonResponse(401, { ok: false, error: "UNAUTHORIZED" });
        }

        let parsed: { jobs?: unknown; async?: unknown; payload?: unknown; delaySeconds?: unknown } = {};
        try {
          const text = await request.text();
          if (text.trim()) {
            parsed = JSON.parse(text) as typeof parsed;
          }
        } catch {
          return jsonResponse(400, { ok: false, error: "INVALID_JSON" });
        }

        const requestedJobs = Array.isArray(parsed.jobs)
          ? parsed.jobs.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
          : DEFAULT_CRON_JOBS;
        const jobs = requestedJobs.length > 0 ? requestedJobs : DEFAULT_CRON_JOBS;
        const payload =
          parsed.payload && typeof parsed.payload === "object" && !Array.isArray(parsed.payload)
            ? (parsed.payload as Record<string, unknown>)
            : undefined;
        const shouldQueue = parsed.async !== false && Boolean(env.JOBS_QUEUE);

        if (shouldQueue && env.JOBS_QUEUE) {
          const now = new Date().toISOString();
          await env.JOBS_QUEUE.sendBatch(
            jobs.map((job) => ({
              ...(job === "site.generate" && typeof parsed.delaySeconds === "number" ? { delaySeconds: Math.min(900, Math.max(0, Math.round(parsed.delaySeconds))) } : {}),
              body: {
                job,
                ...(payload ? { payload } : {}),
                enqueuedAt: now,
              },
            })),
          );
          return jsonResponse(202, { ok: true, queued: jobs });
        }

        if (jobs.includes("site.generate")) return jsonResponse(503, {ok:false,error:"QUEUE_NOT_CONFIGURED"});
        const result = await dispatchJobsToOrigin(env, jobs, payload);
        return new Response(result.body, {
          status: result.status,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            ...SECURITY_HEADERS,
          },
        });
      }

      return jsonResponse(404, { ok: false, error: "NOT_FOUND" });
    },

    async scheduled(
      controller: ScheduledControllerLike,
      env: ApiWorkerEnv,
      ctx?: ExecutionContextLike,
    ): Promise<void> {
      const jobs = jobsForCronExpression(controller.cron);
      const enqueuedAt = new Date(controller.scheduledTime || Date.now()).toISOString();
      const work = async () => {
        if (env.JOBS_QUEUE) {
          await env.JOBS_QUEUE.sendBatch(
            jobs.map((job) => ({
              body: {
                job,
                cron: controller.cron,
                enqueuedAt,
              },
            })),
          );
          return;
        }
        await dispatchJobsToOrigin(env, jobs, { cron: controller.cron });
      };
      const promise = work();
      if (ctx?.waitUntil) {
        ctx.waitUntil(promise);
      }
      await promise;
    },

    async queue(
      batch: MessageBatchLike<JobMessageBody>,
      env: ApiWorkerEnv,
      _ctx?: ExecutionContextLike,
    ): Promise<void> {
      for (const message of batch.messages) {
        const job = typeof message.body?.job === "string" ? message.body.job.trim() : "";
        if (!job) {
          message.ack();
          continue;
        }
        if (job === "email.send" && message.body?.payload) {
          const sent = await deliverEmailPayload(env, message.body.payload);
          if (sent.ok || !sent.retryable) {
            message.ack();
          } else {
            message.retry();
          }
          continue;
        }
        const result = await dispatchJobsToOrigin(env, [job], message.body?.payload);
        if (result.ok || !result.retryable) {
          message.ack();
        } else {
          message.retry();
        }
      }
    },
  };
}
