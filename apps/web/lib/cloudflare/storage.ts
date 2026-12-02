import { isApiWorkerConfigured, signedWorkerFetch } from "./worker-client";

export type WorkerConnectionOptions = {
  workerUrl?: string;
  workerSecret?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

export function hasWorkerCredentials(options?: WorkerConnectionOptions): boolean {
  if (options?.workerUrl && options?.workerSecret) return true;
  return isApiWorkerConfigured();
}

export async function putR2Object(
  key: string,
  bytes: Uint8Array,
  contentType: string,
  options?: WorkerConnectionOptions,
): Promise<void> {
  const response = await signedWorkerFetch(`/storage/object?key=${encodeURIComponent(key)}`, {
    method: "PUT",
    headers: {
      "Content-Type": contentType || "application/octet-stream",
    },
    body: bytes,
    timeoutMs: options?.timeoutMs ?? 20_000,
    workerUrl: options?.workerUrl,
    workerSecret: options?.workerSecret,
    fetchImpl: options?.fetchImpl,
  });
  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    console.error(`[cloudflare-storage] PUT ${key} failed: ${response.status} ${errText.slice(0, 200)}`);
    throw new Error("R2_WRITE_FAILED");
  }
}

export async function getR2Object(
  key: string,
  options?: WorkerConnectionOptions,
): Promise<{ bytes: Uint8Array; contentType: string | null } | null> {
  const response = await signedWorkerFetch(`/storage/object?key=${encodeURIComponent(key)}`, {
    method: "GET",
    timeoutMs: options?.timeoutMs ?? 15_000,
    workerUrl: options?.workerUrl,
    workerSecret: options?.workerSecret,
    fetchImpl: options?.fetchImpl,
  });
  if (response.status === 404) {
    const contentType = response.headers.get("content-type") ?? "";
    if (contentType.includes("application/json")) {
      const errBody = (await response.json().catch(() => null)) as { error?: string } | null;
      if (errBody?.error === "NOT_FOUND") {
        throw new Error("WORKER_ENDPOINT_NOT_FOUND");
      }
    }
    return null;
  }
  if (!response.ok) {
    console.error(`[cloudflare-storage] GET ${key} failed: ${response.status}`);
    throw new Error("R2_READ_FAILED");
  }
  const contentType = response.headers.get("content-type");
  const bytes = new Uint8Array(await response.arrayBuffer());
  return { bytes, contentType };
}

export async function deleteR2Objects(
  keys: string[],
  options?: WorkerConnectionOptions,
): Promise<void> {
  const cleaned = keys.map((k) => k.trim()).filter(Boolean);
  if (cleaned.length === 0) return;
  const response = await signedWorkerFetch("/storage/object", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ keys: cleaned }),
    timeoutMs: options?.timeoutMs ?? 15_000,
    workerUrl: options?.workerUrl,
    workerSecret: options?.workerSecret,
    fetchImpl: options?.fetchImpl,
  });
  if (!response.ok && response.status !== 404) {
    console.error(`[cloudflare-storage] DELETE failed: ${response.status}`);
    throw new Error("R2_DELETE_FAILED");
  }
}

export async function getKvJson<T = unknown>(
  key: string,
  options?: WorkerConnectionOptions,
): Promise<T | null> {
  const response = await signedWorkerFetch(`/kv/value?key=${encodeURIComponent(key)}`, {
    method: "GET",
    timeoutMs: options?.timeoutMs ?? 10_000,
    workerUrl: options?.workerUrl,
    workerSecret: options?.workerSecret,
    fetchImpl: options?.fetchImpl,
  });
  if (response.status === 404) {
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;
    if (payload?.error === "NOT_FOUND") {
      throw new Error("WORKER_ENDPOINT_NOT_FOUND");
    }
    return null;
  }
  if (!response.ok) {
    throw new Error("POINTER_READ_FAILED");
  }
  const payload = (await response.json().catch(() => null)) as { ok?: boolean; value?: T } | null;
  return payload?.value ?? null;
}

export async function putKvJson(
  key: string,
  value: unknown,
  options?: WorkerConnectionOptions,
): Promise<void> {
  const response = await signedWorkerFetch(`/kv/value?key=${encodeURIComponent(key)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(value),
    timeoutMs: options?.timeoutMs ?? 10_000,
    workerUrl: options?.workerUrl,
    workerSecret: options?.workerSecret,
    fetchImpl: options?.fetchImpl,
  });
  if (!response.ok) {
    console.error(`[cloudflare-storage] KV PUT ${key} failed: ${response.status}`);
    throw new Error("POINTER_WRITE_FAILED");
  }
}

export async function deleteKvKey(
  key: string,
  options?: WorkerConnectionOptions,
): Promise<void> {
  const response = await signedWorkerFetch(`/kv/value?key=${encodeURIComponent(key)}`, {
    method: "DELETE",
    timeoutMs: options?.timeoutMs ?? 10_000,
    workerUrl: options?.workerUrl,
    workerSecret: options?.workerSecret,
    fetchImpl: options?.fetchImpl,
  });
  if (!response.ok && response.status !== 404) {
    console.error(`[cloudflare-storage] KV DELETE ${key} failed: ${response.status}`);
    throw new Error("POINTER_DELETE_FAILED");
  }
}

export async function listKvKeys(
  prefix: string,
  cursor?: string | null,
  limit = 1000,
  options?: WorkerConnectionOptions,
): Promise<{ keys: string[]; cursor: string | null }> {
  const params = new URLSearchParams({ prefix, limit: String(limit) });
  if (cursor) params.set("cursor", cursor);
  const response = await signedWorkerFetch(`/kv/keys?${params.toString()}`, {
    method: "GET",
    timeoutMs: options?.timeoutMs ?? 10_000,
    workerUrl: options?.workerUrl,
    workerSecret: options?.workerSecret,
    fetchImpl: options?.fetchImpl,
  });
  if (!response.ok) {
    throw new Error("POINTER_LIST_FAILED");
  }
  const payload = (await response.json().catch(() => null)) as {
    ok?: boolean;
    keys?: string[];
    cursor?: string | null;
  } | null;
  return {
    keys: Array.isArray(payload?.keys) ? payload.keys : [],
    cursor: payload?.cursor ?? null,
  };
}
