import { NextResponse } from "next/server";
import { getAgentActor, canUseAssistant } from "@/lib/agent/auth";
import { verifyAgentProject } from "@/lib/agent/conversations";
import { createAdminClient } from "@/lib/supabase/admin";
import { wakeGeneration } from "@/lib/ai/generation-queue";

const fields =
  "id,status,completed,total,credits,budget,error_code,checks,updated_at";
type Params = { params: Promise<{ projectId: string }> };
async function handle(request: Request, { params }: Params) {
  const actor = await getAgentActor();
  if (!actor || !canUseAssistant(actor.role))
    return new Response(null, { status: 403 });
  const { projectId } = await params;
  const admin = createAdminClient();
  if (!(await verifyAgentProject(admin, actor.teamId, projectId)))
    return new Response(null, { status: 404 });
  const query = admin.from("site_generation_jobs");
  const retry = request.method === "POST";
  const scoped = retry
    ? query
        .update({
          status: "queued",
          error_code: null,
          attempts: 0,
          available_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .in("status", ["failed", "partial"])
        .neq("error_code", "REVISION_CONFLICT")
    : query.select(fields);
  const result = scoped
    .eq("project_id", projectId)
    .eq("team_id", actor.teamId)
    .eq("user_id", actor.userId);
  const { data, error } = await (
    retry ? result.select(fields) : result
  ).maybeSingle();
  if (error) return new Response(null, { status: 503 });
  if (retry && !data) return new Response(null, { status: 409 });
  if (retry) await wakeGeneration();
  return NextResponse.json(
    { job: data },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
export { handle as GET, handle as POST };
