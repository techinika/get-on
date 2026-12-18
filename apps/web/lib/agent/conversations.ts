import { createAdminClient } from "@/lib/supabase/admin";
import { primaryAddress, readPublishConfig } from "@/lib/publishing/config";
import { siteStateOf } from "@/lib/publishing/status";
import { planLimits, type PlanId } from "@/lib/plans";
import { resolveEffectiveQuota } from "@/lib/quotas";
import type { AgentPageSummary, AgentWebsiteSummary } from "./prompt";

type Admin = ReturnType<typeof createAdminClient>;

export type AgentMessageRole = "user" | "assistant" | "tool" | "system";

export type AgentConversation = {
  id: string;
  title: string;
  projectId: string | null;
  lastMessageAt: string;
  createdAt: string;
};

export type AgentMessage = {
  id: string;
  role: AgentMessageRole;
  content: string;
  credits: number;
  requestId: string | null;
  createdAt: string;
};

type ConversationRow = {
  id: string;
  title: string;
  project_id: string | null;
  last_message_at: string;
  created_at: string;
};

type MessageRow = {
  id: string;
  role: AgentMessageRole;
  content: string;
  credits: number | null;
  request_id: string | null;
  created_at: string;
};

function conversationFromRow(row: ConversationRow): AgentConversation {
  return {
    id: row.id,
    title: row.title,
    projectId: row.project_id,
    lastMessageAt: row.last_message_at,
    createdAt: row.created_at,
  };
}

function messageFromRow(row: MessageRow): AgentMessage {
  return {
    id: row.id,
    role: row.role,
    content: row.content,
    credits: Number(row.credits ?? 0),
    requestId: row.request_id,
    createdAt: row.created_at,
  };
}

export function titleFromMessage(content: string): string {
  const text = content.replace(/\s+/g, " ").trim();
  if (!text) return "New chat";
  return text.length > 60 ? `${text.slice(0, 57)}...` : text;
}

