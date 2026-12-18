# Background website generation

## Rollout

1. Apply all Supabase migrations in order (`supabase db push`). Existing databases need `20261218000100_site_generation.sql`. It adds the service-only job table and functions, plus the missing `subscribe` and `showcase` catalog entries. The earlier migration ordering correction is for empty databases.
2. Deploy the Next.js app with `API_ORIGIN` (or `AI_WORKER_URL`) set to the API Worker origin and `CRON_SECRET` (or `JOBS_SECRET`) matching the Worker. Keep the existing server-side Supabase and AI credentials. Set `NEXT_PUBLIC_SITE_URL` to the public HTTPS origin **before building** the marketing pages.
3. Deploy `apps/api-worker` using its Wrangler configuration, with `APP_ORIGIN` pointing to Next.js and `JOBS_QUEUE` bound to `get-on-jobs`. Keep the one-minute cron trigger enabled. Allow at least 120 seconds for the origin job endpoint. Queue messages contain a wake-up only; no user session, prompt or business details.
4. Check `/admin/ai` for recent generation outcomes. Test a draft on a staging team: confirm, close the browser, return to the project overview, review the draft and check the credit ledger. Publishing is separate. Existing published sites receive the new HTML and image optimizations on their next publish.

For local development without a Worker, run the authenticated cron endpoint once per batch or schedule it locally:

```sh
curl -fsS -X POST http://localhost:3000/api/cron/jobs \
  -H "Authorization: Bearer $CRON_SECRET" -H 'Content-Type: application/json' \
  --data '{"jobs":["site.generate"]}'
```

## Execution and recovery

The wizard quotes a server-generated plan. Assistant confirmations and wizard submissions use a stable action or request key. The database transaction creates one draft, installs allowed features, stores pages and checkpoints, and queues the writing job. Losing the response or repeating a confirmation returns the existing project. Never retry by inserting another project.

Each delivery claims one due batch with `SKIP LOCKED`. A worker refreshes a 150-second lease every 30 seconds. The next delivery picks up a lost lease, releasing abandoned reservations. The worker uses a 95-second budget for provider calls. Missing or invalid fields get a repair pass. Transient failures retry with backoff, up to three attempts. Different projects may run concurrently; batches within one draft are serialized to preserve page revisions and credit accounting.

`commit_site_batch` checks the lease, project, membership and page revisions, saves page versions, settles credits and advances progress in one transaction. A rejected write cannot charge that batch. A revision conflict leaves the user's edits intact and requires manual review. Failed jobs retain their unfinished work for 30 days. Completed jobs clear their brief and batch list. Progress and manual resume are scoped to the initiating user and team at `/api/projects/{projectId}/generation`.

The assistant dock uses asynchronous Next.js route work for chat and interactive confirmations that require the user's authenticated Supabase context. Those turns have a 120-second runtime and are not replayed after an origin crash. Only site writing uses the durable Cloudflare queue. The dashboard can reload saved messages and pending confirmations. A stuck chat run becomes recoverable after 150 seconds.

If work stays queued, check the Worker binding, cron trigger, `APP_ORIGIN`, shared secret and whether `/api/cron/jobs` is returning successful responses. If the AI provider fails, check the request error codes in the admin console. The built-in fake provider exercises structured site writing without external model calls; live tool choice and output quality require staging verification with the configured provider.
