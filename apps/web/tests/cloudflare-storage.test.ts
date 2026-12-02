import { afterEach, describe, expect, it, vi } from "vitest";
import { sha256Hex, verifyWorkerRequest } from "@get-on/site-server";
import {
  deleteR2Objects,
  getKvJson,
  getR2Object,
  listKvKeys,
  putKvJson,
  putR2Object,
} from "@/lib/cloudflare/storage";
import { verifyTurnstile } from "@/lib/security/turnstile";

describe("cloudflare storage and turnstile worker client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("signs binary R2 PUT and GET/DELETE requests using api-worker HMAC", async () => {
    const secret = "storage-secret-xyz";
    const sampleBytes = new Uint8Array([10, 20, 30, 40]);

    const putFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const ok = await verifyWorkerRequest(secret, {
        ts: headers["x-gs-ts"]!,
        host: headers["x-gs-host"]!,
        ip: headers["x-gs-ip"] ?? "",
        bodyHash: await sha256Hex(new Uint8Array(init?.body as ArrayBuffer)),
        sig: headers["x-gs-sig"]!,
      });
      expect(ok).toBe(true);
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    await putR2Object("media/p1/test.webp", sampleBytes, "image/webp", {
      workerUrl: "https://api.get-on.tech",
      workerSecret: secret,
      fetchImpl: putFetch as typeof globalThis.fetch,
    });
    expect(putFetch).toHaveBeenCalledTimes(1);

    const getFetch = vi.fn(async () =>
      new Response(sampleBytes, {
        status: 200,
        headers: { "content-type": "image/webp" },
      }),
    );
    const loaded = await getR2Object("media/p1/test.webp", {
      workerUrl: "https://api.get-on.tech",
      workerSecret: secret,
      fetchImpl: getFetch as typeof globalThis.fetch,
    });
    expect(loaded?.contentType).toBe("image/webp");
    expect(loaded?.bytes).toEqual(sampleBytes);

    const delFetch = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    await deleteR2Objects(["media/p1/test.webp"], {
      workerUrl: "https://api.get-on.tech",
      workerSecret: secret,
      fetchImpl: delFetch as typeof globalThis.fetch,
    });
    expect(delFetch).toHaveBeenCalledTimes(1);
  });

  it("reads, writes, and lists KV keys via api-worker", async () => {
    const secret = "kv-secret-xyz";
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/kv/keys")) {
        return new Response(
          JSON.stringify({ ok: true, keys: ["host:a.get-on.tech"], cursor: null }),
          { status: 200 },
        );
      }
      if (!init?.method || init.method === "GET") {
        return new Response(JSON.stringify({ ok: true, value: { siteId: "s1" } }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    await putKvJson(
      "host:a.get-on.tech",
      { siteId: "s1" },
      { workerUrl: "https://api.get-on.tech", workerSecret: secret, fetchImpl: fetchMock as typeof globalThis.fetch },
    );
    const val = await getKvJson<{ siteId: string }>("host:a.get-on.tech", {
      workerUrl: "https://api.get-on.tech",
      workerSecret: secret,
      fetchImpl: fetchMock as typeof globalThis.fetch,
    });
    const list = await listKvKeys("host:", null, 100, {
      workerUrl: "https://api.get-on.tech",
      workerSecret: secret,
      fetchImpl: fetchMock as typeof globalThis.fetch,
    });

    expect(val).toEqual({ siteId: "s1" });
    expect(list).toEqual({ keys: ["host:a.get-on.tech"], cursor: null });
  });

  it("routes Turnstile verification through api-worker when configured", async () => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_ENABLED", "true");
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "site-key-1");
    vi.stubEnv("AI_WORKER_URL", "https://api.get-on.tech");
    vi.stubEnv("WORKER_SHARED_SECRET", "turnstile-worker-secret");

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe("https://api.get-on.tech/turnstile/verify");
      expect(JSON.parse(String(init?.body))).toMatchObject({
        token: "visitor-token",
        ip: "198.51.100.1",
      });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      verifyTurnstile("visitor-token", { ip: "198.51.100.1" }),
    ).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("throws WORKER_ENDPOINT_NOT_FOUND on worker 404 NOT_FOUND but returns null on KEY_NOT_FOUND", async () => {
    const missingKeyFetch = vi.fn(async () =>
      new Response(JSON.stringify({ ok: false, error: "KEY_NOT_FOUND" }), {
        status: 404,
        headers: { "content-type": "application/json" },
      }),
    );
    await expect(
      getKvJson("host:missing.example.com", {
        workerUrl: "https://api.get-on.tech",
        workerSecret: "secret-1",
        fetchImpl: missingKeyFetch as typeof globalThis.fetch,
      }),
    ).resolves.toBeNull();

    const undeployedRouteFetch = vi.fn(async () =>
      new Response(JSON.stringify({ ok: false, error: "NOT_FOUND" }), {
        status: 404,
        headers: { "content-type": "application/json" },
      }),
    );
    await expect(
      getKvJson("host:demo.example.com", {
        workerUrl: "https://api.get-on.tech",
        workerSecret: "secret-1",
        fetchImpl: undeployedRouteFetch as typeof globalThis.fetch,
      }),
    ).rejects.toThrow("WORKER_ENDPOINT_NOT_FOUND");
  });
});
