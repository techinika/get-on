import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { runAiJobs } from "@/lib/ai/jobs";
import { runGeneration } from "@/lib/ai/generation-worker";
import { runDomainJob } from "@/lib/domains/admin-jobs";
import type { JobMode } from "@/lib/domains/ops-store";
import { processNotificationOutbox } from "@/lib/email/outbox";
import { processEmailQueue } from "@/lib/email/send";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAdminSupabaseConfigured } from "@/lib/supabase/fallback";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

const CRON_DOMAIN_MODES: JobMode[] = [
  "verify",
  "poll",
  "health",
  "plan",
  "cleanup",
];

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET || process.env.JOBS_SECRET || "";
  if (!secret) return false;
  const header = request.headers.get("authorization") ?? "";
  if (!header.startsWith("Bearer ")) return false;
  const token = header.slice("Bearer ".length).trim();
  if (!token) return false;
  const expectedBuf = Buffer.from(secret, "utf8");
  const actualBuf = Buffer.from(token, "utf8");
  if (expectedBuf.length !== actualBuf.length) return false;
  return timingSafeEqual(expectedBuf, actualBuf);
}

type RequestedJobsResult =
  | { ok: true; jobs: string[] | null }
  | { ok: false };

async function readRequestedJobs(request: Request): Promise<RequestedJobsResult> {
  const url = new URL(request.url);
  const queryJobs = [
    ...url.searchParams.getAll("job"),
    ...url.searchParams.getAll("jobs"),
  ]
    .flatMap((v) => v.split(","))
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean);

  const bodyJobs: string[] = [];
  if (request.method === "POST") {
    const raw = await request.text();
    if (raw.trim()) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return { ok: false };
      }
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return { ok: false };
      }
      const record = parsed as { job?: unknown; jobs?: unknown };
      if (typeof record.job === "string" && record.job.trim()) {
        bodyJobs.push(record.job.trim().toLowerCase());
      }
      if (Array.isArray(record.jobs)) {
        for (const item of record.jobs) {
          if (typeof item === "string" && item.trim()) {
            bodyJobs.push(item.trim().toLowerCase());
          }
        }
      }
    }
  }

  const combined = [...new Set([...queryJobs, ...bodyJobs])];
  return { ok: true, jobs: combined.length > 0 ? combined : null };
}

async function handleCron(request: Request) {
  if (!authorized(request)) {
    return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  }
  if (!isAdminSupabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "ADMIN_NOT_CONFIGURED" },
      { status: 503 },
    );
  }

  const requestedResult = await readRequestedJobs(request);
  if (!requestedResult.ok) {
    return NextResponse.json({ ok: false, error: "INVALID_JSON" }, { status: 400 });
  }
  const requested = requestedResult.jobs;
  const admin = createAdminClient();
  if(requested?.includes("ai.expire")){
    await admin.from("site_generation_jobs").update({status:"cancelled",batches:[],context:"",lease:null})
      .in("status",["partial","failed"]).lt("updated_at",new Date(Date.now()-30*86400000).toISOString());
  }
  if (requested?.includes("site.generate")) {
    const generation = await runGeneration(admin);
    if(requested.length===1) return NextResponse.json({ok:true,generation});
  }

  let ai = { monthly: 0, expired: 0, payloads: 0, failed: 0 };
  if (!requested || requested.includes("ai") || requested.includes("ai.all")) {
    ai = await runAiJobs(admin, "all");
  } else {
    const aiModes: Array<"monthly" | "expire" | "payloads"> = [];
    if (requested.includes("ai.monthly")) aiModes.push("monthly");
    if (requested.includes("ai.expire")) aiModes.push("expire");
    if (requested.includes("ai.payloads")) aiModes.push("payloads");
    for (const mode of aiModes) {
      const partial = await runAiJobs(admin, mode);
      ai.monthly += partial.monthly;
      ai.expired += partial.expired;
      ai.payloads += partial.payloads;
      ai.failed += partial.failed;
    }
  }

  const domainModes = !requested || requested.includes("domains") || requested.includes("domains.all")
    ? CRON_DOMAIN_MODES
    : CRON_DOMAIN_MODES.filter(
        (mode) => requested.includes(mode) || requested.includes(`domains.${mode}`),
      );

  const domains: Array<{
    mode: JobMode;
    ok: boolean;
    count: number;
    failed: number;
    error?: string;
  }> = [];
  for (const mode of domainModes) {
    const result = await runDomainJob(mode);
    domains.push({
      mode: result.mode,
      ok: result.ok,
      count: result.count,
      failed: result.failed,
      ...(result.error ? { error: result.error } : {}),
    });
  }

  const runEmailOutbox =
    !requested ||
    requested.includes("email") ||
    requested.includes("email.all") ||
    requested.includes("email.outbox");
  const runEmailRetry =
    !requested ||
    requested.includes("email") ||
    requested.includes("email.all") ||
    requested.includes("email.retry");

  const email = {
    outbox: { processed: 0, sent: 0, failed: 0, suppressed: 0, deferred: 0, error: undefined as string | undefined },
    retry: { processed: 0, sent: 0, error: undefined as string | undefined },
  };
  if (runEmailOutbox) {
    try {
      const out = await processNotificationOutbox(50);
      email.outbox = { ...out, error: undefined };
    } catch (err) {
      email.outbox.error = err instanceof Error ? err.message : "OUTBOX_FAILED";
    }
  }
  if (runEmailRetry) {
    try {
      const retried = await processEmailQueue(50);
      email.retry = { ...retried, error: undefined };
    } catch (err) {
      email.retry.error = err instanceof Error ? err.message : "RETRY_FAILED";
    }
  }

  const ok =
    ai.failed === 0 &&
    domains.every((item) => item.ok) &&
    !email.outbox.error &&
    !email.retry.error;
  return NextResponse.json({ ok, ai, domains, email }, { status: ok ? 200 : 207 });
}

export async function GET(request: Request) {
  return handleCron(request);
}

export async function POST(request: Request) {
  return handleCron(request);
}
