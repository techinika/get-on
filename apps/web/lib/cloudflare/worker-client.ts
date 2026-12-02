import { sha256Hex, signWorkerRequest } from "@get-on/site-server";

export function resolveApiWorkerOrigin(env: NodeJS.ProcessEnv = process.env): string {
  const explicit = (env.AI_WORKER_URL || env.API_ORIGIN || "")
    .trim()
    .replace(/\/+$/, "");
  if (explicit) return explicit;
  const workerSecret = (env.WORKER_SHARED_SECRET ?? "").trim();
  const appOrigin = (env.APP_ORIGIN || env.NEXT_PUBLIC_SITE_URL || "").trim();
  if (workerSecret && /(?:^|\/\/)(?:www\.)?get-on\.tech(?:\/|$)/i.test(appOrigin)) {
    return "https://api.get-on.tech";
  }
  return "";
}

export function resolveWorkerSecret(env: NodeJS.ProcessEnv = process.env): string {
  return (env.WORKER_SHARED_SECRET ?? "").trim();
}

export function isApiWorkerConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(resolveApiWorkerOrigin(env) && resolveWorkerSecret(env));
}

export type SignedWorkerFetchOptions = {
  method?: string;
  headers?: Record<string, string>;
  body?: string | Uint8Array;
  timeoutMs?: number;
  workerUrl?: string;
  workerSecret?: string;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
};

export async function signedWorkerFetch(
  path: string,
  options: SignedWorkerFetchOptions = {},
): Promise<Response> {
  const env = options.env ?? process.env;
  const baseUrl = (options.workerUrl ?? resolveApiWorkerOrigin(env)).replace(/\/+$/, "");
  const secret = (options.workerSecret ?? resolveWorkerSecret(env)).trim();
  if (!baseUrl || !secret) {
    throw new Error("WORKER_NOT_CONFIGURED");
  }

  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const targetUrl = `${baseUrl}${normalizedPath}`;
  const host = new URL(targetUrl).host;
  const ts = String(Date.now());
  const ip = "";
  const rawBody = options.body ?? "";
  const bodyHash = await sha256Hex(rawBody);
  const sig = await signWorkerRequest(secret, { ts, host, ip, bodyHash });

  const fetchImpl = options.fetchImpl ?? fetch;
  const headers: Record<string, string> = {
    ...(options.headers ?? {}),
    "x-gs-host": host,
    "x-gs-ip": ip,
    "x-gs-ts": ts,
    "x-gs-sig": sig,
  };

  let fetchBody: BodyInit | undefined;
  if (typeof options.body === "string") {
    fetchBody = options.body;
  } else if (options.body instanceof Uint8Array) {
    const copy = new Uint8Array(options.body.byteLength);
    copy.set(options.body);
    fetchBody = copy.buffer;
  }

  return fetchImpl(targetUrl, {
    method: options.method ?? "GET",
    headers,
    ...(fetchBody !== undefined ? { body: fetchBody } : {}),
    ...(options.timeoutMs ? { signal: AbortSignal.timeout(options.timeoutMs) } : {}),
  });
}
