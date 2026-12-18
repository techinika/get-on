// Queue messages are wake-ups, not job payloads. Postgres is the durable outbox.
export async function wakeGeneration(delaySeconds = 0) {
  const origin = (
    process.env.API_ORIGIN ||
    process.env.AI_WORKER_URL ||
    ""
  ).replace(/\/+$/, "");
  const secret = process.env.CRON_SECRET || process.env.JOBS_SECRET;
  if (!origin || !secret) return;
  try {
    const response = await fetch(`${origin}/queues/enqueue`, {
      method: "POST",
      redirect: "error",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        jobs: ["site.generate"],
        async: true,
        delaySeconds,
      }),
      signal: AbortSignal.timeout(2000),
    });
    if (response.status !== 202)
      console.warn("[generation] awaiting cron", response.status);
  } catch {
    console.warn("[generation] queue unavailable; awaiting cron");
  }
}
