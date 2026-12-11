import { createAdminClient } from "@/lib/supabase/admin";
import { setSubscriberStatus, verifyUnsubscribeToken } from "@/lib/subscribe/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function htmlPage(title: string, message: string, ok: boolean, bodyExtra = ""): Response {
  const safeTitle = escapeHtml(title);
  const safeMessage = escapeHtml(message);
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${safeTitle}</title>
<style>
  body { margin:0; padding:48px 16px; background:#F4F1EA; color:#1F1A17; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif; }
  main { max-width:460px; margin:0 auto; background:#FFFFFF; border:1px solid #E8DFD0; border-radius:14px; padding:32px; text-align:center; }
  h1 { margin:0 0 12px; font-size:22px; }
  p { margin:0; font-size:15px; line-height:1.5; color:#574E46; }
  form { margin-top:20px; }
  button { border:0; border-radius:10px; background:#1F1A17; color:#FFFFFF; padding:12px 20px; font-size:14px; font-weight:600; cursor:pointer; }
</style>
</head>
<body>
<main>
  <h1>${safeTitle}</h1>
  <p>${safeMessage}</p>${bodyExtra}
</main>
</body>
</html>`;
  return new Response(html, {
    status: ok ? 200 : 400,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

async function handleUnsubscribe(token: string | null): Promise<{ ok: boolean; title: string; message: string }> {
  if (!token) {
    return { ok: false, title: "Invalid link", message: "This unsubscribe link is missing a valid signature." };
  }
  const verified = verifyUnsubscribeToken(token);
  if (!verified) {
    return { ok: false, title: "Invalid link", message: "This unsubscribe link could not be verified." };
  }
  const admin = createAdminClient();
  const updated = await setSubscriberStatus(admin, verified.projectId, verified.subscriberId, "unsubscribed");
  if (!updated) {
    return {
      ok: true,
      title: "Already unsubscribed",
      message: "You will no longer receive campaign emails from this mailing list.",
    };
  }
  return {
    ok: true,
    title: "You are unsubscribed",
    message: "You have been removed from future email campaigns for this website.",
  };
}

async function readTokenFromPost(request: Request): Promise<string | null> {
  const url = new URL(request.url);
  const queryToken = url.searchParams.get("t")?.trim();
  if (queryToken) return queryToken;

  const contentType = (request.headers.get("content-type") ?? "").toLowerCase();
  try {
    if (contentType.includes("application/x-www-form-urlencoded")) {
      const text = await request.text();
      const params = new URLSearchParams(text);
      return params.get("t")?.trim() || null;
    }
    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const val = form.get("t");
      return typeof val === "string" && val.trim() ? val.trim() : null;
    }
    if (contentType.includes("application/json")) {
      const body = (await request.json()) as { t?: unknown };
      return typeof body?.t === "string" && body.t.trim() ? body.t.trim() : null;
    }
  } catch {
    return null;
  }
  return null;
}

function wantsHtml(request: Request): boolean {
  const accept = (request.headers.get("accept") ?? "").toLowerCase();
  if (!accept.includes("text/html")) return false;
  if (!accept.includes("application/json")) return true;
  return accept.indexOf("text/html") < accept.indexOf("application/json");
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const token = url.searchParams.get("t")?.trim() || null;
  if (!token) {
    return htmlPage("Invalid link", "This unsubscribe link is missing a valid signature.", false);
  }
  const verified = verifyUnsubscribeToken(token);
  if (!verified) {
    return htmlPage("Invalid link", "This unsubscribe link could not be verified.", false);
  }
  const formHtml = `\n  <form method="POST" action="/api/public/unsubscribe">\n    <input type="hidden" name="t" value="${escapeHtml(token)}">\n    <button type="submit">Confirm unsubscribe</button>\n  </form>`;
  return htmlPage(
    "Confirm unsubscribe",
    "Click the button below to stop receiving email campaigns from this website.",
    true,
    formHtml,
  );
}

export async function POST(request: Request) {
  const token = await readTokenFromPost(request);
  const res = await handleUnsubscribe(token);
  if (wantsHtml(request)) {
    return htmlPage(res.title, res.message, res.ok);
  }
  return new Response(JSON.stringify({ ok: res.ok, message: res.message }), {
    status: res.ok ? 200 : 400,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}
