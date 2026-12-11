import {
  DEFAULT_ROOT_DOMAIN,
  handleSiteRequest,
  parseHost,
  type SitePointer,
  type SiteStore,
} from "@get-on/site-server";
import type {
  CacheLike,
  ExecutionContextLike,
  WorkerEnv,
} from "./env";
import { createCloudflareStore } from "./store";

const CACHE_PREFIX = "__cache";

export type SiteWorkerOptions = {
  /** Injected in tests. In Cloudflare this defaults to `caches.default`. */
  cache?: CacheLike | null;
};

function defaultCache(): CacheLike | null {
  const globalCaches = (
    globalThis as { caches?: { default?: CacheLike } }
  ).caches;
  return globalCaches?.default ?? null;
}

function rawPathOf(requestUrl: string): string | undefined {
  const scheme = requestUrl.indexOf("://");
  if (scheme === -1) return undefined;
  const pathStart = requestUrl.indexOf("/", scheme + 3);
  if (pathStart === -1) return "/";
  let rest = requestUrl.slice(pathStart);
  const query = rest.indexOf("?");
  if (query !== -1) rest = rest.slice(0, query);
  return rest;
}

function cacheRequestFor(request: Request, publishId: string): Request {
  const url = new URL(request.url);
  const keyUrl = new URL(
    `/${CACHE_PREFIX}/${encodeURIComponent(publishId)}${url.pathname}`,
    url.origin,
  );
  keyUrl.search = url.search;
  const headers = new Headers();
  const acceptEncoding = request.headers.get("accept-encoding");
  if (acceptEncoding) headers.set("accept-encoding", acceptEncoding);
  return new Request(keyUrl, { method: "GET", headers });
}

function memoStore(base: SiteStore): SiteStore {
  let pointer: Promise<SitePointer | null> | null = null;
  return {
    ...base,
    getPointer(hostname: string): Promise<SitePointer | null> {
      if (pointer === null) {
        pointer = base.getPointer(hostname);
      }
      return pointer;
    },
  };
}

function isPlatformPassThroughHost(
  rawHostHeader: string | null,
  rootDomain: string,
): boolean {
  const host = (rawHostHeader ?? "").trim().toLowerCase().split(":")[0] ?? "";
  const root = rootDomain.trim().toLowerCase().split(":")[0] ?? "";
  if (!host || !root) return false;
  return (
    host === root ||
    host === `www.${root}` ||
    host === `app.${root}` ||
    host === `admin.${root}` ||
    host === `api.${root}`
  );
}

async function serve(
  request: Request,
  env: WorkerEnv,
  ctx: ExecutionContextLike | undefined,
  cache: CacheLike | null,
): Promise<Response> {
  const rootDomain = env.ROOT_DOMAIN || DEFAULT_ROOT_DOMAIN;
  const rawHost =
    request.headers.get("host") ||
    (() => {
      try {
        return new URL(request.url).host;
      } catch {
        return null;
      }
    })();
  if (isPlatformPassThroughHost(rawHost, rootDomain)) {
    return fetch(request);
  }
  const base = createCloudflareStore({
    kv: env.SITES_KV,
    bucket: env.SITES_BUCKET,
  });
  const store = memoStore(base);

  const requestPath = rawPathOf(request.url) ?? "/";
  let key: Request | null = null;
  if (
    cache &&
    (request.method === "GET" || request.method === "HEAD") &&
    !requestPath.startsWith("/_l/") &&
    !requestPath.startsWith("/_gs/") &&
    !requestPath.startsWith("/_forms/")
  ) {
    const host = parseHost(request.headers.get("host"), rootDomain);
    if (host.ok) {
      const pointer = await store.getPointer(host.hostname);
      const isRedirectedToPrimary = Boolean(
        pointer?.redirectToPrimary &&
          pointer.primaryHost &&
          pointer.primaryHost.toLowerCase() !== host.hostname.toLowerCase(),
      );
      const normalizedPath = requestPath === "/" ? "/" : requestPath.replace(/\/+$/, "") || "/";
      const lowerReqPath = requestPath.toLowerCase();
      const lowerNormPath = normalizedPath.toLowerCase();
      const hasMatchingRedirect = Boolean(
        pointer?.redirects?.some((rule) => {
          const from = rule.from.trim().toLowerCase();
          return (
            from === lowerReqPath ||
            from === lowerNormPath ||
            from === "*"
          );
        }),
      );
      if (
        pointer?.state === "live" &&
        !pointer.planLapsed &&
        !pointer.supportPaused &&
        !pointer.pause &&
        !isRedirectedToPrimary &&
        !hasMatchingRedirect
      ) {
        key = cacheRequestFor(request, pointer.publishId);
      }
    }
  }

  if (cache && key) {
    const hit = await cache.match(key);
    if (hit) {
      if (request.method === "HEAD") {
        return new Response(null, { status: hit.status, headers: hit.headers });
      }
      return hit;
    }
  }

  const clientIp =
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "";

  const cfCountry =
    typeof (request as Request & { cf?: { country?: unknown } }).cf?.country === "string"
      ? String((request as Request & { cf?: { country?: unknown } }).cf?.country)
      : request.headers.get("cf-ipcountry") ?? undefined;

  const response = await handleSiteRequest(request, store, {
    rootDomain,
    rawPath: rawPathOf(request.url),
    formTokenSecret: env.FORM_TOKEN_SECRET,
    formTokenSecretPrevious: env.FORM_TOKEN_SECRET_PREVIOUS,
    workerSharedSecret: env.WORKER_SHARED_SECRET,
    appOrigin: env.APP_ORIGIN,
    apiOrigin: env.API_ORIGIN,
    clientIp,
    country: cfCountry,
    waitUntil: ctx?.waitUntil.bind(ctx),
    statsSaltSecret: env.STATS_SALT_SECRET,
  });

  const cacheControl = response.headers.get("cache-control") ?? "";
  const cacheable =
    cache &&
    key &&
    request.method === "GET" &&
    response.status === 200 &&
    !cacheControl.includes("no-store") &&
    !/^\/(?:_forms|_gs|_l)\//.test(rawPathOf(request.url) ?? "");

  if (cacheable && key) {
    const copy = response.clone();
    ctx?.waitUntil(cache.put(key, copy).catch(() => undefined));
  }

  return response;
}

export function createSiteWorker(options: SiteWorkerOptions = {}) {
  const cache = options.cache === undefined ? defaultCache() : options.cache;
  return {
    async fetch(
      request: Request,
      env: WorkerEnv,
      ctx?: ExecutionContextLike,
    ): Promise<Response> {
      try {
        return await serve(request, env, ctx, cache);
      } catch {
        return new Response("Something went wrong", {
          status: 500,
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "no-store",
          },
        });
      }
    },
  };
}
