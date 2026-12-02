import { isApiWorkerConfigured, signedWorkerFetch } from "@/lib/cloudflare/worker-client";
import { safeFetch } from "@/lib/security/safe-fetch";
import { isTurnstileEnabled } from "@/lib/security/turnstile-flag";

const TEST_SECRETS = new Set(["1x0000000000000000000000000000000AA", "2x0000000000000000000000000000000AA"]);

export type TurnstileResult = { ok: true } | { ok: false; reason: "missing" | "failed" | "unavailable" };

/**
 * Server-side Turnstile check routed through Cloudflare api-worker when
 * configured, or directly against Cloudflare siteverify otherwise.
 */
export async function verifyTurnstile(
  token: string | null | undefined,
  options: { ip?: string | null; action?: string; hostname?: string | null } = {},
): Promise<TurnstileResult> {
  if (!isTurnstileEnabled()) return { ok: true };
  const secret = (process.env.TURNSTILE_SECRET_KEY ?? "").trim();
  const siteKey = (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "").trim();
  const useWorker = isApiWorkerConfigured();

  if (!siteKey) return { ok: true };
  if (!secret && !useWorker) return { ok: true };
  if (!token) return { ok: false, reason: "missing" };
  if (secret && TEST_SECRETS.has(secret)) return { ok: true };

  if (useWorker) {
    try {
      const response = await signedWorkerFetch("/turnstile/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          ...(options.ip ? { ip: options.ip } : {}),
          ...(options.action ? { action: options.action } : {}),
          ...(options.hostname ? { hostname: options.hostname } : {}),
          ...(secret ? { secret } : {}),
        }),
        timeoutMs: 3000,
      });
      if (!response.ok) return { ok: false, reason: "unavailable" };
      const data = (await response.json().catch(() => null)) as TurnstileResult | null;
      if (data && typeof data.ok === "boolean") {
        return data;
      }
      return { ok: false, reason: "unavailable" };
    } catch {
      return { ok: false, reason: "unavailable" };
    }
  }

  try {
    const body = new URLSearchParams({ secret, response: token });
    if (options.ip) body.set("remoteip", options.ip);
    const response = await safeFetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      timeoutMs: 3000,
      maxBytes: 64 * 1024,
      allowedContentTypes: ["application/json"],
    });
    if (!response.ok) return { ok: false, reason: "unavailable" };
    const data = (await response.json()) as { success?: boolean; action?: string; hostname?: string };
    if (!data.success) return { ok: false, reason: "failed" };
    if (options.action && data.action && data.action !== options.action) return { ok: false, reason: "failed" };
    if (options.hostname && data.hostname && data.hostname !== options.hostname) {
      return { ok: false, reason: "failed" };
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}
