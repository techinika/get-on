import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { canUseAssistant, getAgentActor } from "@/lib/agent/auth";
import {
  getAgentBalance,
  getAgentConversation,
  listAgentMessages,
} from "@/lib/agent/conversations";
import { buildAgentNextSteps } from "@/lib/agent/loop";
import { getAssistantFeature } from "@/lib/agent/settings";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const actor = await getAgentActor();
  if (!actor) {
    return NextResponse.json(
      { error: "Please sign in again." },
      { status: 401 },
    );
  }
  if (!canUseAssistant(actor.role)) {
    return NextResponse.json(
      { error: "Ask an owner or admin to use the assistant." },
      { status: 403 },
    );
  }
  const feature = await getAssistantFeature();
  if (!feature.enabled) {
    return NextResponse.json({ error: "Assistant is off." }, { status: 503 });
  }

  const { id } = await params;
  try {
    const admin = createAdminClient();
    const conversation = await getAgentConversation(
      admin,
      id,
      actor.teamId,
      actor.userId,
    );
    if (!conversation) {
      return NextResponse.json({ error: "Chat not found." }, { status: 404 });
    }
    const nowIso = new Date().toISOString();
    const [messages, balance, pendingRes, run, last] = await Promise.all([
      listAgentMessages(admin, conversation.id),
      getAgentBalance(admin, actor.teamId),
      admin
        .from("agent_pending_actions")
        .select("id, tool_name, preview, estimated_credits, expires_at")
        .eq("conversation_id", conversation.id)
        .eq("user_id", actor.userId)
        .eq("status", "pending")
        .gt("expires_at", nowIso)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      admin
        .from("agent_runs")
        .select("status,error_code,created_at")
        .eq("conversation_id", conversation.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      admin
        .from("agent_messages")
        .select("tool_output")
        .eq("conversation_id", conversation.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    const pendingRow = pendingRes?.data as
      | {
          id: string;
          tool_name: string;
          preview?: {
            name?: string;
            address?: string;
            summary?: string;
          } | null;
          estimated_credits: number | null;
          expires_at: string;
        }
      | null
      | undefined;

    const pendingConfirmation = pendingRow
      ? {
          id: pendingRow.id,
          tool: pendingRow.tool_name,
          summary:
            typeof pendingRow.preview?.summary === "string" &&
            pendingRow.preview.summary.trim()
              ? pendingRow.preview.summary.trim()
              : pendingRow.preview?.name && pendingRow.preview?.address
                ? `Create the website “${pendingRow.preview.name}” at ${pendingRow.preview.address}.get-on.tech`
                : "Confirm this website action",
          estimatedCredits: Number(pendingRow.estimated_credits ?? 0),
          expiresAt: pendingRow.expires_at,
        }
      : null;

    const savedSteps = last.data?.tool_output?.nextSteps;
    const nextSteps = pendingConfirmation
      ? []
      : Array.isArray(savedSteps)
        ? savedSteps
        : messages.length > 0
          ? buildAgentNextSteps({ projectId: conversation.projectId })
          : [];

    return NextResponse.json({
      conversation,
      busy:
        !!run.data &&
        ["queued", "running"].includes(run.data.status) &&
        Date.parse(run.data.created_at) > Date.now() - 150000,
      runError: run.data?.status === "failed" ? run.data.error_code : null,
      messages,
      balance,
      pendingConfirmation,
      nextSteps,
    });
  } catch (error) {
    console.error("[agent] could not load conversation", error);
    return NextResponse.json(
      { error: "We could not load that chat." },
      { status: 500 },
    );
  }
}