export async function listAgentConversations(
  admin: Admin,
  teamId: string,
  userId: string,
  limit = 30,
): Promise<AgentConversation[]> {
  const { data, error } = await admin
    .from("agent_conversations")
    .select("id, title, project_id, last_message_at, created_at")
    .eq("team_id", teamId)
    .eq("user_id", userId)
    .order("last_message_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return ((data ?? []) as ConversationRow[]).map(conversationFromRow);
}

export async function getAgentConversation(
  admin: Admin,
  id: string,
  teamId: string,
  userId: string,
): Promise<AgentConversation | null> {
  const { data, error } = await admin
    .from("agent_conversations")
    .select("id, title, project_id, last_message_at, created_at")
    .eq("id", id)
    .eq("team_id", teamId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return data ? conversationFromRow(data as ConversationRow) : null;
}

export async function createAgentConversation(
  admin: Admin,
  input: {
    teamId: string;
    userId: string;
    projectId?: string | null;
    wizardBrief?:object;
  },
): Promise<AgentConversation> {
  const { data, error } = await admin
    .from("agent_conversations")
    .insert({
      team_id: input.teamId,
      user_id: input.userId,
      project_id: input.projectId ?? null,
      ...(input.wizardBrief?{title:"Create a website",flow_state:{flow:"create_site",step:"collect",brief:input.wizardBrief}}:{}),
    })
    .select("id, title, project_id, last_message_at, created_at")
    .single();
  if (error || !data) throw error ?? new Error("AGENT_CONVERSATION_FAILED");
  return conversationFromRow(data as ConversationRow);
}

export async function listAgentMessages(
  admin: Admin,
  conversationId: string,
  limit = 200,
): Promise<AgentMessage[]> {
  const { data, error } = await admin
    .from("agent_messages")
    .select("id, role, content, credits, request_id, created_at")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return ((data ?? []) as MessageRow[]).reverse().map(messageFromRow);
}

export async function appendAgentMessage(
  admin: Admin,
  input: {
    conversationId: string;
    teamId: string;
    userId: string | null;
    role: AgentMessageRole;
    content: string;
    credits?: number;
    requestId?: string | null;
    toolName?: string | null;
    toolInput?: unknown;
    toolOutput?: unknown;
  },
): Promise<AgentMessage> {
  const { data, error } = await admin
    .from("agent_messages")
    .insert({
      conversation_id: input.conversationId,
      team_id: input.teamId,
      user_id: input.userId,
      role: input.role,
      content: input.content.slice(0, 20000),
      credits: Math.max(0, Math.round(input.credits ?? 0)),
      request_id: input.requestId ?? null,
      tool_name: input.toolName ?? null,
      tool_input: input.toolInput ?? null,
      tool_output: input.toolOutput ?? null,
    })
    .select("id, role, content, credits, request_id, created_at")
    .single();
  if (error || !data) throw error ?? new Error("AGENT_MESSAGE_FAILED");

  const patch: Record<string, unknown> = {
    last_message_at: new Date().toISOString(),
  };
  if (input.role === "user") {
    const { data: conversation } = await admin
      .from("agent_conversations")
      .select("title")
      .eq("id", input.conversationId)
      .maybeSingle();
    if (conversation?.title === "New chat") {
      patch.title = titleFromMessage(input.content);
    }
  }
  await admin
    .from("agent_conversations")
    .update(patch)
    .eq("id", input.conversationId);

  return messageFromRow(data as MessageRow);
}

export async function finishOpenRunsForConversation(
  admin: Admin,
  conversationId: string,
  status: "succeeded" | "failed" | "cancelled",
  errorCode: string | null = null,
): Promise<void> {
  const { error } = await admin
    .from("agent_runs")
    .update({
      status,
      error_code: errorCode,
      finished_at: new Date().toISOString(),
    })
    .eq("conversation_id", conversationId)
    .in("status", ["running", "queued"]);
  if (error) {
    console.error("[agent] could not finish open runs", conversationId, error);
  }
}

export async function startAgentRun(
  admin: Admin,
  input: {
    conversationId: string;
    teamId: string;
    userId: string;
  },
): Promise<{ ok: true; id: string } | { ok: false; code: "AI_BUSY" }> {
  const { data, error } = await admin
    .from("agent_runs")
    .insert({
      conversation_id: input.conversationId,
      team_id: input.teamId,
      user_id: input.userId,
      status: "running",
    })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23505") {
      const staleCutoff = new Date(Date.now() - 150_000).toISOString();
      const { data: expired } = await admin
        .from("agent_runs")
        .update({
          status: "failed",
          error_code: "AGENT_TIMEOUT",
          finished_at: new Date().toISOString(),
        })
        .eq("conversation_id", input.conversationId)
        .in("status", ["running", "queued"])
        .lt("created_at", staleCutoff)
        .select("id");
      if (expired && expired.length > 0) {
        const retry = await admin
          .from("agent_runs")
          .insert({
            conversation_id: input.conversationId,
            team_id: input.teamId,
            user_id: input.userId,
            status: "running",
          })
          .select("id")
          .single();
        if (!retry.error && retry.data) {
          return { ok: true, id: String(retry.data.id) };
        }
      }
      return { ok: false, code: "AI_BUSY" };
    }
    throw error;
  }
  return { ok: true, id: String(data.id) };
}

export async function finishAgentRun(
  admin: Admin,
  runId: string,
  input: {
    status: "succeeded" | "failed" | "cancelled";
    requestId?: string | null;
    errorCode?: string | null;
  },
): Promise<void> {
  const { error } = await admin
    .from("agent_runs")
    .update({
      status: input.status,
      request_id: input.requestId ?? null,
      error_code: input.errorCode ?? null,
      finished_at: new Date().toISOString(),
    })
    .eq("id", runId);
  if (error) console.error("[agent] could not finish run", runId, error);
}

export async function getAgentBalance(
  admin: Admin,
  teamId: string,
): Promise<number> {
  const { data, error } = await admin.rpc("ai_balance", { p_team: teamId });
  if (error) return 0;
  const value =
    data && typeof data === "object"
      ? (data as Record<string, unknown>)
      : {};
  const total = Number(value.total ?? 0);
  return Number.isFinite(total) && total > 0 ? total : 0;
}

export type AgentProjectContext = {
  projectName?: string;
  siteState?: string;
  published?: boolean;
  hasUnpublishedChanges?: boolean;
  pageCount?: number;
  primaryAddress?: string;
  tagline?: string;
};

