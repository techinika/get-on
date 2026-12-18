import { beforeEach, describe, expect, it, vi } from "vitest";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const mockState = vi.hoisted(() => ({
  insertedPages: [] as Array<Record<string, unknown>>,
  insertedProjects: [] as Array<Record<string, unknown>>,
  deletedProjects: [] as string[],
  pageInsertError: null as { message: string } | null,
  throwOnCreateSite: false,
  pendingRow: null as Record<string, unknown> | null,
  statusUpdates: [] as Array<{ id: string; status: string }>,
}));

vi.mock("@/lib/agent/auth", () => ({
  getAgentActor: async () => ({
    userId: "user-1",
    teamId: "11111111-1111-4111-8111-111111111111",
    teamName: "Harbor Coffee",
    role: "owner",
    planId: "free",
  }),
  canUseAssistant: () => true,
}));

vi.mock("@/lib/agent/settings", () => ({
  getAssistantFeature: async () => ({ enabled: true, turnCapCredits: 5 }),
}));

vi.mock("@/lib/team", () => ({
  planLimits: () => ({
    id: "free",
    name: "Free",
    priceMonthlyUsd: 0,
    maxProjects: 3,
    maxPublished: 1,
    maxPagesPerProject: 5,
    maxTeamMembers: 1,
    aiMonthlyCredits: 0,
    customDomains: false,
  }),
}));

vi.mock("@/lib/quotas", () => ({
  checkWebsiteCreateRateLimit: async () => ({ ok: true }),
  extractQuotaErrorCode: () => null,
  resolveEffectiveQuota: async () => ({ maxProjects: 3 }),
  syncTeamPlanCache: async () => undefined,
}));

vi.mock("@/lib/ai/template-fill", () => ({
  fillTemplateTextWithAi: async () => ({ ok: true, credits: 2 }),
}));

vi.mock("@/lib/activity/log", () => ({
  logTeamActivity: async () => undefined,
}));

vi.mock("@/lib/project-activity", () => ({
  invalidateQuickFind: async () => undefined,
}));

vi.mock("@/lib/activity", () => ({
  logActivity: async () => undefined,
}));

vi.mock("@/lib/agent/conversations", () => ({
  verifyAgentProject: async () => true,
  getAgentTeamResources: async () => ({}),
  appendAgentMessage: async () => undefined,
  finishOpenRunsForConversation: async () => undefined,
}));

vi.mock("@/lib/publishing/service", () => ({
  PublishError: class PublishError extends Error {
    code = "PUBLISH_FAILED";
  },
  publishProject: async () => undefined,
  unpublishProject: async () => undefined,
}));

vi.mock("@/lib/email/send", () => ({
  sendEmail: async () => ({ status: "sent" }),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: "user-1" } } }),
    },
    rpc: async () => ({ data: null, error: null }),
  }),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (name: string,args:{p_draft: {id:string;pages:Record<string,unknown>[]}}) => {
      if(name==="queue_site_generation"){
        if(mockState.pageInsertError)return {error:mockState.pageInsertError,data:null};
        mockState.insertedProjects.push(args.p_draft);
        mockState.insertedPages.push(...args.p_draft.pages);
        return {data:args.p_draft.id,error:null};
      }
      if (name === "is_subdomain_available") return { data: true, error: null };
      return { data: null, error: null };
    },
    from: (table: string) => {
      if(table==="plans")return {select:()=>({eq:()=>({single:async()=>({data:{max_plugins:1,max_pages_per_site:4}})})})};
      if(table==="site_generation_jobs")return {select:()=>({eq(){return this;},maybeSingle:async()=>({data:null})})};
      if(table==="ai_design_reports")return {insert:async()=>({})};
      if (table === "projects") {
        return {
          insert: (row: Record<string, unknown>) => {
            mockState.insertedProjects.push(row);
            return {
              select: () => ({
                single: async () => ({
                  data: {
                    id: row.id ?? "99999999-9999-4999-8999-999999999999",
                    name: row.name ?? "Harbor Coffee",
                    subdomain: row.subdomain ?? "harbor-coffee",
                    status: row.status ?? "draft",
                  },
                  error: null,
                }),
              }),
            };
          },
          delete: () => ({
            eq: async (_col: string, id: string) => {
              mockState.deletedProjects.push(id);
              return { error: null };
            },
          }),
        };
      }
      if (table === "project_settings") {
        return {
          upsert: async () => ({ error: null }),
        };
      }
      if (table === "pages") {
        return {
          insert: async (rows: Array<Record<string, unknown>>) => {
            mockState.insertedPages.push(...rows);
            return { error: mockState.pageInsertError };
          },
        };
      }
      if (table === "agent_conversations") {
        return {
          update: () => ({
            eq: () => ({
              eq: async () => ({ error: null }),
            }),
          }),
        };
      }
      if (table === "agent_pending_actions") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: mockState.pendingRow,
                error: null,
              }),
            }),
          }),
          update: (patch: { status: string }) => ({
            eq: async (_c: string, id: string) => {
              mockState.statusUpdates.push({ id, status: patch.status });
              return { error: null };
            },
          }),
        };
      }
      return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }),
      };
    },
  }),
}));

