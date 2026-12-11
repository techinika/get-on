import { beforeEach, describe, expect, it, vi } from "vitest";

const PROJ_1 = "11111111-1111-4111-8111-111111111111";
const PROJ_OTHER = "22222222-2222-4222-8222-222222222222";
const PAGE_1 = "33333333-3333-4333-8333-333333333333";
const VERSION_1 = "44444444-4444-4444-8444-444444444444";
const MSG_1 = "55555555-5555-4555-8555-555555555555";
const ACTION_1 = "66666666-6666-4666-8666-666666666666";
const CONV_1 = "77777777-7777-4777-8777-777777777777";

const mockState = vi.hoisted(() => ({
  actor: {
    userId: "user-1",
    teamId: "team-1",
    role: "owner" as "owner" | "admin" | "editor" | "viewer",
    planId: "pro" as const,
  } as {
    userId: string;
    teamId: string;
    role: "owner" | "admin" | "editor" | "viewer";
    planId: "free" | "starter" | "pro";
  } | null,
  projects: new Map<string, { id: string; team_id: string; name: string; subdomain: string; primary_host: string | null; deleted_at: string | null }>(),
  conversationProjectId: null as string | null,
  pages: new Map<string, { id: string; project_id: string; title: string; path: string; is_homepage: boolean; blocks: unknown[]; seo_title?: string | null; seo_description?: string | null; hide_from_search?: boolean }>(),
  messages: new Map<string, { id: string; project_id: string; replied: boolean; email: string; name: string }>(),
  pendingInserts: [] as Array<Record<string, unknown>>,
  pendingActionRow: null as Record<string, unknown> | null,
  pendingStatusUpdates: [] as Array<{ id: string; status: string }>,
  deletedPageIds: [] as string[],
  publishedCalls: [] as string[],
  unpublishedCalls: [] as string[],
  appendedMessages: [] as Array<Record<string, unknown>>,
}));

vi.mock("@/lib/agent/auth", () => ({
  getAgentActor: async () => mockState.actor,
  canUseAssistant: (role: string) => role === "owner" || role === "admin" || role === "editor",
}));

vi.mock("@/lib/agent/settings", () => ({
  getAssistantFeature: async () => ({ enabled: true, turnCapCredits: 5 }),
}));

vi.mock("@/lib/publishing/service", () => {
  class PublishError extends Error {
    code: string;
    constructor(code: string) {
      super(code);
      this.code = code;
    }
  }
  return {
    PublishError,
    publishProject: async (ctx: { project: { id: string } }) => {
      mockState.publishedCalls.push(ctx.project.id);
    },
    unpublishProject: async (ctx: { project: { id: string } }) => {
      mockState.unpublishedCalls.push(ctx.project.id);
    },
  };
});

vi.mock("@/lib/activity", () => ({
  logActivity: async () => undefined,
}));

vi.mock("@/lib/security/events", () => ({
  recordSecurityEvent: async () => undefined,
}));

vi.mock("@/lib/email/send", () => ({
  sendEmail: async () => ({ status: "sent" }),
}));

vi.mock("@/lib/agent/conversations", () => ({
  verifyAgentProject: async (_admin: unknown, teamId: string, projectId: string | null | undefined) => {
    if (!projectId) return true;
    const p = mockState.projects.get(projectId);
    return Boolean(p && p.team_id === teamId && !p.deleted_at);
  },
  getAgentTeamResources: async () => ({}),
  appendAgentMessage: async (_admin: unknown, msg: Record<string, unknown>) => {
    mockState.appendedMessages.push(msg);
  },
  finishOpenRunsForConversation: async () => undefined,
}));

