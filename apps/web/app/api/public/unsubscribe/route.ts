import { createAdminClient } from "@/lib/supabase/admin";
import { setSubscriberStatus, verifyUnsubscribeToken } from "@/lib/subscribe/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function htmlPage(title: string, message: string, ok: boolean): Response {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<style>
  body { margin:0; padding:48px 16px; background:#F4F1EA; color:#1F1A17; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif; }
  main { max-width:460px; margin:0 auto; background:#FFFFFF; border:1px solid #E8DFD0; border-radius:14px; padding:32px; text-align:center; }
  h1 { margin:0 0 12px; font-size:22px; }
  p { margin:0; font-size:15px; line-height:1.5; color:#574E46; }
</style>
</head>
<body>
<main>
  <h1>${title}</h1>
  <p>${message}</p>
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

export async function GET(request: Request) {
  const url = new URL(request.url);
  const res = await handleUnsubscribe(url.searchParams.get("t"));
  return htmlPage(res.title, res.message, res.ok);
}

export async function POST(request: Request) {
  const url = new URL(request.url);
  const res = await handleUnsubscribe(url.searchParams.get("t"));
  return new Response(JSON.stringify({ ok: res.ok, message: res.message }), {
    status: res.ok ? 200 : 400,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}