import { EMPTY_DESIGN_PREFS } from "@/lib/ai/design-prefs";
import { createAdminClient } from "@/lib/supabase/admin";
import * as siteGeneration from "@/lib/agent/site-generation";
import { POST as confirmActionPost } from "@/app/api/agent/actions/[id]/confirm/route";

const ACTOR = {
  userId: "user-1",
  teamId: "11111111-1111-4111-8111-111111111111",
  teamName: "Harbor Coffee",
  role: "owner" as const,
  planId: "free" as const,
};

describe("createSiteFromBrief and assistant confirm error resilience", () => {
  beforeEach(() => {
    mockState.insertedPages = [];
    mockState.insertedProjects = [];
    mockState.deletedProjects = [];
    mockState.pageInsertError = null;
    mockState.throwOnCreateSite = false;
    mockState.statusUpdates = [];
    mockState.pendingRow = {
      id: "66666666-6666-4666-8666-666666666666",
      conversation_id: "77777777-7777-4777-8777-777777777777",
      tool_name: "generate_site",
      arguments: {},
      status: "pending",
      expires_at: new Date(Date.now() + 60_000).toISOString(),
      user_id: "user-1",
      team_id: "11111111-1111-4111-8111-111111111111",
    };
  });

  it("remaps every template page ID to a valid UUID before inserting pages", async () => {
    const result = await siteGeneration.createSiteFromBrief(
      createAdminClient(),
      ACTOR,
      "77777777-7777-4777-8777-777777777777",
      {
        name: "Harbor Coffee",
        address: "harbor-coffee",
        businessType: "Cafe & Bakery",
        about: "Specialty espresso and sourdough pastries.",
        style: "warm",
        designPrefs: EMPTY_DESIGN_PREFS,
        contact: { phone: "", email: "hello@harbor.test", address: "" },
        includeContactForm: true,
      },
    );

    expect(result.ok).toBe(true);
    expect(mockState.insertedProjects).toHaveLength(1);
    expect(result).toMatchObject({ai:{status:"queued"}});
    expect(mockState.insertedProjects[0]?.plugins).toEqual(["contact"]);
    expect(mockState.insertedPages.length).toBeGreaterThan(0);
    for (const page of mockState.insertedPages) {
      expect(String(page.id)).toMatch(UUID_RE);
    }
  });

  it("does not issue a separate delete when the creation transaction fails", async () => {
    mockState.pageInsertError = { message: "invalid input syntax for type uuid" };

    const result = await siteGeneration.createSiteFromBrief(
      createAdminClient(),
      ACTOR,
      "77777777-7777-4777-8777-777777777777",
      {
        name: "Harbor Coffee",
        address: "harbor-coffee-2",
        businessType: "Cafe & Bakery",
        about: "Specialty espresso and sourdough pastries.",
        style: null,
        designPrefs: EMPTY_DESIGN_PREFS,
        contact: { phone: "", email: "", address: "" },
        includeContactForm: false,
      },
    );

    expect(result).toMatchObject({ ok: false, code: "AGENT_CREATE_FAILED" });
    expect(mockState.deletedProjects).toHaveLength(0);
  });

  it("returns structured JSON errors from confirm route when required fields or runtime calls fail", async () => {
    const res = await confirmActionPost(
      new Request("https://app.get-on.tech/api/agent/actions/66666666-6666-4666-8666-666666666666/confirm", {
        method: "POST",
      }),
      { params: Promise.resolve({ id: "66666666-6666-4666-8666-666666666666" }) },
    );

    expect(res.status).toBe(409);
    const body = (await res.json()) as { error?: string; message?: string };
    expect(body.error).toBe("MISSING_BRIEF");
    expect(body.message).toBeTruthy();

    const createSpy = vi
      .spyOn(siteGeneration, "createSiteFromBrief")
      .mockRejectedValueOnce(new Error("boom"));
    mockState.pendingRow!.arguments = {
      brief: {
        name: "Harbor Coffee",
        address: "harbor-coffee-3",
        businessType: "Cafe",
        about: "Coffee roastery",
        style: null,
        designPrefs: EMPTY_DESIGN_PREFS,
        contact: { phone: "", email: "", address: "" },
        includeContactForm: false,
      },
    };

    const crashRes = await confirmActionPost(
      new Request("https://app.get-on.tech/api/agent/actions/66666666-6666-4666-8666-666666666666/confirm", {
        method: "POST",
      }),
      { params: Promise.resolve({ id: "66666666-6666-4666-8666-666666666666" }) },
    );
    createSpy.mockRestore();

    expect(crashRes.status).toBe(500);
    const crashBody = (await crashRes.json()) as { error?: string; message?: string };
    expect(crashBody.error).toBe("CONFIRM_FAILED");
    expect(crashBody.message).toContain("confirm that action");
  });
});