function buildDb() {
  const from = (table: string) => {
    if (table === "projects") {
      return {
        select: () => ({
          eq: (_c: string, id: string) => ({
            maybeSingle: async () => ({ data: mockState.projects.get(id) ?? null }),
          }),
        }),
      };
    }
    if (table === "pages") {
      return {
        select: () => ({
          eq: (_c: string, val: string) => ({
            maybeSingle: async () => ({ data: mockState.pages.get(val) ?? null }),
            then: (resolve: (v: { data: unknown[] }) => unknown) => {
              const rows = [...mockState.pages.values()].filter((p) => p.project_id === val);
              return Promise.resolve({ data: rows }).then(resolve);
            },
          }),
        }),
        update: () => ({
          eq: () => ({
            eq: async () => ({ error: null }),
          }),
        }),
        delete: () => ({
          eq: async (_c: string, id: string) => {
            mockState.deletedPageIds.push(id);
            mockState.pages.delete(id);
            return { error: null };
          },
        }),
      };
    }
    if (table === "project_settings") {
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null }),
          }),
        }),
      };
    }
    if (table === "contact_messages") {
      return {
        select: () => ({
          eq: (_c: string, id: string) => ({
            maybeSingle: async () => ({ data: mockState.messages.get(id) ?? null }),
          }),
        }),
      };
    }
    if (table === "page_versions") {
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { id: VERSION_1, page_id: PAGE_1 } }),
          }),
        }),
      };
    }
    if (table === "publishes") {
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { id: "pub-1" } }),
            }),
          }),
        }),
      };
    }
    if (table === "agent_pending_actions") {
      return {
        insert: (row: Record<string, unknown>) => {
          mockState.pendingInserts.push(row);
          return {
            select: () => ({
              single: async () => ({ data: { id: ACTION_1 }, error: null }),
            }),
          };
        },
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: mockState.pendingActionRow,
              error: null,
            }),
          }),
        }),
        update: (patch: { status: string }) => ({
          eq: async (_c: string, id: string) => {
            mockState.pendingStatusUpdates.push({ id, status: patch.status });
            return { error: null };
          },
        }),
      };
    }
    if (table === "agent_conversations") {
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: { project_id: mockState.conversationProjectId } }),
              }),
            }),
          }),
        }),
      };
    }
    return {
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }),
    };
  };

  return {
    from,
    channel: () => ({ send: async () => undefined }),
  };
}

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => buildDb(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => buildDb(),
}));

import { assistantTools } from "@/lib/agent/tools";
import { POST as confirmActionPost } from "@/app/api/agent/actions/[id]/confirm/route";