export async function getAgentProjectContext(
  admin: Admin,
  teamId: string,
  projectId: string,
): Promise<AgentProjectContext | null> {
  if (!(await verifyAgentProject(admin, teamId, projectId))) return null;

  const config = readPublishConfig();
  const [{ data: project }, { data: pages }] = await Promise.all([
    admin
      .from("projects")
      .select(
        "name,status,subdomain,primary_host,settings,review_state,suspended_at",
      )
      .eq("id", projectId)
      .maybeSingle(),
    admin
      .from("pages")
      .select("id,title,path,is_homepage")
      .eq("project_id", projectId)
      .order("position", { ascending: true }),
  ]);
  if (!project) return null;

  const published = project.status === "published";
  const { data: hasChangesData } = await admin.rpc(
    "project_has_unpublished_changes",
    { p_project_id: projectId },
  );
  const hasChanges = Boolean(hasChangesData);
  const { data: liveRow } = await admin
    .from("publishes")
    .select("status")
    .eq("project_id", projectId)
    .eq("status", "live")
    .maybeSingle();
  const hasLiveVersion = Boolean(liveRow);

  const settings =
    project.settings && typeof project.settings === "object"
      ? (project.settings as Record<string, unknown>)
      : {};
  const tagline =
    typeof settings.tagline === "string" ? settings.tagline : undefined;

  return {
    projectName: project.name,
    siteState: siteStateOf({
      published,
      hasLiveVersion,
      hasChanges,
      reviewState: project.review_state,
      suspendedAt: project.suspended_at,
    }),
    published,
    hasUnpublishedChanges: hasChanges,
    pageCount: Array.isArray(pages) ? pages.length : 0,
    primaryAddress: primaryAddress(
      config,
      project.subdomain,
      project.primary_host ?? null,
    ),
    tagline,
  };
}

export async function verifyAgentProject(
  admin: Admin,
  teamId: string,
  projectId: string | null | undefined,
): Promise<boolean> {
  if (!projectId) return true;
  const { data } = await admin
    .from("projects")
    .select("team_id, deleted_at")
    .eq("id", projectId)
    .maybeSingle();
  return Boolean(data && data.team_id === teamId && !data.deleted_at);
}

export type AgentTeamResources = {
  planId: PlanId;
  planName: string;
  credits: number;
  activeWebsites: number;
  maxWebsites: number | null;
  maxPagesPerSite: number | null;
  maxPlugins: number | null;
  storageMb: number | null;
  customDomainAllowed: boolean;
  websites: AgentWebsiteSummary[];
  pages?: AgentPageSummary[];
};

export async function getAgentTeamResources(
  admin: Admin,
  teamId: string,
  planId: PlanId,
  projectId?: string | null,
): Promise<AgentTeamResources> {
  const plan = planLimits(planId);
  const [credits, quota, sitesResult, pagesResult] = await Promise.all([
    getAgentBalance(admin, teamId),
    resolveEffectiveQuota(admin, teamId, planId),
    admin
      .from("projects")
      .select("id, name, subdomain, status")
      .eq("team_id", teamId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(25),
    projectId
      ? admin
          .from("pages")
          .select("id, title, path, is_homepage, revision")
          .eq("project_id", projectId)
          .order("position", { ascending: true })
          .limit(30)
      : Promise.resolve({ data: null }),
  ]);

  const websites: AgentWebsiteSummary[] = Array.isArray(sitesResult.data)
    ? sitesResult.data.map((row) => ({
        id: String(row.id),
        name: String(row.name ?? ""),
        subdomain: String(row.subdomain ?? ""),
        status: String(row.status ?? "draft"),
      }))
    : [];

  const pages: AgentPageSummary[] | undefined = Array.isArray(pagesResult.data)
    ? pagesResult.data.map((row) => ({
        id: String(row.id),
        title: String(row.title ?? ""),
        path: String(row.path ?? "/"),
        isHomepage: Boolean(row.is_homepage),
        revision: Number(row.revision ?? 0),
      }))
    : undefined;

  return {
    planId,
    planName: plan.name,
    credits,
    activeWebsites: Math.max(quota.active_sites, websites.length),
    maxWebsites: quota.max_websites,
    maxPagesPerSite: plan.maxPagesPerSite,
    maxPlugins: plan.maxPlugins,
    storageMb: plan.storageMb,
    customDomainAllowed: plan.customDomainAllowed,
    websites,
    pages,
  };
}
