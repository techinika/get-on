import { afterEach, describe, expect, it, vi } from "vitest";
import { sha256Hex, signWorkerRequest } from "@get-on/site-server";
import { createApiWorker } from "../src/worker.js";
import type {
  ApiWorkerEnv,
  JobMessageBody,
  MessageBatchLike,
  MessageLike,
  QueueLike,
  ScheduledControllerLike,
} from "../src/env.js";

describe("api-worker", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("responds ok on GET and HEAD /health", async () => {
    const worker = createApiWorker();
    const res = await worker.fetch(new Request("https://api.get-on.tech/health"), {});
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ ok: true, service: "get-on-api" });

    const head = await worker.fetch(
      new Request("https://api.get-on.tech/_gs/health", { method: "HEAD" }),
      {},
    );
    expect(head.status).toBe(200);
  });

  it("rejects unauthorized /cron/trigger requests with 401", async () => {
    const worker = createApiWorker();
    const env: ApiWorkerEnv = { CRON_SECRET: "top-secret" };

    const missingAuth = await worker.fetch(
      new Request("https://api.get-on.tech/cron/trigger", { method: "POST" }),
      env,
    );
    expect(missingAuth.status).toBe(401);

    const wrongAuth = await worker.fetch(
      new Request("https://api.get-on.tech/cron/trigger", {
        method: "POST",
        headers: { authorization: "Bearer wrong-secret" },
      }),
      env,
    );
    expect(wrongAuth.status).toBe(401);
  });

  it("verifies x-gs-sig on /api/public/forms/:formId and relays to APP_ORIGIN", async () => {
    const worker = createApiWorker();
    const secret = "worker-shared-secret";
    const body = "name=Jane&email=jane%40example.com";
    const ts = String(Date.now());
    const host = "mysite.get-on.tech";
    const ip = "203.0.113.5";
    const bodyHash = await sha256Hex(body);
    const sig = await signWorkerRequest(secret, { ts, host, ip, bodyHash });

    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const env: ApiWorkerEnv = {
      APP_ORIGIN: "https://get-on.tech",
      WORKER_SHARED_SECRET: secret,
    };

    const badSigRes = await worker.fetch(
      new Request("https://api.get-on.tech/api/public/forms/contact123", {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          "x-gs-host": host,
          "x-gs-ip": ip,
          "x-gs-ts": ts,
          "x-gs-sig": "invalid-sig",
        },
        body,
      }),
      env,
    );
    expect(badSigRes.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();

    const okRes = await worker.fetch(
      new Request("https://api.get-on.tech/api/public/forms/contact123", {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          "x-gs-host": host,
          "x-gs-ip": ip,
          "x-gs-ts": ts,
          "x-gs-sig": sig,
        },
        body,
      }),
      env,
    );
    expect(okRes.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://get-on.tech/api/public/forms/contact123");
    const forwardedHeaders = new Headers(init.headers);
    expect(forwardedHeaders.get("x-gs-sig")).toBe(sig);
    expect(forwardedHeaders.get("x-gs-host")).toBe(host);
    expect(init.body).toBe(body);
  });

  it("relays /api/stats/ingest and /webhooks/ses to APP_ORIGIN", async () => {
    const worker = createApiWorker();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 202 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const env: ApiWorkerEnv = { APP_ORIGIN: "https://get-on.tech" };

    const statsRes = await worker.fetch(
      new Request("https://api.get-on.tech/api/stats/ingest", {
        method: "POST",
        headers: { "content-type": "application/json", "x-gs-host": "demo.get-on.tech" },
        body: JSON.stringify({ kind: "view", siteId: "s1", path: "/" }),
      }),
      env,
    );
    expect(statsRes.status).toBe(202);
    expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toBe(
      "https://get-on.tech/api/stats/ingest",
    );

    const sesRes = await worker.fetch(
      new Request("https://api.get-on.tech/webhooks/ses", {
        method: "POST",
        headers: {
          "content-type": "text/plain; charset=UTF-8",
          "x-amz-sns-message-type": "Notification",
        },
        body: JSON.stringify({ Type: "Notification", Message: "{}" }),
      }),
      env,
    );
    expect(sesRes.status).toBe(202);
    expect((fetchMock.mock.calls[1] as unknown as [string])[0]).toBe(
      "https://get-on.tech/api/webhooks/ses",
    );
  });

  it("enqueues cron jobs onto JOBS_QUEUE in scheduled() and falls back to HTTP without queue", async () => {
    const worker = createApiWorker();
    const sendBatch = vi.fn(async () => undefined);
    const queue: QueueLike<JobMessageBody> = {
      send: vi.fn(async () => undefined),
      sendBatch,
    };
    const waitUntil = vi.fn();

    await worker.scheduled(
      { cron: "*/5 * * * *", scheduledTime: 1_700_000_000_000 } satisfies ScheduledControllerLike,
      { JOBS_QUEUE: queue },
      { waitUntil },
    );
    expect(sendBatch).toHaveBeenCalledTimes(1);
    const batchArg = (sendBatch.mock.calls[0] as unknown as [Array<{ body: JobMessageBody }>])[0];
    expect(batchArg.map((item) => item.body.job)).toEqual([
      "email.outbox",
      "email.retry",
      "domains.verify",
      "domains.poll",
      "ai.payloads",
    ]);

    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await worker.scheduled(
      { cron: "0 * * * *", scheduledTime: 1_700_000_000_000 } satisfies ScheduledControllerLike,
      { APP_ORIGIN: "https://get-on.tech", CRON_SECRET: "cron-secret" },
      { waitUntil },
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://get-on.tech/api/cron/jobs");
    expect(JSON.parse(String(init.body)).jobs).toEqual(["domains.health", "ai.expire"]);
  });

  it("acks successful queue jobs and retries transient failures", async () => {
    const worker = createApiWorker();
    const okAck = vi.fn();
    const okRetry = vi.fn();
    const failAck = vi.fn();
    const failRetry = vi.fn();

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 503 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const messages: MessageLike<JobMessageBody>[] = [
      {
        id: "m1",
        timestamp: new Date(),
        attempts: 1,
        body: { job: "domains.verify" },
        ack: okAck,
        retry: okRetry,
      },
      {
        id: "m2",
        timestamp: new Date(),
        attempts: 1,
        body: { job: "ai.monthly" },
        ack: failAck,
        retry: failRetry,
      },
    ];

    const batch: MessageBatchLike<JobMessageBody> = {
      queue: "get-on-jobs",
      messages,
      ackAll: vi.fn(),
      retryAll: vi.fn(),
    };

    await worker.queue(batch, {
      APP_ORIGIN: "https://get-on.tech",
      CRON_SECRET: "cron-secret",
    });

    expect(okAck).toHaveBeenCalledTimes(1);
    expect(okRetry).not.toHaveBeenCalled();
    expect(failRetry).toHaveBeenCalledTimes(1);
    expect(failAck).not.toHaveBeenCalled();
  });

  it("requires valid worker signatures on /ai/v1/chat/completions and /ai/run", async () => {
    const worker = createApiWorker();
    const runMock = vi.fn(async () => ({
      response: "Hello from edge AI",
      tool_calls: [{ id: "tc_1", function: { name: "site_info", arguments: "{}" } }],
      usage: { prompt_tokens: 15, completion_tokens: 6 },
    }));

    const missingBinding = await worker.fetch(
      new Request("https://api.get-on.tech/ai/v1/chat/completions", {
        method: "POST",
        body: JSON.stringify({ model: "@cf/meta/llama-3.2-3b-instruct", messages: [] }),
      }),
      { WORKER_SHARED_SECRET: "secret" },
    );
    expect(missingBinding.status).toBe(503);

    const env: ApiWorkerEnv = {
      WORKER_SHARED_SECRET: "ai-worker-secret",
      AI_GATEWAY_ID: "env-gateway",
      AI: { run: runMock },
    };

    const unsignedRes = await worker.fetch(
      new Request("https://api.get-on.tech/ai/v1/chat/completions", {
        method: "POST",
        body: JSON.stringify({ model: "@cf/meta/llama-3.2-3b-instruct", messages: [] }),
      }),
      env,
    );
    expect(unsignedRes.status).toBe(401);

    const payload = JSON.stringify({
      model: "@cf/meta/llama-3.2-3b-instruct",
      messages: [{ role: "user", content: "Hi" }],
      metadata: { team: "team-1" },
    });
    const ts = String(Date.now());
    const host = "api.get-on.tech";
    const bodyHash = await sha256Hex(payload);

    const badSigRes = await worker.fetch(
      new Request("https://api.get-on.tech/ai/v1/chat/completions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-gs-host": host,
          "x-gs-ip": "",
          "x-gs-ts": ts,
          "x-gs-sig": "invalid",
        },
        body: payload,
      }),
      env,
    );
    expect(badSigRes.status).toBe(403);
    expect(runMock).not.toHaveBeenCalled();

    const sig = await signWorkerRequest("ai-worker-secret", { ts, host, ip: "", bodyHash });
    const okRes = await worker.fetch(
      new Request("https://api.get-on.tech/ai/v1/chat/completions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-gs-host": host,
          "x-gs-ip": "",
          "x-gs-ts": ts,
          "x-gs-sig": sig,
        },
        body: payload,
      }),
      env,
    );
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toEqual({
      choices: [
        {
          message: {
            role: "assistant",
            content: "Hello from edge AI",
            tool_calls: [{ id: "tc_1", function: { name: "site_info", arguments: "{}" } }],
          },
        },
      ],
      usage: { prompt_tokens: 15, completion_tokens: 6 },
    });
    expect(runMock).toHaveBeenCalledWith(
      "@cf/meta/llama-3.2-3b-instruct",
      { messages: [{ role: "user", content: "Hi" }] },
      {
        gateway: {
          id: "env-gateway",
          skipCache: true,
          collectLog: false,
          metadata: { team: "team-1" },
        },
      },
    );
  });

  it("omits gateway options when no gateway id exists and base64-encodes binary image streams on /ai/run", async () => {
    const worker = createApiWorker();
    const bytes = new Uint8Array([137, 80, 78, 71]);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    });
    const runMock = vi.fn(async () => stream);
    const secret = "ai-worker-secret-2";
    const env: ApiWorkerEnv = {
      WORKER_SHARED_SECRET: secret,
      AI: { run: runMock },
    };

    const payload = JSON.stringify({
      model: "@cf/black-forest-labs/flux-1-schnell",
      inputs: { prompt: "Bakery storefront", steps: 4 },
    });
    const ts = String(Date.now());
    const host = "api.get-on.tech";
    const bodyHash = await sha256Hex(payload);
    const sig = await signWorkerRequest(secret, { ts, host, ip: "", bodyHash });

    const res = await worker.fetch(
      new Request("https://api.get-on.tech/ai/run", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-gs-host": host,
          "x-gs-ip": "",
          "x-gs-ts": ts,
          "x-gs-sig": sig,
        },
        body: payload,
      }),
      env,
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      result: { image: "iVBORw==" },
    });
    expect(runMock).toHaveBeenCalledWith(
      "@cf/black-forest-labs/flux-1-schnell",
      { prompt: "Bakery storefront", steps: 4 },
      undefined,
    );
  });

  it("handles signed /ai/images/generate requests and normalizes Response, byte array, and data-URI outputs", async () => {
    const worker = createApiWorker();
    const secret = "ai-image-worker-secret";
    const pngBytes = new Uint8Array([137, 80, 78, 71]);
    const runMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(pngBytes, { status: 200 }))
      .mockResolvedValueOnce({ image: "data:image/jpeg;base64,/9j/4AAQ" })
      .mockResolvedValueOnce({ result: { image: [137, 80, 78, 71] } });

    const env: ApiWorkerEnv = {
      WORKER_SHARED_SECRET: secret,
      AI_GATEWAY_ID: "gw-images",
      AI: { run: runMock },
    };

    const unsignedRes = await worker.fetch(
      new Request("https://api.get-on.tech/ai/images/generate", {
        method: "POST",
        body: JSON.stringify({ prompt: "Fresh croissants" }),
      }),
      env,
    );
    expect(unsignedRes.status).toBe(401);

    const signAndPost = async (bodyObj: Record<string, unknown>) => {
      const body = JSON.stringify(bodyObj);
      const ts = String(Date.now());
      const host = "api.get-on.tech";
      const sig = await signWorkerRequest(secret, {
        ts,
        host,
        ip: "",
        bodyHash: await sha256Hex(body),
      });
      return worker.fetch(
        new Request("https://api.get-on.tech/ai/images/generate", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-gs-host": host,
            "x-gs-ip": "",
            "x-gs-ts": ts,
            "x-gs-sig": sig,
          },
          body,
        }),
        env,
      );
    };

    const fluxRes = await signAndPost({
      prompt: "Fresh croissants",
      steps: 4,
      width: 1024,
      height: 1024,
      metadata: { task: "image.generate" },
    });
    expect(fluxRes.status).toBe(200);
    expect(await fluxRes.json()).toEqual({
      result: { image: "iVBORw==" },
      mime: "image/png",
      model: "@cf/black-forest-labs/flux-1-schnell",
    });
    expect(runMock).toHaveBeenNthCalledWith(
      1,
      "@cf/black-forest-labs/flux-1-schnell",
      { prompt: "Fresh croissants", steps: 4 },
      {
        gateway: {
          id: "gw-images",
          skipCache: true,
          collectLog: false,
          metadata: { task: "image.generate" },
        },
      },
    );

    const sdRes = await signAndPost({
      model: "@cf/stabilityai/stable-diffusion-xl-base-1.0",
      prompt: "Minimalist studio",
      steps: 12,
      width: 768,
      height: 768,
    });
    expect(sdRes.status).toBe(200);
    expect(await sdRes.json()).toEqual({
      result: { image: "/9j/4AAQ" },
      mime: "image/jpeg",
      model: "@cf/stabilityai/stable-diffusion-xl-base-1.0",
    });
    expect(runMock).toHaveBeenNthCalledWith(
      2,
      "@cf/stabilityai/stable-diffusion-xl-base-1.0",
      { prompt: "Minimalist studio", num_steps: 12, width: 768, height: 768 },
      {
        gateway: {
          id: "gw-images",
          skipCache: true,
          collectLog: false,
        },
      },
    );

    const arrayBytesRes = await signAndPost({
      prompt: "Coffee bar",
      steps: 4,
    });
    expect(arrayBytesRes.status).toBe(200);
    expect(await arrayBytesRes.json()).toEqual({
      result: { image: "iVBORw==" },
      mime: "image/png",
      model: "@cf/black-forest-labs/flux-1-schnell",
    });
  });

  it("serves signed /analytics/site queries from Cloudflare GraphQL Analytics", async () => {
    const worker = createApiWorker();
    const secret = "analytics-worker-secret";
    const env: ApiWorkerEnv = {
      WORKER_SHARED_SECRET: secret,
      CLOUDFLARE_ANALYTICS_API_TOKEN: "cf-analytics-token",
      ROOT_DOMAIN: "get-on.tech",
    };

    const unsigned = await worker.fetch(
      new Request("https://api.get-on.tech/analytics/site", {
        method: "POST",
        body: JSON.stringify({ hostnames: ["rosebakery.get-on.tech"], range: "7d" }),
      }),
      env,
    );
    expect(unsigned.status).toBe(401);

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/client/v4/zones?")) {
        return new Response(
          JSON.stringify({ success: true, result: [{ id: "zone-auto-123" }] }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("/client/v4/graphql")) {
        const body = JSON.parse(String(init?.body)) as {
          variables: { zoneTag: string; filter: { clientRequestHTTPHost_in: string[] } };
        };
        expect(body.variables.zoneTag).toBe("zone-auto-123");
        expect(body.variables.filter.clientRequestHTTPHost_in).toEqual([
          "rosebakery.get-on.tech",
          "rosebakery.com",
        ]);
        const today = new Date().toISOString().slice(0, 10);
        return new Response(
          JSON.stringify({
            data: {
              viewer: {
                zones: [
                  {
                    daily: [
                      { count: 14, sum: { visits: 9 }, dimensions: { date: today } },
                    ],
                    countries: [
                      { count: 10, sum: { visits: 6 }, dimensions: { clientCountryName: "KE" } },
                      { count: 4, sum: { visits: 3 }, dimensions: { clientCountryName: "US" } },
                    ],
                    referrers: [
                      { count: 6, sum: { visits: 4 }, dimensions: { clientRefererHost: "" } },
                      { count: 5, sum: { visits: 3 }, dimensions: { clientRefererHost: "www.google.com" } },
                      { count: 3, sum: { visits: 2 }, dimensions: { clientRefererHost: "t.co" } },
                    ],
                    pages: [
                      { count: 11, sum: { visits: 7 }, dimensions: { clientRequestPath: "/" } },
                      { count: 2, sum: { visits: 2 }, dimensions: { clientRequestPath: "/_gs/stats" } },
                      { count: 3, sum: { visits: 2 }, dimensions: { clientRequestPath: "/menu" } },
                    ],
                    devices: [
                      { count: 9, sum: { visits: 6 }, dimensions: { clientDeviceType: "mobile" } },
                      { count: 5, sum: { visits: 3 }, dimensions: { clientDeviceType: "desktop" } },
                    ],
                  },
                ],
              },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("Not found", { status: 404 });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const body = JSON.stringify({
      hostnames: ["rosebakery.get-on.tech", "rosebakery.com"],
      range: "7d",
    });
    const ts = String(Date.now());
    const host = "api.get-on.tech";
    const sig = await signWorkerRequest(secret, {
      ts,
      host,
      ip: "",
      bodyHash: await sha256Hex(body),
    });

    const res = await worker.fetch(
      new Request("https://api.get-on.tech/analytics/site", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-gs-host": host,
          "x-gs-ip": "",
          "x-gs-ts": ts,
          "x-gs-sig": sig,
        },
        body,
      }),
      env,
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      visitors: number;
      views: number;
      countries: Array<{ code: string; name: string; visitors: number }>;
      referrers: Array<{ source: string; visitors: number }>;
      pages: Array<{ path: string }>;
      devices: Array<{ device: string }>;
    };
    expect(json.ok).toBe(true);
    expect(json.visitors).toBe(9);
    expect(json.views).toBe(14);
    expect(json.countries[0]).toMatchObject({ code: "KE", name: "Kenya", visitors: 6 });
    expect(json.referrers.map((r) => r.source)).toEqual(["Direct", "google.com", "x.com"]);
    expect(json.pages.map((p) => p.path)).toEqual(["/", "/menu"]);
    expect(json.devices.map((d) => d.device)).toEqual(["Mobile", "Desktop"]);
  });

  it("omits tool_choice on /ai/v1/chat/completions when tools array is empty or missing", async () => {
    const worker = createApiWorker();
    const secret = "ai-tool-choice-secret";
    const runMock = vi.fn(async () => ({
      response: "Plain answer",
      usage: { prompt_tokens: 10, completion_tokens: 4 },
    }));
    const env: ApiWorkerEnv = {
      WORKER_SHARED_SECRET: secret,
      AI: { run: runMock },
    };

    const body = JSON.stringify({
      model: "@cf/meta/llama-3.2-3b-instruct",
      messages: [{ role: "user", content: "Continue" }],
      tools: [],
      tool_choice: "none",
    });
    const ts = String(Date.now());
    const host = "api.get-on.tech";
    const sig = await signWorkerRequest(secret, {
      ts,
      host,
      ip: "",
      bodyHash: await sha256Hex(body),
    });

    const res = await worker.fetch(
      new Request("https://api.get-on.tech/ai/v1/chat/completions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-gs-host": host,
          "x-gs-ip": "",
          "x-gs-ts": ts,
          "x-gs-sig": sig,
        },
        body,
      }),
      env,
    );
    expect(res.status).toBe(200);
    expect(runMock).toHaveBeenCalledWith(
      "@cf/meta/llama-3.2-3b-instruct",
      { messages: [{ role: "user", content: "Continue" }] },
      undefined,
    );
  });

  it("validates custom date ranges on /analytics/site", async () => {
    const worker = createApiWorker();
    const secret = "analytics-date-secret";
    const env: ApiWorkerEnv = {
      WORKER_SHARED_SECRET: secret,
      CLOUDFLARE_ANALYTICS_API_TOKEN: "cf-analytics-token",
    };

    const body = JSON.stringify({
      hostnames: ["rosebakery.get-on.tech"],
      range: "custom",
      from: "2026-11-25",
      to: "2026-11-10",
    });
    const ts = String(Date.now());
    const host = "api.get-on.tech";
    const sig = await signWorkerRequest(secret, {
      ts,
      host,
      ip: "",
      bodyHash: await sha256Hex(body),
    });

    const res = await worker.fetch(
      new Request("https://api.get-on.tech/analytics/site", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-gs-host": host,
          "x-gs-ip": "",
          "x-gs-ts": ts,
          "x-gs-sig": sig,
        },
        body,
      }),
      env,
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ ok: false, error: "INVALID_DATE_RANGE" });
  });

  it("handles signed /storage/object CRUD and public cached /media/* routes", async () => {
    const worker = createApiWorker();
    const secret = "storage-worker-secret";
    const store = new Map<string, { body: Uint8Array; contentType?: string }>();
    const env: ApiWorkerEnv = {
      WORKER_SHARED_SECRET: secret,
      APP_ORIGIN: "https://get-on.tech",
      SITES_BUCKET: {
        async get(key: string) {
          const entry = store.get(key);
          if (!entry) return null;
          return {
            body: new ReadableStream(),
            etag: `"etag-${key}"`,
            httpEtag: `"etag-${key}"`,
            httpMetadata: { contentType: entry.contentType },
            async arrayBuffer() {
              const copy = new Uint8Array(entry.body.byteLength);
              copy.set(entry.body);
              return copy.buffer;
            },
          };
        },
        async put(key: string, value: ArrayBuffer | ArrayBufferView | string, opts) {
          const bytes =
            typeof value === "string"
              ? new TextEncoder().encode(value)
              : value instanceof ArrayBuffer
                ? new Uint8Array(value)
                : new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
          store.set(key, {
            body: new Uint8Array(bytes),
            contentType: opts?.httpMetadata?.contentType,
          });
        },
        async delete(keys: string | string[]) {
          const list = Array.isArray(keys) ? keys : [keys];
          for (const k of list) store.delete(k);
        },
      },
    };

    const bytes = new Uint8Array([1, 2, 3, 4]);
    const host = "api.get-on.tech";
    const ts = String(Date.now());
    const putSig = await signWorkerRequest(secret, {
      ts,
      host,
      ip: "",
      bodyHash: await sha256Hex(bytes),
    });

    const putRes = await worker.fetch(
      new Request("https://api.get-on.tech/storage/object?key=media%2Fp1%2Fpic.webp", {
        method: "PUT",
        headers: {
          "content-type": "image/webp",
          "x-gs-host": host,
          "x-gs-ip": "",
          "x-gs-ts": ts,
          "x-gs-sig": putSig,
        },
        body: bytes,
      }),
      env,
    );
    expect(putRes.status).toBe(200);
    expect(store.has("media/p1/pic.webp")).toBe(true);

    const mediaRes = await worker.fetch(
      new Request("https://api.get-on.tech/media/p1/pic.webp"),
      env,
    );
    expect(mediaRes.status).toBe(200);
    expect(mediaRes.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(mediaRes.headers.get("content-security-policy")).toBe("sandbox");
    expect(new Uint8Array(await mediaRes.arrayBuffer())).toEqual(bytes);

    const delBody = JSON.stringify({ keys: ["media/p1/pic.webp"] });
    const delSig = await signWorkerRequest(secret, {
      ts,
      host,
      ip: "",
      bodyHash: await sha256Hex(delBody),
    });
    const delRes = await worker.fetch(
      new Request("https://api.get-on.tech/storage/object", {
        method: "DELETE",
        headers: {
          "content-type": "application/json",
          "x-gs-host": host,
          "x-gs-ip": "",
          "x-gs-ts": ts,
          "x-gs-sig": delSig,
        },
        body: delBody,
      }),
      env,
    );
    expect(delRes.status).toBe(200);
    expect(store.has("media/p1/pic.webp")).toBe(false);
  });

  it("handles signed /kv/value and /kv/keys operations", async () => {
    const worker = createApiWorker();
    const secret = "kv-worker-secret";
    const kvData = new Map<string, string>();
    const env: ApiWorkerEnv = {
      WORKER_SHARED_SECRET: secret,
      SITES_KV: {
        async get<T = unknown>(key: string): Promise<T | null> {
          const raw = kvData.get(key);
          return raw ? (JSON.parse(raw) as T) : null;
        },
        async put(key: string, value: string) {
          kvData.set(key, value);
        },
        async delete(key: string) {
          kvData.delete(key);
        },
        async list(options) {
          const prefix = options?.prefix ?? "";
          const keys = [...kvData.keys()]
            .filter((k) => k.startsWith(prefix))
            .map((name) => ({ name }));
          return { keys, list_complete: true };
        },
      },
    };

    const host = "api.get-on.tech";
    const ts = String(Date.now());
    const valBody = JSON.stringify({ siteId: "s1", publishId: "p1" });
    const putSig = await signWorkerRequest(secret, {
      ts,
      host,
      ip: "",
      bodyHash: await sha256Hex(valBody),
    });
    const putRes = await worker.fetch(
      new Request("https://api.get-on.tech/kv/value?key=host%3Ademo.get-on.tech", {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          "x-gs-host": host,
          "x-gs-ip": "",
          "x-gs-ts": ts,
          "x-gs-sig": putSig,
        },
        body: valBody,
      }),
      env,
    );
    expect(putRes.status).toBe(200);

    const listSig = await signWorkerRequest(secret, {
      ts,
      host,
      ip: "",
      bodyHash: await sha256Hex(""),
    });
    const listRes = await worker.fetch(
      new Request("https://api.get-on.tech/kv/keys?prefix=host%3A", {
        method: "GET",
        headers: {
          "x-gs-host": host,
          "x-gs-ip": "",
          "x-gs-ts": ts,
          "x-gs-sig": listSig,
        },
      }),
      env,
    );
    expect(listRes.status).toBe(200);
    expect(await listRes.json()).toEqual({
      ok: true,
      keys: ["host:demo.get-on.tech"],
      cursor: null,
    });
  });

  it("queues /email/enqueue onto JOBS_QUEUE and delivers email.send via Resend", async () => {
    const worker = createApiWorker();
    const secret = "email-worker-secret";
    const sendMock = vi.fn(async () => undefined);
    const env: ApiWorkerEnv = {
      WORKER_SHARED_SECRET: secret,
      RESEND_API_KEY: "re_worker_key",
      JOBS_QUEUE: {
        send: sendMock,
        sendBatch: vi.fn(async () => undefined),
      },
    };

    const body = JSON.stringify({
      to: "owner@example.com",
      subject: "Hello from queue",
      html: "<p>Hi</p>",
      text: "Hi",
      kind: "team_invite",
    });
    const ts = String(Date.now());
    const host = "api.get-on.tech";
    const sig = await signWorkerRequest(secret, {
      ts,
      host,
      ip: "",
      bodyHash: await sha256Hex(body),
    });

    const res = await worker.fetch(
      new Request("https://api.get-on.tech/email/enqueue", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-gs-host": host,
          "x-gs-ip": "",
          "x-gs-ts": ts,
          "x-gs-sig": sig,
        },
        body,
      }),
      env,
    );
    expect(res.status).toBe(202);
    expect(sendMock).toHaveBeenCalledTimes(1);
    const queued = (sendMock.mock.calls[0] as unknown as [JobMessageBody])[0];
    expect(queued.job).toBe("email.send");

    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ id: "resend_queued_1" }), { status: 200 }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const ack = vi.fn();
    const retry = vi.fn();
    await worker.queue(
      {
        queue: "get-on-jobs",
        messages: [
          {
            id: "q1",
            timestamp: new Date(),
            attempts: 1,
            body: queued,
            ack,
            retry,
          },
        ],
        ackAll: vi.fn(),
        retryAll: vi.fn(),
      },
      env,
    );
    expect(ack).toHaveBeenCalledTimes(1);
    expect(retry).not.toHaveBeenCalled();
    expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toBe("https://api.resend.com/emails");
  });

  it("handles signed /turnstile/verify and /domains/cloudflare requests", async () => {
    const worker = createApiWorker();
    const secret = "edge-proxy-secret";
    const env: ApiWorkerEnv = {
      WORKER_SHARED_SECRET: secret,
      TURNSTILE_SECRET_KEY: "turnstile-secret",
      CF_API_TOKEN_DOMAINS: "cf-domains-token",
      CF_SAAS_ZONE_ID: "zone-999",
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("turnstile/v0/siteverify")) {
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      }
      return new Response(
        JSON.stringify({ success: true, result: { status: "active" } }),
        { status: 200 },
      );
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const ts = String(Date.now());
    const host = "api.get-on.tech";

    const turnstileBody = JSON.stringify({ token: "cf-tok", ip: "1.2.3.4" });
    const turnstileRes = await worker.fetch(
      new Request("https://api.get-on.tech/turnstile/verify", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-gs-host": host,
          "x-gs-ip": "",
          "x-gs-ts": ts,
          "x-gs-sig": await signWorkerRequest(secret, {
            ts,
            host,
            ip: "",
            bodyHash: await sha256Hex(turnstileBody),
          }),
        },
        body: turnstileBody,
      }),
      env,
    );
    expect(turnstileRes.status).toBe(200);
    expect(await turnstileRes.json()).toEqual({ ok: true });

    const domainBody = JSON.stringify({
      path: "/zones/__ZONE__/custom_hostnames/fallback_origin",
      method: "GET",
    });
    const domainRes = await worker.fetch(
      new Request("https://api.get-on.tech/domains/cloudflare", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-gs-host": host,
          "x-gs-ip": "",
          "x-gs-ts": ts,
          "x-gs-sig": await signWorkerRequest(secret, {
            ts,
            host,
            ip: "",
            bodyHash: await sha256Hex(domainBody),
          }),
        },
        body: domainBody,
      }),
      env,
    );
    expect(domainRes.status).toBe(200);
    expect((fetchMock.mock.calls[1] as unknown as [string])[0]).toBe(
      "https://api.cloudflare.com/client/v4/zones/zone-999/custom_hostnames/fallback_origin",
    );
  });

  it("rejects __ZONE__ on /domains/cloudflare without a zoneId and prefers parsed.apiToken over generic CLOUDFLARE_API_TOKEN", async () => {
    const worker = createApiWorker();
    const secret = "domain-token-precedence-secret";
    const ts = String(Date.now());
    const host = "api.get-on.tech";

    const sign = async (body: string) =>
      signWorkerRequest(secret, {
        ts,
        host,
        ip: "",
        bodyHash: await sha256Hex(body),
      });

    const noZoneBody = JSON.stringify({
      path: "/zones/__ZONE__/custom_hostnames/fallback_origin",
      method: "GET",
    });
    const noZoneRes = await worker.fetch(
      new Request("https://api.get-on.tech/domains/cloudflare", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-gs-host": host,
          "x-gs-ip": "",
          "x-gs-ts": ts,
          "x-gs-sig": await sign(noZoneBody),
        },
        body: noZoneBody,
      }),
      {
        WORKER_SHARED_SECRET: secret,
        CLOUDFLARE_API_TOKEN: "analytics-only-token",
      },
    );
    expect(noZoneRes.status).toBe(503);
    expect(await noZoneRes.json()).toMatchObject({
      success: false,
      errors: [{ code: 503, message: "DOMAINS_ZONE_NOT_CONFIGURED" }],
    });

    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ success: true, result: { id: "cf-1" } }), { status: 200 }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const tokenBody = JSON.stringify({
      path: "/zones/__ZONE__/custom_hostnames/cf-1",
      method: "GET",
      zoneId: "zone-from-web",
      apiToken: "explicit-domains-token",
    });
    const tokenRes = await worker.fetch(
      new Request("https://api.get-on.tech/domains/cloudflare", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-gs-host": host,
          "x-gs-ip": "",
          "x-gs-ts": ts,
          "x-gs-sig": await sign(tokenBody),
        },
        body: tokenBody,
      }),
      {
        WORKER_SHARED_SECRET: secret,
        CLOUDFLARE_API_TOKEN: "analytics-only-token",
      },
    );
    expect(tokenRes.status).toBe(200);
    const [upstreamUrl, upstreamInit] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(upstreamUrl).toBe(
      "https://api.cloudflare.com/client/v4/zones/zone-from-web/custom_hostnames/cf-1",
    );
    expect((upstreamInit.headers as Record<string, string>).Authorization).toBe(
      "Bearer explicit-domains-token",
    );
  });

  it("retries queue jobs when cron endpoint returns 207 partial failure or ok:false", async () => {
    const worker = createApiWorker();
    const ack207 = vi.fn();
    const retry207 = vi.fn();
    const ackOkFalse = vi.fn();
    const retryOkFalse = vi.fn();

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 207 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const batch: MessageBatchLike<JobMessageBody> = {
      queue: "get-on-jobs",
      messages: [
        {
          id: "m-207",
          timestamp: new Date(),
          attempts: 1,
          body: { job: "domains.verify" },
          ack: ack207,
          retry: retry207,
        },
        {
          id: "m-ok-false",
          timestamp: new Date(),
          attempts: 1,
          body: { job: "ai.monthly" },
          ack: ackOkFalse,
          retry: retryOkFalse,
        },
      ],
      ackAll: vi.fn(),
      retryAll: vi.fn(),
    };

    await worker.queue(batch, {
      APP_ORIGIN: "https://get-on.tech",
      CRON_SECRET: "cron-secret",
    });

    expect(retry207).toHaveBeenCalledTimes(1);
    expect(ack207).not.toHaveBeenCalled();
    expect(retryOkFalse).toHaveBeenCalledTimes(1);
    expect(ackOkFalse).not.toHaveBeenCalled();
  });
});