describe("agent project scoping and pending confirmations", () => {
  const ctx = {
    admin: {} as never,
    teamId: "team-1",
    userId: "user-1",
    conversationId: CONV_1,
    actorUserId: "user-1",
  };

  beforeEach(() => {
    mockState.actor = { userId: "user-1", teamId: "team-1", role: "owner", planId: "pro" };
    mockState.projects = new Map([
      [PROJ_1, { id: PROJ_1, team_id: "team-1", name: "My Bakery", subdomain: "mybakery", primary_host: null, deleted_at: null }],
      [PROJ_OTHER, { id: PROJ_OTHER, team_id: "team-other", name: "Other Site", subdomain: "other", primary_host: null, deleted_at: null }],
    ]);
    mockState.pages = new Map([
      [PAGE_1, { id: PAGE_1, project_id: PROJ_1, title: "About", path: "/about", is_homepage: false, blocks: [] }],
    ]);
    mockState.messages = new Map([
      [MSG_1, { id: MSG_1, project_id: PROJ_1, replied: false, email: "customer@example.com", name: "Pat" }],
    ]);
    mockState.conversationProjectId = PROJ_1;
    mockState.pendingInserts = [];
    mockState.pendingActionRow = null;
    mockState.pendingStatusUpdates = [];
    mockState.deletedPageIds = [];
    mockState.publishedCalls = [];
    mockState.unpublishedCalls = [];
    mockState.appendedMessages = [];
  });

  it("blocks cross-team project access and mismatched update_seo projectId", async () => {
    mockState.conversationProjectId = PROJ_OTHER;
    const getSiteRes = await assistantTools.get_site_settings.execute({}, ctx);
    expect(getSiteRes).toEqual({ ok: true, data: null });

    const crossPublish = await assistantTools.publish_site.execute({ projectId: PROJ_OTHER }, ctx);
    expect(crossPublish).toMatchObject({ ok: false, code: "NOT_FOUND" });

    const seoMismatch = await assistantTools.update_seo.execute(
      { projectId: PROJ_OTHER, pageId: PAGE_1, seoTitle: "Hack" },
      ctx,
    );
    expect(seoMismatch).toMatchObject({ ok: false, code: "NOT_FOUND" });
  });

  it("queues confirmation actions for destructive and publishing tools without immediate execution", async () => {
    const delRes = await assistantTools.delete_page.execute({ pageId: PAGE_1 }, ctx);
    expect(delRes.ok).toBe(true);
    if (delRes.ok) expect(delRes.confirmation?.tool).toBe("delete_page");
    expect(mockState.deletedPageIds).toEqual([]);

    const pubRes = await assistantTools.publish_site.execute({ projectId: PROJ_1 }, ctx);
    expect(pubRes.ok).toBe(true);
    if (pubRes.ok) expect(pubRes.confirmation?.tool).toBe("publish_site");
    expect(mockState.publishedCalls).toEqual([]);

    const unpubRes = await assistantTools.unpublish_site.execute({ projectId: PROJ_1 }, ctx);
    expect(unpubRes.ok).toBe(true);
    if (unpubRes.ok) expect(unpubRes.confirmation?.tool).toBe("unpublish_site");
    expect(mockState.unpublishedCalls).toEqual([]);

    const restoreRes = await assistantTools.restore_version.execute({ versionId: VERSION_1 }, ctx);
    expect(restoreRes.ok).toBe(true);
    if (restoreRes.ok) expect(restoreRes.confirmation?.tool).toBe("restore_version");

    const replyRes = await assistantTools.send_reply.execute(
      { messageId: MSG_1, draftText: "Thanks for reaching out!" },
      ctx,
    );
    expect(replyRes.ok).toBe(true);
    if (replyRes.ok) expect(replyRes.confirmation?.tool).toBe("send_reply");

    const genPageRes = await assistantTools.generate_page.execute(
      { projectId: PROJ_1, brief: "Create an FAQ page", title: "FAQ" },
      ctx,
    );
    expect(genPageRes.ok).toBe(true);
    if (genPageRes.ok) expect(genPageRes.confirmation?.tool).toBe("generate_page");
    expect(mockState.pendingInserts).toHaveLength(6);
  });

  it("executes queued delete_page on confirmation and rejects unauthorized viewers", async () => {
    mockState.pendingActionRow = {
      id: ACTION_1,
      conversation_id: CONV_1,
      tool_name: "delete_page",
      arguments: { pageId: PAGE_1 },
      status: "pending",
      expires_at: new Date(Date.now() + 60_000).toISOString(),
      user_id: "user-1",
      team_id: "team-1",
    };

    mockState.actor = { userId: "user-1", teamId: "team-1", role: "viewer", planId: "pro" };
    const viewerRes = await confirmActionPost(
      new Request(`https://app.get-on.tech/api/agent/actions/${ACTION_1}/confirm`, { method: "POST" }),
      { params: Promise.resolve({ id: ACTION_1 }) },
    );
    expect(viewerRes.status).toBe(403);
    expect(mockState.deletedPageIds).toEqual([]);

    mockState.actor = { userId: "user-1", teamId: "team-1", role: "owner", planId: "pro" };
    const confirmRes = await confirmActionPost(
      new Request(`https://app.get-on.tech/api/agent/actions/${ACTION_1}/confirm`, { method: "POST" }),
      { params: Promise.resolve({ id: ACTION_1 }) },
    );
    expect(confirmRes.status).toBe(200);
    expect(await confirmRes.json()).toMatchObject({
      ok: true,
      tool: "delete_page",
      data: { pageId: PAGE_1 },
    });
    expect(mockState.deletedPageIds).toEqual([PAGE_1]);
    expect(mockState.pendingStatusUpdates).toEqual([{ id: ACTION_1, status: "executed" }]);
  });
});
