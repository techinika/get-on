"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { friendlyError } from "@/lib/errors";

type Job = {
  status: string;
  completed: number;
  total: number;
  credits: number;
  budget: number;
  error_code: string | null;
  checks: string[];
};
export function GenerationProgress({
  projectId,
  chat = false,
}: {
  projectId: string;
  chat?: boolean;
}) {
  const [job, setJob] = useState<Job | null>(null);
  const [failed, setFailed] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const router = useRouter();
  const url = `/api/projects/${projectId}/generation`;
  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    let active = false;
    async function poll() {
      try {
        const res = await fetch(url, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (res.status === 403 || res.status === 404) return;
        if (!res.ok) throw new Error();
        const { job: next } = (await res.json()) as { job: Job | null };
        if (controller.signal.aborted) return;
        setJob(next);
        setFailed(false);
        if (!next || !["queued", "running"].includes(next.status)) {
          if (active && next?.status === "completed") router.refresh();
          return;
        }
        active = true;
        timer = window.setTimeout(poll, document.hidden ? 15000 : 3500);
      } catch {
        if (!controller.signal.aborted) {
          setFailed(true);
          timer = window.setTimeout(poll, 10000);
        }
      }
    }
    void poll();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [url, refresh, router]);
  async function resume() {
    setRetrying(true);
    try {
      const res = await fetch(url, { method: "POST" });
      if (!res.ok) throw new Error();
      setJob((await res.json()).job);
      setRefresh((n) => n + 1);
    } catch {
      setFailed(true);
    } finally {
      setRetrying(false);
    }
  }
  if (!job)
    return failed ? (
      <p role="status">Reconnecting to check your draft…</p>
    ) : null;
  const paused = ["failed", "partial"].includes(job.status);
  const conflict = job.error_code === "REVISION_CONFLICT";
  const complete = job.status === "completed";
  if (job.status === "cancelled") return null;
  return (
    <section
      role="status"
      className="my-4 space-y-2 rounded-xl border border-border p-4 text-sm"
    >
      <strong>
        {complete
          ? "Draft ready to review"
          : paused
            ? "We saved your progress"
            : job.status === "queued"
              ? "Your draft is queued"
              : "Writing your pages…"}
      </strong>
      <progress
        className="block w-full"
        aria-label="Website writing progress"
        value={job.completed}
        max={job.total}
      />
      <p>
        {job.completed} of {job.total} parts saved · {job.credits} of{" "}
        {job.budget} credits used
      </p>
      {failed ? <p>Couldn’t check progress. Reconnecting…</p> : null}
      {paused ? (
        conflict ? (
          <p>
            A page changed. We kept your edits. Review the remaining text in the
            editor.
          </p>
        ) : (
          <>
            <p>{friendlyError(job.error_code ?? "UNKNOWN")}</p>
            <button
              type="button"
              className="font-semibold underline"
              disabled={retrying}
              onClick={resume}
            >
              Finish remaining text
            </button>
          </>
        )
      ) : complete ? (
        <p>Saved as draft. Review your pages before publishing.</p>
      ) : (
        <p>You can leave this screen. We’ll keep working in the background.</p>
      )}
      {job.checks.map((check) => (
        <p key={check}>{check}</p>
      ))}
      {chat && (
        <Link
          className="block underline"
          href={`/dashboard/projects/${projectId}`}
        >
          Open website
        </Link>
      )}
    </section>
  );
}
