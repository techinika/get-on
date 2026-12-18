import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { normalizeAddress, validateAddress } from "@/lib/address";
import { getCreateSiteDraftPreview, type CreateSiteDraftPreview } from "@/lib/agent/site-draft";
import { getAgentActor, type AgentActor } from "@/lib/agent/auth";
import { getAgentTeamResources, verifyAgentProject } from "@/lib/agent/conversations";
import { getAssistantFeature } from "@/lib/agent/settings";
import { type ToolContext, type ToolExecutor } from "@/lib/agent/loop";
import { runTask } from "@/lib/ai/pipeline";
import { publishProject, unpublishProject, PublishError } from "@/lib/publishing/service";
import { logActivity } from "@/lib/activity";
import { sendEmail } from "@/lib/email/send";
import { recordSecurityEvent } from "@/lib/security/events";
import { can } from "@/lib/permissions";
import { friendlyError } from "@/lib/errors";
import { planLimits } from "@/lib/plans";
import { extractQuotaErrorCode } from "@/lib/quotas";
import { templateAvailable } from "@/lib/templates/catalog";
import { AI_TASKS } from "@get-on/ai";
import {
  collectContentBlocks,
  isPageContentV5,
  pageFromBlocks,
  replaceNode,
  richTextFromPlain,
  richTextToPlain,
  validateContent,
  validateContentV5,
  type Block,
  type RichNode,
} from "@get-on/blocks";
import { PLUGIN_MANIFESTS } from "@get-on/plugins";
import { quoteSite } from "./site-generation";
import { DESIGN_STYLES, DESIGN_SECTIONS, parseDesignPrefs } from "@/lib/ai/design-prefs";
import { TEMPLATE_CATALOG } from "@get-on/templates/catalog";
import { activateSubscribePlugin } from "@/lib/subscribe/store";
import type { SubscribeFieldConfig } from "@/lib/subscribe/types";
import { normalizeSubscribeFieldConfig } from "@/lib/subscribe/validation";

const EXPIRY_MS = 60 * 60 * 1000;

type FlowState = {
  flow?: string;
  step?: string;
  brief?: Record<string, unknown>;
  missing?: string[];
  projectId?: string | null;
};

function readFlowState(value: unknown): FlowState {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as FlowState;
  }
  return {};
}

function flowMissing(brief: Record<string, unknown>): string[] {
  const missing: string[] = [];
  if (!brief.name) missing.push("business name");
  if (!brief.address) missing.push("web address");
  if (!brief.businessType) missing.push("business type");
  if (!brief.about) missing.push("a few words about your business");
  if (!brief.style) missing.push("a style");
  return missing;
}

function toSiteBrief(brief: Record<string, unknown>): SiteBrief {
  return {
    name: String(brief.name ?? "").trim(),
    customPages:Array.isArray(brief.customPages)?brief.customPages:undefined,
    homeSections:Array.isArray(brief.homeSections)?brief.homeSections:undefined,
    address: normalizeAddress(String(brief.address ?? "").trim()),
    businessType: String(brief.businessType ?? "").trim(),
    about: String(brief.about ?? "").trim(),
    style: brief.style ? String(brief.style) : null,
    designPrefs:
      brief.designPrefs && typeof brief.designPrefs === "object" && !Array.isArray(brief.designPrefs)
        ? (brief.designPrefs as Record<string, unknown>)
        : {},
    contact: brief.contact && typeof brief.contact === "object"
      ? {
          phone: String((brief.contact as Record<string, unknown>).phone ?? ""),
          email: String((brief.contact as Record<string, unknown>).email ?? ""),
          address: String((brief.contact as Record<string, unknown>).address ?? ""),
        }
      : { phone: "", email: "", address: "" },
    includeContactForm: typeof brief.includeContactForm === "boolean" ? brief.includeContactForm : undefined,
    includeSubscribeForm: typeof brief.includeSubscribeForm === "boolean" ? brief.includeSubscribeForm : undefined,
    showcase: typeof brief.showcase === "boolean" ? brief.showcase : undefined,
    designBrief: typeof brief.designBrief === "string" ? brief.designBrief : undefined,
    designLookIndex: typeof brief.designLookIndex === "number" ? brief.designLookIndex : undefined,
    ...(brief.subscribeFields && typeof brief.subscribeFields === "object"
      ? {
          subscribeFields: normalizeSubscribeFieldConfig(
            brief.subscribeFields as Partial<SubscribeFieldConfig>,
          ),
        }
      : {}),
  };
}

type SiteBrief = {
  customPages?:string[];
  homeSections?:UpdateCreateSiteBriefInput["homeSections"];
  name: string;
  address: string;
  businessType: string;
  about: string;
  style: string | null;
  designPrefs: Record<string, unknown>;
  contact: { phone: string; email: string; address: string };
  includeContactForm?: boolean;
  showcase?: boolean;
  designBrief?: string;
  designLookIndex?: number;
  includeSubscribeForm?: boolean;
  subscribeFields?: SubscribeFieldConfig;
};

const JSON_SCHEMA_OBJECT = { type: "object", properties: {}, additionalProperties: false };
const JSON_SCHEMA_STRING = { type: "string" };

function requireEditorOrAbove(role: string): boolean {
  return role === "owner" || role === "admin" || role === "editor";
}
function requireAdminOrOwner(role: string): boolean {
  return role === "owner" || role === "admin";
}

async function broadcastRun(ctx: ToolContext, event: string, payload: unknown): Promise<void> {
  try {
    const channel = createAdminClient().channel(`agent:${ctx.conversationId}`);
    await channel.send({
      type: "broadcast",
      event,
      payload,
    });
  } catch {
    // Realtime is best-effort; the client re-fetches on reconnect.
  }
}

function previewMessage(code: string): string {
  switch (code) {
    case "LIMIT_WEBSITES_REACHED":
      return "You have reached your plan’s website limit.";
    case "WEBSITE_CREATE_RATE":
      return "You’re creating websites too quickly. Try again later.";
    case "SUBDOMAIN_TAKEN":
      return "That web address is already taken.";
    case "TEMPLATE_PLAN_REQUIRED":
      return "That template is not available on your plan.";
    default: {
      const mapped = friendlyError(code);
      return mapped !== friendlyError("UNKNOWN")
        ? mapped
        : "We could not prepare the website.";
    }
  }
}

async function queuePendingAgentAction<
  TExtra extends Record<string, unknown> = Record<string, never>,
>(
  admin: ReturnType<typeof createAdminClient>,
  actor: AgentActor,
  ctx: ToolContext,
  options: {
    toolName: string;
    args: Record<string, unknown>;
    summary: string;
    risk: "low" | "medium" | "high";
    estimatedCredits?: number;
    extraData?: TExtra;
  },
) {
  const estimatedCredits = options.estimatedCredits ?? 0;
  const expiresAt = new Date(Date.now() + EXPIRY_MS).toISOString();
  const { data, error } = await admin
    .from("agent_pending_actions")
    .insert({
      conversation_id: ctx.conversationId,
      team_id: actor.teamId,
      user_id: actor.userId,
      tool_name: options.toolName,
      arguments: options.args,
      preview: { summary: options.summary },
      risk: options.risk,
      estimated_credits: estimatedCredits,
      status: "pending",
      expires_at: expiresAt,
    })
    .select("id")
    .single();
  if (error || !data) {
    return {
      ok: false as const,
      code: "AGENT_ACTION_FAILED",
      message: "We could not set up confirmation for that action.",
    };
  }
  const actionId = String(data.id);
  return {
    ok: true as const,
    data: {
      actionId,
      needsConfirmation: true,
      estimatedCredits,
      summary: options.summary,
      ...(options.extraData ?? ({} as TExtra)),
    },
    confirmation: {
      id: actionId,
      tool: options.toolName,
      summary: options.summary,
      estimatedCredits,
      expiresAt,
    },
  };
}

/* ---------------------------------------------------------------- */
/* Create-website tools                                             */
/* ---------------------------------------------------------------- */

export const updateCreateSiteBriefSchema = z.object({
  customPages:z.array(z.string().trim().min(1).max(60)).max(8).optional(),
  homeSections:z.array(z.enum(["features","services","image-text","text","steps","faq","gallery","menu","team","cta"])).max(10).optional(),
  name: z.string().max(120).optional(),
  address: z.string().max(80).optional(),
  businessType: z.string().max(80).optional(),
  about: z.string().max(3000).optional(),
  showcase: z.boolean().optional(),
  designBrief: z.string().max(1000).optional(),
  designLookIndex: z.number().int().min(0).max(2).optional(),
  style: z.string().optional().nullable(),
  designPrefs: z.record(z.string(), z.unknown()).optional().nullable(),
  contact: z
    .object({ phone: z.string().optional(), email: z.string().optional(), address: z.string().optional() })
    .optional(),
  includeContactForm: z.boolean().optional(),
  includeSubscribeForm: z.boolean().optional(),
  subscribeFields: z
    .object({
      showName: z.boolean().optional(),
      showEmail: z.boolean().optional(),
      showPhone: z.boolean().optional(),
    })
    .optional(),
});

export type UpdateCreateSiteBriefInput = z.infer<typeof updateCreateSiteBriefSchema>;

export const updateCreateSiteBrief: ToolExecutor<
  UpdateCreateSiteBriefInput,
  { missing: string[]; next: string | null; brief: Record<string, unknown>; complete: boolean }
> = {
  name: "update_create_site_brief",
  description: "Save or revise any part of the website brief, including custom layout, colors, sections, services, audience, goals and contact details. Select contact forms, newsletter signup or showcase when needed. Use false to opt out.",
  schema: updateCreateSiteBriefSchema,
  jsonSchema: {
    type: "object",
    properties: {
      name: JSON_SCHEMA_STRING,
      address: JSON_SCHEMA_STRING,
      businessType: JSON_SCHEMA_STRING,
      about: JSON_SCHEMA_STRING,
      style: JSON_SCHEMA_STRING,
      showcase: {type:"boolean"},designBrief:JSON_SCHEMA_STRING,designLookIndex:{type:"integer",minimum:0,maximum:2},
      customPages:{type:"array",description:"Ordered page names after Home. Use for a custom site map, respecting the plan.",items:JSON_SCHEMA_STRING},
      homeSections:{type:"array",description:"Custom homepage order between the main heading and forms.",items:{type:"string",enum:["features","services","image-text","text","steps","faq","gallery","menu","team","cta"]}},
      designPrefs: {type:"object",properties:{
        styles:{type:"array",items:{type:"string",enum:[...DESIGN_STYLES]}},
        include:{type:"array",items:{type:"string",enum:[...DESIGN_SECTIONS]}},
        exclude:{type:"array",items:{type:"string",enum:[...DESIGN_SECTIONS]}},
        primary:{type:"string",description:"Hex color #RRGGBB"},accent:JSON_SCHEMA_STRING,
        fontName:JSON_SCHEMA_STRING,fontFeel:JSON_SCHEMA_STRING,hero:JSON_SCHEMA_STRING,
        background:{type:"string",enum:["auto","light","dark"]},density:{type:"string",enum:["compact","comfortable","airy"]},corners:{type:"string",enum:["sharp","soft","round"]},buttonShape:{type:"string",enum:["square","soft","round","pill"]}
      }},
      contact: {
        type: "object",
        properties: {
          phone: JSON_SCHEMA_STRING,
          email: JSON_SCHEMA_STRING,
          address: JSON_SCHEMA_STRING,
        },
      },
      includeContactForm: { type: "boolean" },
      includeSubscribeForm: { type: "boolean" },
      subscribeFields: {
        type: "object",
        properties: {
          showName: { type: "boolean" },
          showEmail: { type: "boolean" },
          showPhone: { type: "boolean" },
        },
      },
    },
  },
  execute: async (input, ctx) => {
    const actor = await getAgentActor();
    if (!actor) {
      return { ok: false, code: "AUTH", message: "Please sign in again." };
    }
    if (!requireEditorOrAbove(actor.role)) {
      return { ok: false, code: "FORBIDDEN", message: "Only editors, admins and the owner can create websites." };
    }

    const fields = input as UpdateCreateSiteBriefInput;

    const admin = createAdminClient();
    const { data: conversation } = await admin
      .from("agent_conversations")
      .select("flow_state, title")
      .eq("id", ctx.conversationId)
      .eq("team_id", actor.teamId)
      .eq("user_id", actor.userId)
      .maybeSingle();
    if (!conversation) {
      return { ok: false, code: "AGENT_CONVERSATION_NOT_FOUND", message: "Chat not found." };
    }

    const flow = readFlowState(conversation.flow_state);
    const currentBrief = (flow.brief && typeof flow.brief === "object") ? (flow.brief as Record<string, unknown>) : {};
    const merged = { ...currentBrief, ...fields };

    const cleaned: Record<string, unknown> = {};
    if (merged.name) cleaned.name = String(merged.name).trim().slice(0, 120);
    if (merged.address) {
      const address = normalizeAddress(String(merged.address).trim());
      if (validateAddress(address).ok) cleaned.address = address;
    }
    if (merged.businessType) cleaned.businessType = String(merged.businessType).trim().slice(0, 80);
    if (merged.about) cleaned.about = String(merged.about).trim().slice(0, 3000);
    cleaned.showcase=merged.showcase;
    cleaned.homeSections=merged.homeSections;
    cleaned.customPages=merged.customPages;
    cleaned.designBrief=merged.designBrief;
    cleaned.designLookIndex=merged.designLookIndex;
    if (merged.style !== undefined) cleaned.style = merged.style;
    if (merged.designPrefs !== undefined) cleaned.designPrefs = parseDesignPrefs({...currentBrief.designPrefs as object,...fields.designPrefs});
    if (merged.contact !== undefined) cleaned.contact = {...currentBrief.contact as object,...fields.contact};
    if (merged.includeContactForm !== undefined) cleaned.includeContactForm = merged.includeContactForm;
    if (merged.includeSubscribeForm !== undefined) cleaned.includeSubscribeForm = merged.includeSubscribeForm;
    if (merged.subscribeFields !== undefined) cleaned.subscribeFields = merged.subscribeFields;

    const missing = flowMissing(cleaned);
    const complete = missing.length === 0;

    const flowState: FlowState = {
      flow: "create_site",
      step: complete ? "brief" : "collect",
      brief: cleaned,
      missing,
      projectId: flow.projectId ?? null,
    };

    const { error } = await admin
      .from("agent_conversations")
      .update({ flow_state: flowState, title: conversation.title })
      .eq("id", ctx.conversationId);
    if (error) {
      return { ok: false, code: "AGENT_UPDATE_FAILED", message: "We could not save your answers." };
    }

    const step = flowState.step;

    let next: string | null = null;
    if (!complete) {
      const field = missing[0];
      next =
        field === "business name"
          ? "What should your website be called?"
          : field === "web address"
            ? "Which web address would you like (something.get-on.tech)?"
            : field === "business type"
              ? "What kind of business is it?"
              : field === "a few words about your business"
                ? "Tell me a little about your business."
                : "Which style fits your business?";
    }

    await recordSecurityEvent({
      userId: actor.userId,
      teamId: actor.teamId,
      category: "account",
      event: "agent.update_create_site_brief",
      severity: "info",
      summary: "Assistant updated website brief",
      meta: { step, missingCount: missing.length },
      visibleToUser: true,
    });

    return { ok: true, data: { missing, next, brief: cleaned, complete } };
  },
};

export const generateSiteSchema = z.object({
  confirm: z.boolean().optional(),
});

export const generateSite: ToolExecutor<
  z.infer<typeof generateSiteSchema>,
  { actionId: string | null; preview: CreateSiteDraftPreview | null; needsConfirmation: boolean; estimatedCredits: number }
> = {
  name: "generate_site",
  description: "Create a new website draft from the saved brief. Needs confirmation before it runs.",
  schema: generateSiteSchema,
  jsonSchema: {
    type: "object",
    properties: {
      confirm: { type: "boolean" },
    },
  },
  execute: async (input, ctx) => {
    const actor = await getAgentActor();
    if (!actor) {
      return { ok: false, code: "AUTH", message: "Please sign in again." };
    }

    const feature = await getAssistantFeature();
    if (!feature.enabled) {
      return { ok: false, code: "ASSISTANT_OFF", message: "The assistant is switched off." };
    }

    const admin = createAdminClient();
    const { data: conversation } = await admin
      .from("agent_conversations")
      .select("flow_state")
      .eq("id", ctx.conversationId)
      .eq("team_id", actor.teamId)
      .eq("user_id", actor.userId)
      .maybeSingle();
    if (!conversation) {
      return { ok: false, code: "AGENT_CONVERSATION_NOT_FOUND", message: "Chat not found." };
    }

    const flow = readFlowState(conversation.flow_state);
    const brief = (flow.brief && typeof flow.brief === "object") ? (flow.brief as Record<string, unknown>) : {};
    const missing = flowMissing(brief);
    if (missing.length > 0) {
      return { ok: false, code: "BRIEF_INCOMPLETE", message: `Still need: ${missing.join(", ")}.` };
    }

    const siteBrief = toSiteBrief(brief);
    const preview = await getCreateSiteDraftPreview(actor, {
      name: siteBrief.name,
      address: siteBrief.address,
      templateSlug: "starter",
    });
    if (!preview.ok) {
      return { ok: false, code: preview.code, message: previewMessage(preview.code) };
    }

    const plan = await quoteSite(admin,actor,siteBrief);
    const estimatedCredits = plan.budget;
    const summary=`Create “${siteBrief.name}” at ${siteBrief.address}.get-on.tech with ${plan.pages.length} page(s)${plan.plugins.length ? ` and ${plan.plugins.join(", ")}` : ""}.`;
    const sitePreview: CreateSiteDraftPreview = {
      ...preview.preview,
      credits: estimatedCredits,
      warnings: [
        "This creates a draft website with AI-written pages. It is not published yet.",
      ],
    };

    const expiresAt = new Date(Date.now() + EXPIRY_MS).toISOString();
    const { data, error } = await admin
      .from("agent_pending_actions")
      .insert({
        conversation_id: ctx.conversationId,
        team_id: actor.teamId,
        user_id: actor.userId,
        tool_name: "generate_site",
        arguments: { brief: siteBrief },
        preview: {...sitePreview,summary},
        risk: "medium",
        estimated_credits: estimatedCredits,
        status: "pending",
        expires_at: expiresAt,
      })
      .select("id")
      .single();
    if (error || !data) {
      return { ok: false, code: "AGENT_ACTION_FAILED", message: "We could not set up the website creation." };
    }

    return {
      ok: true,
      data: {
        actionId: String(data.id),
        preview: sitePreview,
        needsConfirmation: true,
        estimatedCredits,
      },
      confirmation: {
        id: String(data.id),
        tool: "generate_site",
        summary,
        estimatedCredits,
        expiresAt,
      },
    };
  },
};

/* ---------------------------------------------------------------- */
/* Read-only tools                                                  */
/* ---------------------------------------------------------------- */

export const getContextSchema = z.object({});

export const getContext: ToolExecutor<
  z.infer<typeof getContextSchema>,
  {
    route: string;
    project: { id: string; name: string; subdomain?: string; status?: string } | null;
    selection: string | null;
    plan: string;
    planName: string;
    credits: number;
    usage: { activeWebsites: number; maxWebsites: number | null };
    limits: {
      maxWebsites: number | null;
      maxPages: number | null;
      maxPlugins: number | null;
      storageMb: number | null;
      customDomainAllowed: boolean;
      customDomainsPerSite: number;
    };
    websites: Array<{ id: string; name: string; subdomain: string; status: string }>;
    pages?: Array<{ id: string; title: string; path: string; isHomepage: boolean; revision?: number }>;
  }
> = {
  name: "get_context",
  description: "Return the current route, project, websites, pages, plan, credits and limits.",
  schema: getContextSchema,
  jsonSchema: JSON_SCHEMA_OBJECT,
  execute: async (_input, ctx) => {
    const actor = await getAgentActor();
    if (!actor) {
      return { ok: false, code: "AUTH", message: "Please sign in again." };
    }
    const admin = createAdminClient();
    let pid: string | null = null;
    if (ctx.conversationId) {
      const { data: conv } = await admin
        .from("agent_conversations")
        .select("project_id")
        .eq("id", ctx.conversationId)
        .eq("team_id", actor.teamId)
        .eq("user_id", actor.userId)
        .maybeSingle();
      pid = conv?.project_id ?? null;
    }

    const resources = await getAgentTeamResources(admin, actor.teamId, actor.planId, pid);
    const plan = planLimits(actor.planId);
    const activeProject = pid
      ? resources.websites.find((site) => site.id === pid) ?? null
      : null;

    let project: { id: string; name: string; subdomain?: string; status?: string } | null =
      activeProject
        ? {
            id: activeProject.id,
            name: activeProject.name,
            subdomain: activeProject.subdomain,
            status: activeProject.status,
          }
        : null;
    if (!project && pid) {
      const { data: proj } = await admin
        .from("projects")
        .select("id, name, subdomain, status")
        .eq("id", pid)
        .eq("team_id", actor.teamId)
        .is("deleted_at", null)
        .maybeSingle();
      if (proj) {
        project = {
          id: proj.id,
          name: proj.name,
          subdomain: proj.subdomain,
          status: proj.status,
        };
      }
    }

    return {
      ok: true,
      data: {
        route: ctx.route ?? "",
        project,
        selection: null,
        plan: resources.planId,
        planName: resources.planName,
        credits: resources.credits,
        usage: {
          activeWebsites: resources.activeWebsites,
          maxWebsites: resources.maxWebsites,
        },
        limits: {
          maxWebsites: resources.maxWebsites,
          maxPages: resources.maxPagesPerSite,
          maxPlugins: resources.maxPlugins,
          storageMb: resources.storageMb,
          customDomainAllowed: resources.customDomainAllowed,
          customDomainsPerSite: plan.customDomainsPerSite,
        },
        websites: resources.websites,
        ...(resources.pages ? { pages: resources.pages } : {}),
      },
    };
  },
};

export const getPageSchema = z.object({
  pageId: z.string().uuid(),
});

export const getPage: ToolExecutor<z.infer<typeof getPageSchema>, { page: { id: string; title: string; path: string; blocks: unknown; seoTitle: string | null; seoDescription: string | null; revision: number } | null }> = {
  name: "get_page",
  description: "Read a page's title, path, blocks and SEO.",
  schema: getPageSchema,
  jsonSchema: {
    type: "object",
    properties: { pageId: JSON_SCHEMA_STRING },
    required: ["pageId"],
  },
  execute: async (input) => {
    const actor = await getAgentActor();
    if (!actor) return { ok: false, code: "AUTH", message: "Please sign in again." };
    const fields = input as { pageId: string };
    const supabase = await createClient();
    const { data: page } = await supabase
      .from("pages")
      .select("id, project_id, title, path, blocks, seo_title, seo_description, revision")
      .eq("id", fields.pageId)
      .maybeSingle();
    const admin = createAdminClient();
    if (
      !page ||
      !page.project_id ||
      !(await verifyAgentProject(admin, actor.teamId, String(page.project_id)))
    ) {
      return { ok: false, code: "NOT_FOUND", message: "Page not found." };
    }
    return {
      ok: true,
      data: {
        page: {
          id: page.id,
          title: page.title,
          path: page.path,
          blocks: page.blocks as unknown,
          seoTitle: page.seo_title ?? null,
          seoDescription: page.seo_description ?? null,
          revision: Number(page.revision ?? 0),
        },
      },
    };
  },
};

export const getSiteSettingsSchema = z.object({});

export const getSiteSettings: ToolExecutor<
  z.infer<typeof getSiteSettingsSchema>,
  {
    seoTitle: string | null;
    seoDescription: string | null;
    seoTitleFormat: string | null;
    searchIndexing: boolean;
    socialImageUrl: string | null;
    sitemapIncludeImages: boolean;
    twitterHandle: string | null;
    tagline: string | null;
    published: boolean;
    domain: string | null;
  } | null
> = {
  name: "get_site_settings",
  description: "Return the current website's SEO settings and publishing status.",
  schema: getSiteSettingsSchema,
  jsonSchema: JSON_SCHEMA_OBJECT,
  execute: async (_input, ctx) => {
    const actor = await getAgentActor();
    if (!actor) return { ok: false, code: "AUTH", message: "Please sign in again." };
    const admin = createAdminClient();
    const { data: conv } = await admin
      .from("agent_conversations")
      .select("project_id")
      .eq("id", ctx.conversationId)
      .eq("team_id", actor.teamId)
      .eq("user_id", actor.userId)
      .maybeSingle();
    const pid = conv?.project_id ?? null;
    if (!pid || !(await verifyAgentProject(admin, actor.teamId, String(pid)))) {
      return { ok: true, data: null };
    }
    const [{ data: row }, { data: projectSettings }] = await Promise.all([
      admin
        .from("projects")
        .select("status, subdomain, primary_host, settings")
        .eq("id", pid)
        .maybeSingle(),
      admin
        .from("project_settings")
        .select(
          "seo_site_title, seo_description, seo_title_format, search_indexing, social_image_url, sitemap_include_images, twitter_handle, tagline",
        )
        .eq("project_id", pid)
        .maybeSingle(),
    ]);
    if (!row) return { ok: true, data: null };
    const settings = row.settings && typeof row.settings === "object" ? (row.settings as Record<string, unknown>) : {};
    const seoTitle =
      typeof projectSettings?.seo_site_title === "string"
        ? projectSettings.seo_site_title
        : typeof settings.seo_title === "string"
          ? settings.seo_title
          : null;
    const seoDescription =
      typeof projectSettings?.seo_description === "string"
        ? projectSettings.seo_description
        : typeof settings.seo_description === "string"
          ? settings.seo_description
          : null;
    const tagline =
      typeof projectSettings?.tagline === "string"
        ? projectSettings.tagline
        : typeof settings.tagline === "string"
          ? settings.tagline
          : null;
    return {
      ok: true,
      data: {
        seoTitle,
        seoDescription,
        seoTitleFormat:
          typeof projectSettings?.seo_title_format === "string"
            ? projectSettings.seo_title_format
            : "{page} | {site}",
        searchIndexing: projectSettings?.search_indexing !== false,
        socialImageUrl:
          typeof projectSettings?.social_image_url === "string"
            ? projectSettings.social_image_url
            : null,
        sitemapIncludeImages: projectSettings?.sitemap_include_images !== false,
        twitterHandle:
          typeof projectSettings?.twitter_handle === "string"
            ? projectSettings.twitter_handle
            : null,
        tagline,
        published: row.status === "published",
        domain: (row.primary_host ?? null) as string | null,
      },
    };
  },
};

export const getUsageSchema = z.object({});

export const getUsage: ToolExecutor<
  z.infer<typeof getUsageSchema>,
  {
    plan: string;
    planName: string;
    credits: number;
    dailyActions: number;
    monthlyCredits: number;
    activeWebsites: number;
    maxWebsites: number | null;
    maxPagesPerSite: number | null;
    maxPlugins: number | null;
    storageMb: number | null;
    customDomainAllowed: boolean;
    customDomainsPerSite: number;
  }
> = {
  name: "get_usage",
  description: "Return the current plan, credit balance, website usage and resource limits.",
  schema: getUsageSchema,
  jsonSchema: JSON_SCHEMA_OBJECT,
  execute: async () => {
    const actor = await getAgentActor();
    if (!actor) return { ok: false, code: "AUTH", message: "Please sign in again." };
    const admin = createAdminClient();
    const [resources, plan] = await Promise.all([
      getAgentTeamResources(admin, actor.teamId, actor.planId),
      Promise.resolve(planLimits(actor.planId)),
    ]);
    return {
      ok: true,
      data: {
        plan: resources.planId,
        planName: resources.planName,
        credits: resources.credits,
        dailyActions: plan.aiDailyActions,
        monthlyCredits: plan.aiMonthlyCredits,
        activeWebsites: resources.activeWebsites,
        maxWebsites: resources.maxWebsites,
        maxPagesPerSite: resources.maxPagesPerSite,
        maxPlugins: resources.maxPlugins,
        storageMb: resources.storageMb,
        customDomainAllowed: resources.customDomainAllowed,
        customDomainsPerSite: plan.customDomainsPerSite,
      },
    };
  },
};

export const listTemplatesSchema = z.object({});

export const listTemplates: ToolExecutor<
  z.infer<typeof listTemplatesSchema>,
  { templates: Array<{ slug: string; name: string; businessType: string; planMin: string; available: boolean }> }
> = {
  name: "list_templates",
  description: "List available website templates by business type and whether they are included on the current plan.",
  schema: listTemplatesSchema,
  jsonSchema: JSON_SCHEMA_OBJECT,
  execute: async () => {
    const actor = await getAgentActor();
    if (!actor) return { ok: false, code: "AUTH", message: "Please sign in again." };
    return {
      ok: true,
      data: {
        templates: TEMPLATE_CATALOG.map((item) => ({
          slug: item.slug,
          name: item.name,
          businessType: item.category,
          planMin: item.planMin,
          available: templateAvailable(actor.planId, item.slug),
        })),
      },
    };
  },
};

export const checkSubdomainSchema = z.object({
  address: z.string().min(1).max(80),
});

export const checkSubdomain: ToolExecutor<z.infer<typeof checkSubdomainSchema>, { available: boolean; address: string }> = {
  name: "check_subdomain",
  description: "Check whether a name.get-on.tech web address is available.",
  schema: checkSubdomainSchema,
  jsonSchema: {
    type: "object",
    properties: { address: JSON_SCHEMA_STRING },
    required: ["address"],
  },
  execute: async (input) => {
    const actor = await getAgentActor();
    if (!actor) return { ok: false, code: "AUTH", message: "Please sign in again." };
    const fields = input as { address: string };
    const address = normalizeAddress(fields.address);
    if (!validateAddress(address).ok) {
      return { ok: false, code: "SUBDOMAIN_INVALID", message: "That is not a valid web address." };
    }
    const admin = createAdminClient();
    const { data: available } = await admin.rpc("is_subdomain_available", { candidate: address });
    return { ok: true, data: { available: available === true, address } };
  },
};

export const navigateToSchema = z.object({
  screen: z.enum(["dashboard", "plan", "team", "account", "editor", "pages", "images", "settings", "billing"]),
});

export const navigateTo: ToolExecutor<z.infer<typeof navigateToSchema>, { screen: string; hint: string }> = {
  name: "navigate_to",
  description: "Suggest moving the user to a specific screen.",
  schema: navigateToSchema,
  jsonSchema: {
    type: "object",
    properties: { screen: { type: "string", enum: ["dashboard","plan","team","account","editor","pages","images","settings","billing"] } },
    required: ["screen"],
  },
  execute: async (input) => {
    const fields = input as { screen: string };
    const hints: Record<string, string> = {
      dashboard: "Open your websites dashboard.",
      plan: "View your plan and billing.",
      team: "Manage team members.",
      account: "View your account settings.",
      editor: "Open the website editor.",
      pages: "Manage your website pages.",
      images: "Manage your image library.",
      settings: "Change website settings.",
      billing: "Open billing and invoices.",
    };
    return { ok: true, data: { screen: fields.screen, hint: hints[fields.screen] ?? "" } };
  },
};

export const searchHelpSchema = z.object({
  query: z.string().min(1).max(200),
});

export const searchHelp: ToolExecutor<z.infer<typeof searchHelpSchema>, { results: Array<{ title: string; url: string; excerpt: string }> }> = {
  name: "search_help",
  description: "Search help articles for guidance.",
  schema: searchHelpSchema,
  jsonSchema: {
    type: "object",
    properties: { query: JSON_SCHEMA_STRING },
    required: ["query"],
  },
  execute: async () => {
    return {
      ok: true,
      data: {
        results: [
          { title: "How do I publish my website?", url: "/dashboard/plan", excerpt: "Publishing makes your site live on the web." },
          { title: "How do credits work?", url: "/dashboard/plan", excerpt: "AI actions use credits from your plan." },
        ],
      },
    };
  },
};

export const listContactMessagesSchema = z.object({
  projectId: z.string().uuid().optional(),
});

export const listContactMessages: ToolExecutor<z.infer<typeof listContactMessagesSchema>, { messages: Array<{ id: string; name: string; email: string; message: string; status: string; createdAt: string }> }> = {
  name: "list_contact_messages",
  description: "Summaries of contact form messages (as data only).",
  schema: listContactMessagesSchema,
  jsonSchema: {
    type: "object",
    properties: { projectId: JSON_SCHEMA_STRING },
  },
  execute: async (input) => {
    const actor = await getAgentActor();
    if (!actor) return { ok: false, code: "AUTH", message: "Please sign in again." };
    if (!can(actor.role, "messages.read")) {
      return { ok: false, code: "FORBIDDEN", message: "Only editors, admins and the owner can read contact messages." };
    }
    const fields = input as { projectId?: string };
    const admin = createAdminClient();
    const supabase = await createClient();
    let teamProjectIds: string[] | null = null;
    if (fields.projectId) {
      if (!(await verifyAgentProject(admin, actor.teamId, fields.projectId))) {
        return { ok: false, code: "NOT_FOUND", message: "Website not found." };
      }
    } else {
      const { data: teamProjects } = await admin
        .from("projects")
        .select("id")
        .eq("team_id", actor.teamId)
        .is("deleted_at", null);
      teamProjectIds = (teamProjects ?? []).map((p) => String(p.id));
      if (teamProjectIds.length === 0) {
        return { ok: true, data: { messages: [] } };
      }
    }
    let query = supabase
      .from("contact_messages")
      .select("id, name, email, message, status, created_at")
      .order("created_at", { ascending: false })
      .limit(20);
    if (fields.projectId) {
      query = query.eq("project_id", fields.projectId);
    } else if (teamProjectIds) {
      query = query.in("project_id", teamProjectIds);
    }
    const { data } = await query;
    return {
      ok: true,
      data: {
        messages: (data ?? []).map((m) => ({
          id: m.id,
          name: m.name,
          email: m.email,
          message: m.message,
          status: m.status,
          createdAt: m.created_at,
        })),
      },
    };
  },
};

/* ---------------------------------------------------------------- */
/* Editing tools                                                    */
/* ---------------------------------------------------------------- */

export const improveTextSchema = z.object({
  pageId: z.string().uuid(),
  blockIndex: z.number().int().min(0),
  text: z.string().min(1).max(20000),
  expectedRevision: z.number().int().nonnegative(),
});

export type ImproveTextInput = z.infer<typeof improveTextSchema>;

export const improveText: ToolExecutor<ImproveTextInput, { pageId: string; revision: number; blockIndex: number }> = {
  name: "improve_text",
  description: "Rewrite a selected block of text to be clearer, warmer and shorter.",
  schema: improveTextSchema,
  jsonSchema: {
    type: "object",
    properties: {
      pageId: JSON_SCHEMA_STRING,
      blockIndex: { type: "integer" },
      text: JSON_SCHEMA_STRING,
      expectedRevision: { type: "integer" },
    },
    required: ["pageId", "blockIndex", "text", "expectedRevision"],
  },
  execute: async (input, ctx) => {
    const actor = await getAgentActor();
    if (!actor) return { ok: false, code: "AUTH", message: "Please sign in again." };
    if (!can(actor.role, "page.edit")) {
      return { ok: false, code: "FORBIDDEN", message: "Only editors, admins and the owner can edit pages." };
    }
    const fields = input as ImproveTextInput;

    const supabase = await createClient();
    const admin = createAdminClient();
    const { data: page } = await supabase
      .from("pages")
      .select("id, project_id, blocks, revision")
      .eq("id", fields.pageId)
      .maybeSingle();
    if (
      !page ||
      !page.project_id ||
      !(await verifyAgentProject(admin, actor.teamId, String(page.project_id)))
    ) {
      return { ok: false, code: "NOT_FOUND", message: "Page not found." };
    }
    if (page.revision !== fields.expectedRevision) {
      return {
        ok: false,
        code: "REVISION_CONFLICT",
        message: "The page was changed by someone else. Please reload and try again.",
      };
    }

    let nextContent: unknown = null;
    if (isPageContentV5(page.blocks)) {
      const collected = collectContentBlocks(page.blocks);
      const targetMeta = collected[fields.blockIndex];
      if (!targetMeta?.id) {
        return { ok: false, code: "NOT_FOUND", message: "That block does not exist." };
      }
      const p = targetMeta.props;
      const existing =
        typeof p.text === "string"
          ? p.text
          : typeof p.subheading === "string"
            ? p.subheading
            : typeof p.heading === "string"
              ? p.heading
              : p.doc
                ? richTextToPlain(p.doc as RichNode)
                : "";
      const result = await runTask("text.improve", {
        teamId: actor.teamId,
        userId: actor.userId,
        projectId: page.project_id,
        userInput: fields.text,
        existingText: existing,
      });
      if (!result.ok) {
        return { ok: false, code: result.code, message: result.message };
      }
      const nextRoot = replaceNode(page.blocks.root, targetMeta.id, (node) => {
        const nodeProps = { ...(node.props ?? {}) };
        if (node.type === "richtext") {
          nodeProps.doc = richTextFromPlain(result.text);
        } else if (typeof nodeProps.subheading === "string" && typeof nodeProps.text !== "string") {
          nodeProps.subheading = result.text;
        } else if (
          typeof nodeProps.heading === "string" &&
          typeof nodeProps.text !== "string" &&
          typeof nodeProps.subheading !== "string"
        ) {
          nodeProps.heading = result.text;
        } else {
          nodeProps.text = result.text;
        }
        return { ...node, props: nodeProps };
      });
      nextContent = { ...page.blocks, root: nextRoot };
    } else {
      const blocks = Array.isArray(page.blocks)
        ? [...page.blocks]
        : page.blocks &&
            typeof page.blocks === "object" &&
            Array.isArray((page.blocks as { blocks?: unknown[] }).blocks)
          ? [...(page.blocks as { blocks: unknown[] }).blocks]
          : [];
      const target = blocks[fields.blockIndex];
      if (!target || typeof target !== "object") {
        return { ok: false, code: "NOT_FOUND", message: "That block does not exist." };
      }
      const rec = target as Record<string, unknown>;
      const props = rec.props && typeof rec.props === "object" ? (rec.props as Record<string, unknown>) : null;
      const existingText =
        typeof rec.text === "string"
          ? rec.text
          : props && typeof props.text === "string"
            ? props.text
            : props && typeof props.subheading === "string"
              ? props.subheading
              : "";

      const result = await runTask("text.improve", {
        teamId: actor.teamId,
        userId: actor.userId,
        projectId: page.project_id,
        userInput: fields.text,
        existingText,
      });
      if (!result.ok) {
        return { ok: false, code: result.code, message: result.message };
      }

      const nextBlocks = blocks.map((b, i) => {
        if (i !== fields.blockIndex) return b;
        const row = { ...(b as Record<string, unknown>) };
        if (row.props && typeof row.props === "object") {
          const nextProps = { ...(row.props as Record<string, unknown>) };
          if (typeof nextProps.subheading === "string" && typeof nextProps.text !== "string") {
            nextProps.subheading = result.text;
          } else {
            nextProps.text = result.text;
          }
          row.props = nextProps;
        } else {
          row.text = result.text;
        }
        return row;
      });
      nextContent = Array.isArray(page.blocks)
        ? nextBlocks
        : { ...(page.blocks as Record<string, unknown>), blocks: nextBlocks };
    }

    const { data: newRevision, error } = await admin.rpc("save_page_content", {
      p_page_id: fields.pageId,
      p_content: nextContent,
      p_expected_revision: fields.expectedRevision,
    });
    if (error || newRevision === null || newRevision === undefined) {
      const code = (error as { code?: string })?.code;
      if (code === "REVISION_CONFLICT") {
        return {
          ok: false,
          code: "REVISION_CONFLICT",
          message: "The page was changed by someone else. Please reload and try again.",
        };
      }
      return { ok: false, code: "SAVE_FAILED", message: "We could not save the improved text." };
    }

    await logActivity({
      projectId: page.project_id,
      actorUserId: actor.userId,
      event: "agent.improve_text",
      summary: "Assistant improved text on a page",
      meta: { pageId: fields.pageId, blockIndex: fields.blockIndex },
    });
    await recordSecurityEvent({
      userId: actor.userId,
      teamId: actor.teamId,
      category: "account",
      event: "agent.improve_text",
      severity: "info",
      summary: "Assistant improved page text",
      meta: { pageId: fields.pageId },
      visibleToUser: true,
    });
    await broadcastRun(ctx, "page_updated", { pageId: fields.pageId, revision: Number(newRevision) });

    return { ok: true, data: { pageId: fields.pageId, revision: Number(newRevision), blockIndex: fields.blockIndex } };
  },
};

export const updatePageBlocksSchema = z.object({
  pageId: z.string().uuid(),
  blocks: z.union([z.array(z.any()), z.record(z.string(), z.any())]),
  expectedRevision: z.number().int().nonnegative(),
});

export type UpdatePageBlocksInput = z.infer<typeof updatePageBlocksSchema>;

export const updatePageBlocks: ToolExecutor<UpdatePageBlocksInput, { pageId: string; revision: number }> = {
  name: "update_page_blocks",
  description: "Replace a page's blocks with new content (expected revision checked).",
  schema: updatePageBlocksSchema,
  jsonSchema: {
    type: "object",
    properties: {
      pageId: JSON_SCHEMA_STRING,
      blocks: {
        oneOf: [
          {
            type: "array",
            items: { type: "object", properties: {}, additionalProperties: true },
          },
          {
            type: "object",
            properties: {},
            additionalProperties: true,
          },
        ],
      },
      expectedRevision: { type: "integer" },
    },
    required: ["pageId", "blocks", "expectedRevision"],
  },
  execute: async (input, ctx) => {
    const actor = await getAgentActor();
    if (!actor) return { ok: false, code: "AUTH", message: "Please sign in again." };
    if (!can(actor.role, "page.edit")) {
      return { ok: false, code: "FORBIDDEN", message: "Only editors, admins and the owner can edit pages." };
    }
    const fields = input as UpdatePageBlocksInput;

    if (isPageContentV5(fields.blocks)) {
      const checked = validateContentV5(fields.blocks);
      if (!checked.ok) {
        return {
          ok: false,
          code: "INVALID_CONTENT",
          message: checked.errors[0]?.message ?? "Invalid page content.",
        };
      }
    } else {
      const checked = validateContent(fields.blocks);
      if (!checked.ok) {
        return {
          ok: false,
          code: "INVALID_CONTENT",
          message: checked.errors[0] ?? "Invalid page blocks.",
        };
      }
    }

    const supabase = await createClient();
    const admin = createAdminClient();
    const { data: page } = await supabase
      .from("pages")
      .select("id, project_id, revision")
      .eq("id", fields.pageId)
      .maybeSingle();
    if (
      !page ||
      !page.project_id ||
      !(await verifyAgentProject(admin, actor.teamId, String(page.project_id)))
    ) {
      return { ok: false, code: "NOT_FOUND", message: "Page not found." };
    }
    if (page.revision !== fields.expectedRevision) {
      return {
        ok: false,
        code: "REVISION_CONFLICT",
        message: "The page was changed by someone else. Please reload and try again.",
      };
    }

    const { data: newRevision, error } = await admin.rpc("save_page_content", {
      p_page_id: fields.pageId,
      p_content: fields.blocks,
      p_expected_revision: fields.expectedRevision,
    });
    if (error || newRevision === null || newRevision === undefined) {
      const code = (error as { code?: string })?.code;
      if (code === "REVISION_CONFLICT") {
        return {
          ok: false,
          code: "REVISION_CONFLICT",
          message: "The page was changed by someone else. Please reload and try again.",
        };
      }
      return { ok: false, code: "SAVE_FAILED", message: "We could not save the page blocks." };
    }

    await logActivity({
      projectId: page.project_id,
      actorUserId: actor.userId,
      event: "agent.update_page_blocks",
      summary: "Assistant updated page content",
      meta: { pageId: fields.pageId },
    });
    await recordSecurityEvent({
      userId: actor.userId,
      teamId: actor.teamId,
      category: "account",
      event: "agent.update_page_blocks",
      severity: "notice",
      summary: "Assistant replaced page blocks",
      meta: { pageId: fields.pageId },
      visibleToUser: true,
    });
    await broadcastRun(ctx, "page_updated", { pageId: fields.pageId, revision: Number(newRevision) });

    return { ok: true, data: { pageId: fields.pageId, revision: Number(newRevision) } };
  },
};

export const createPageSchema = z.object({
  projectId: z.string().uuid(),
  title: z.string().min(1).max(120),
  path: z.string().optional(),
  seoTitle: z.string().max(120).optional().nullable(),
  seoDescription: z.string().max(160).optional().nullable(),
});

export type CreatePageInput = z.infer<typeof createPageSchema>;

export const createPage: ToolExecutor<CreatePageInput, { page: { id: string; title: string; path: string } }> = {
  name: "create_page",
  description: "Create a new page in the current website.",
  schema: createPageSchema,
  jsonSchema: {
    type: "object",
    properties: {
      projectId: JSON_SCHEMA_STRING,
      title: JSON_SCHEMA_STRING,
      path: JSON_SCHEMA_STRING,
      seoTitle: JSON_SCHEMA_STRING,
      seoDescription: JSON_SCHEMA_STRING,
    },
    required: ["projectId", "title"],
  },
  execute: async (input, ctx) => {
    const actor = await getAgentActor();
    if (!actor) return { ok: false, code: "AUTH", message: "Please sign in again." };
    if (!can(actor.role, "page.edit")) {
      return { ok: false, code: "FORBIDDEN", message: "Only editors, admins and the owner can create pages." };
    }
    const fields = input as CreatePageInput;

    const admin = createAdminClient();
    if (!(await verifyAgentProject(admin, actor.teamId, fields.projectId))) {
      return { ok: false, code: "NOT_FOUND", message: "Website not found." };
    }
    const supabase = await createClient();
    const plan = planLimits(actor.planId);
    const { count } = await supabase
      .from("pages")
      .select("id", { count: "exact", head: true })
      .eq("project_id", fields.projectId);
    if (plan.maxPagesPerSite !== null && (count ?? 0) >= plan.maxPagesPerSite) {
      return { ok: false, code: "LIMIT_PAGES_REACHED", message: "You have reached your plan's page limit." };
    }

    const slugify = (raw: string) => {
      const slug = raw
        .trim()
        .toLowerCase()
        .replace(/\s+/g, "-")
        .replace(/[^a-z0-9-]/g, "-")
        .replace(/-+/g, "-")
        .replace(/^-|-$/g, "");
      return slug ? `/${slug}` : "";
    };
    let path = fields.path ? slugify(fields.path) || "/" : slugify(fields.title) || "/page";

    if (fields.path) {
      const { data: existing } = await supabase
        .from("pages")
        .select("id")
        .eq("project_id", fields.projectId)
        .eq("path", path)
        .maybeSingle();
      if (existing) return { ok: false, code: "PAGE_PATH_TAKEN", message: "That page path is already taken." };
    } else {
      const { data: existingPages } = await supabase
        .from("pages")
        .select("path")
        .eq("project_id", fields.projectId);
      const taken = new Set((existingPages ?? []).map((p) => String(p.path)));
      if (taken.has(path)) {
        const base = path;
        let suffix = 2;
        while (taken.has(`${base}-${suffix}`)) {
          suffix += 1;
        }
        path = `${base}-${suffix}`;
      }
    }

    const { data: maxRow } = await supabase
      .from("pages")
      .select("position")
      .eq("project_id", fields.projectId)
      .order("position", { ascending: false })
      .limit(1)
      .maybeSingle();

    const { data: page, error } = await supabase
      .from("pages")
      .insert({
        project_id: fields.projectId,
        title: fields.title,
        path,
        position: (maxRow?.position ?? -1) + 1,
        is_homepage: false,
        blocks: pageFromBlocks([]),
        seo_title: fields.seoTitle?.trim() ? fields.seoTitle.trim().slice(0, 120) : fields.title.slice(0, 60),
        seo_description: fields.seoDescription?.trim() ? fields.seoDescription.trim().slice(0, 160) : null,
        updated_by: actor.userId,
      })
      .select("id, title, path")
      .single();
    if (error || !page) {
      const dbCode = extractQuotaErrorCode(error, "PAGE_PATH_TAKEN") ?? "CREATE_FAILED";
      return { ok: false, code: dbCode, message: friendlyError(dbCode) };
    }

    await logActivity({
      projectId: fields.projectId,
      actorUserId: actor.userId,
      event: "agent.create_page",
      summary: "Assistant created a page",
      meta: { pageId: page.id },
    });
    await recordSecurityEvent({
      userId: actor.userId,
      teamId: actor.teamId,
      category: "account",
      event: "agent.create_page",
      severity: "info",
      summary: "Assistant created a page",
      meta: { pageId: page.id },
      visibleToUser: true,
    });
    await broadcastRun(ctx, "page_created", { projectId: fields.projectId, pageId: page.id });

    return { ok: true, data: { page: { id: page.id, title: page.title, path: page.path } } };
  },
};

export const reorderPagesSchema = z.object({
  projectId: z.string().uuid(),
  pageOrders: z.array(z.object({ id: z.string().uuid(), position: z.number().int() })),
});

export type ReorderPagesInput = z.infer<typeof reorderPagesSchema>;

export const reorderPages: ToolExecutor<ReorderPagesInput, { projectId: string }> = {
  name: "reorder_pages",
  description: "Reorder pages by setting each page's position.",
  schema: reorderPagesSchema,
  jsonSchema: {
    type: "object",
    properties: {
      projectId: JSON_SCHEMA_STRING,
      pageOrders: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: JSON_SCHEMA_STRING,
            position: { type: "integer" },
          },
          required: ["id", "position"],
        },
      },
    },
    required: ["projectId", "pageOrders"],
  },
  execute: async (input, ctx) => {
    const actor = await getAgentActor();
    if (!actor) return { ok: false, code: "AUTH", message: "Please sign in again." };
    if (!can(actor.role, "page.edit")) {
      return { ok: false, code: "FORBIDDEN", message: "Only editors, admins and the owner can reorder pages." };
    }
    const fields = input as ReorderPagesInput;

    const admin = createAdminClient();
    if (!(await verifyAgentProject(admin, actor.teamId, fields.projectId))) {
      return { ok: false, code: "NOT_FOUND", message: "Website not found." };
    }

    const supabase = await createClient();
    for (const order of fields.pageOrders) {
      const { error: updateError } = await supabase
        .from("pages")
        .update({ position: order.position })
        .eq("id", order.id)
        .eq("project_id", fields.projectId);
      if (updateError) {
        return { ok: false, code: "REORDER_FAILED", message: "We could not reorder the pages." };
      }
    }

    await logActivity({
      projectId: fields.projectId,
      actorUserId: actor.userId,
      event: "agent.reorder_pages",
      summary: "Assistant reordered pages",
      meta: { projectId: fields.projectId },
    });
    await broadcastRun(ctx, "pages_reordered", { projectId: fields.projectId });

    return { ok: true, data: { projectId: fields.projectId } };
  },
};

export const setHomepageSchema = z.object({
  projectId: z.string().uuid(),
  pageId: z.string().uuid(),
});

export type SetHomepageInput = z.infer<typeof setHomepageSchema>;

export const setHomepage: ToolExecutor<SetHomepageInput, { projectId: string; pageId: string }> = {
  name: "set_homepage",
  description: "Set a page as the website homepage.",
  schema: setHomepageSchema,
  jsonSchema: {
    type: "object",
    properties: { projectId: JSON_SCHEMA_STRING, pageId: JSON_SCHEMA_STRING },
    required: ["projectId", "pageId"],
  },
  execute: async (input, ctx) => {
    const actor = await getAgentActor();
    if (!actor) return { ok: false, code: "AUTH", message: "Please sign in again." };
    if (!can(actor.role, "page.edit")) {
      return { ok: false, code: "FORBIDDEN", message: "Only editors, admins and the owner can set the homepage." };
    }
    const fields = input as SetHomepageInput;

    const admin = createAdminClient();
    if (!(await verifyAgentProject(admin, actor.teamId, fields.projectId))) {
      return { ok: false, code: "NOT_FOUND", message: "Website not found." };
    }

    const supabase = await createClient();
    const { data: existingPages, error: listError } = await supabase
      .from("pages")
      .select("id, path, is_homepage")
      .eq("project_id", fields.projectId);
    if (listError || !existingPages) {
      return { ok: false, code: "SET_FAILED", message: "We could not load the website pages." };
    }
    const target = existingPages.find((p) => p.id === fields.pageId);
    if (!target) {
      return { ok: false, code: "NOT_FOUND", message: "Page not found." };
    }
    if (target.is_homepage && target.path === "/") {
      return { ok: true, data: { projectId: fields.projectId, pageId: fields.pageId } };
    }

    const takenPaths = new Set(
      existingPages
        .filter((p) => p.id !== fields.pageId && !p.is_homepage)
        .map((p) => String(p.path)),
    );
    let suffix = 1;
    const nextDemotedPath = () => {
      let candidate = suffix === 1 ? "/home" : `/home-${suffix}`;
      suffix += 1;
      while (takenPaths.has(candidate)) {
        candidate = `/home-${suffix}`;
        suffix += 1;
      }
      takenPaths.add(candidate);
      return candidate;
    };

    for (const prevHome of existingPages.filter((p) => (p.is_homepage || p.path === "/") && p.id !== fields.pageId)) {
      const { error: demoteError } = await supabase
        .from("pages")
        .update({ is_homepage: false, path: nextDemotedPath() })
        .eq("id", prevHome.id)
        .eq("project_id", fields.projectId);
      if (demoteError) {
        return { ok: false, code: "SET_FAILED", message: "We could not update the previous homepage." };
      }
    }

    const { error } = await supabase
      .from("pages")
      .update({ is_homepage: true, path: "/" })
      .eq("id", fields.pageId)
      .eq("project_id", fields.projectId);
    if (error) return { ok: false, code: "SET_FAILED", message: "We could not set the homepage." };

    await logActivity({
      projectId: fields.projectId,
      actorUserId: actor.userId,
      event: "agent.set_homepage",
      summary: "Assistant set the homepage",
      meta: { pageId: fields.pageId },
    });
    await broadcastRun(ctx, "homepage_changed", { projectId: fields.projectId, pageId: fields.pageId });

    return { ok: true, data: { projectId: fields.projectId, pageId: fields.pageId } };
  },
};

    export const deletePageSchema = z.object({
  pageId: z.string().uuid(),
  confirm: z.boolean().optional(),
});

export type DeletePageInput = z.infer<typeof deletePageSchema>;

export const deletePage: ToolExecutor<
  DeletePageInput,
  { actionId: string; needsConfirmation: boolean; estimatedCredits: number; summary: string; pageId: string }
> = {
  name: "delete_page",
  description: "Delete a page. Cannot delete the homepage. Needs confirmation.",
  schema: deletePageSchema,
  jsonSchema: {
    type: "object",
    properties: { pageId: JSON_SCHEMA_STRING, confirm: { type: "boolean" } },
    required: ["pageId"],
  },
  execute: async (input, ctx) => {
    const actor = await getAgentActor();
    if (!actor) return { ok: false, code: "AUTH", message: "Please sign in again." };
    if (!requireAdminOrOwner(actor.role)) {
      return { ok: false, code: "FORBIDDEN", message: "Only the owner or admin can delete pages." };
    }
    const fields = input as DeletePageInput;

    const admin = createAdminClient();
    const supabase = await createClient();
    const { data: page } = await supabase
      .from("pages")
      .select("id, title, is_homepage, project_id")
      .eq("id", fields.pageId)
      .maybeSingle();
    if (
      !page ||
      !page.project_id ||
      !(await verifyAgentProject(admin, actor.teamId, String(page.project_id)))
    ) {
      return { ok: false, code: "NOT_FOUND", message: "Page not found." };
    }
    if (page.is_homepage) return { ok: false, code: "PAGE_IS_HOMEPAGE", message: "The homepage cannot be deleted." };

    return queuePendingAgentAction(admin, actor, ctx, {
      toolName: "delete_page",
      args: { pageId: fields.pageId },
      summary: `delete the page “${page.title || "Untitled"}”`,
      risk: "high",
      estimatedCredits: 0,
      extraData: { pageId: fields.pageId },
    });
  },
};

export const updateSeoSchema = z.object({
  projectId: z.string().uuid().optional(),
  pageId: z.string().uuid().optional(),
  expectedRevision: z.number().int().nonnegative().optional(),
  seoTitle: z.string().max(120).optional().nullable(),
  seoDescription: z.string().max(160).optional().nullable(),
  siteSeoTitle: z.string().max(120).optional().nullable(),
  siteSeoDescription: z.string().max(160).optional().nullable(),
  siteTitleFormat: z.string().max(80).optional().nullable(),
});

export type UpdateSeoInput = z.infer<typeof updateSeoSchema>;

function normalizeSeoField(value: string | null | undefined, max: number): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const cleaned = value.replace(/[\r\n]+/g, " ").trim().slice(0, max);
  return cleaned || null;
}

export const updateSeo: ToolExecutor<
  UpdateSeoInput,
  {
    pageId: string | null;
    projectId: string | null;
    seoTitle: string | null;
    seoDescription: string | null;
    revision?: number;
  }
> = {
  name: "update_seo",
  description: "Update a page's or site's title and description for search engines.",
  schema: updateSeoSchema,
  jsonSchema: {
    type: "object",
    properties: {
      projectId: JSON_SCHEMA_STRING,
      pageId: JSON_SCHEMA_STRING,
      expectedRevision: { type: "integer" },
      seoTitle: JSON_SCHEMA_STRING,
      seoDescription: JSON_SCHEMA_STRING,
      siteSeoTitle: JSON_SCHEMA_STRING,
      siteSeoDescription: JSON_SCHEMA_STRING,
      siteTitleFormat: JSON_SCHEMA_STRING,
    },
  },
  execute: async (input, ctx) => {
    const actor = await getAgentActor();
    if (!actor) return { ok: false, code: "AUTH", message: "Please sign in again." };
    if (!can(actor.role, "page.edit")) {
      return { ok: false, code: "FORBIDDEN", message: "Only editors, admins and the owner can update SEO." };
    }
    const fields = input as UpdateSeoInput;
    const nextSeoTitle = normalizeSeoField(fields.seoTitle, 60);
    const nextSeoDescription = normalizeSeoField(fields.seoDescription, 160);
    const nextSiteTitle = normalizeSeoField(fields.siteSeoTitle, 60);
    const nextSiteDescription = normalizeSeoField(fields.siteSeoDescription, 160);
    const nextSiteTitleFormat = normalizeSeoField(fields.siteTitleFormat, 40);

    const supabase = await createClient();
    const admin = createAdminClient();
    const hasSiteUpdates =
      nextSiteTitle !== undefined ||
      nextSiteDescription !== undefined ||
      nextSiteTitleFormat !== undefined;
    const hasPageUpdates =
      nextSeoTitle !== undefined || nextSeoDescription !== undefined;

    if (!fields.pageId && !(fields.projectId && hasSiteUpdates)) {
      return { ok: false, code: "NOT_FOUND", message: "No page or site specified." };
    }

    let resolvedProjectId = fields.projectId ?? null;
    let nextRevision: number | undefined;
    if (fields.pageId) {
      const { data: page } = await supabase
        .from("pages")
        .select("id, project_id, revision")
        .eq("id", fields.pageId)
        .maybeSingle();
      if (
        !page ||
        !page.project_id ||
        !(await verifyAgentProject(admin, actor.teamId, String(page.project_id))) ||
        (fields.projectId && fields.projectId !== String(page.project_id))
      ) {
        return { ok: false, code: "NOT_FOUND", message: "Page not found." };
      }
      resolvedProjectId = String(page.project_id);
      const currentRevision = Number(page.revision ?? 0);
      if (
        fields.expectedRevision !== undefined &&
        currentRevision !== fields.expectedRevision
      ) {
        return {
          ok: false,
          code: "REVISION_CONFLICT",
          message: "The page was changed by someone else. Please reload and try again.",
        };
      }
      if (hasPageUpdates) {
        const bumped = currentRevision + 1;
        const updates: Record<string, unknown> = { revision: bumped };
        if (nextSeoTitle !== undefined) updates.seo_title = nextSeoTitle;
        if (nextSeoDescription !== undefined) updates.seo_description = nextSeoDescription;
        const { data: updatedPage, error } = await supabase
          .from("pages")
          .update(updates)
          .eq("id", fields.pageId)
          .eq("revision", currentRevision)
          .select("revision")
          .maybeSingle();
        if (error) return { ok: false, code: "SAVE_FAILED", message: "We could not save the SEO settings." };
        if (!updatedPage) {
          return {
            ok: false,
            code: "REVISION_CONFLICT",
            message: "The page was changed while saving SEO. Please reload and try again.",
          };
        }
        nextRevision = Number(updatedPage.revision ?? bumped);
      } else {
        nextRevision = currentRevision;
      }
    }

    if (resolvedProjectId && hasSiteUpdates) {
      if (!(await verifyAgentProject(admin, actor.teamId, resolvedProjectId))) {
        return { ok: false, code: "NOT_FOUND", message: "Website not found." };
      }
      const sitePatch: Record<string, unknown> = { project_id: resolvedProjectId };
      if (nextSiteTitle !== undefined) sitePatch.seo_site_title = nextSiteTitle;
      if (nextSiteDescription !== undefined) sitePatch.seo_description = nextSiteDescription;
      if (nextSiteTitleFormat !== undefined && nextSiteTitleFormat !== null) {
        sitePatch.seo_title_format = nextSiteTitleFormat;
      }
      const { error: siteError } = await supabase
        .from("project_settings")
        .upsert(sitePatch, { onConflict: "project_id" });
      if (siteError) {
        return { ok: false, code: "SAVE_FAILED", message: "We could not save site SEO settings." };
      }
    }

    if (!hasPageUpdates && !hasSiteUpdates) {
      return { ok: false, code: "NOTHING_TO_UPDATE", message: "No SEO fields were provided." };
    }

    if (resolvedProjectId) {
      await logActivity({
        projectId: resolvedProjectId,
        actorUserId: actor.userId,
        event: "agent.update_seo",
        summary: "Assistant updated SEO settings",
        meta: { pageId: fields.pageId ?? null },
      });
      await recordSecurityEvent({
        userId: actor.userId,
        teamId: actor.teamId,
        category: "account",
        event: "agent.update_seo",
        severity: "info",
        summary: "Assistant updated SEO settings",
        meta: { pageId: fields.pageId ?? null },
        visibleToUser: true,
      });
    }
    if (fields.pageId) {
      await broadcastRun(ctx, "page_updated", { pageId: fields.pageId });
    }

    return {
      ok: true,
      data: {
        pageId: fields.pageId ?? null,
        projectId: resolvedProjectId,
        seoTitle: nextSeoTitle ?? null,
        seoDescription: nextSeoDescription ?? null,
        ...(nextRevision !== undefined ? { revision: nextRevision } : {}),
      },
    };
  },
};

export const enablePluginSchema = z.object({
  projectId: z.string().uuid(),
  pluginId: z.string().min(1).max(80),
});

export type EnablePluginInput = z.infer<typeof enablePluginSchema>;

export const enablePlugin: ToolExecutor<EnablePluginInput, { projectId: string; pluginId: string }> = {
  name: "enable_plugin",
  description: "Turn on a plugin for the website within plan limits.",
  schema: enablePluginSchema,
  jsonSchema: {
    type: "object",
    properties: { projectId: JSON_SCHEMA_STRING, pluginId: JSON_SCHEMA_STRING },
    required: ["projectId", "pluginId"],
  },
  execute: async (input, ctx) => {
    const actor = await getAgentActor();
    if (!actor) return { ok: false, code: "AUTH", message: "Please sign in again." };
    if (!requireAdminOrOwner(actor.role)) {
      return { ok: false, code: "FORBIDDEN", message: "Only the owner or admin can manage plugins." };
    }
    if (!can(actor.role, "site.plugins")) {
      return { ok: false, code: "FORBIDDEN", message: "Plugin management is not available on your role." };
    }
    const fields = input as EnablePluginInput;
    const manifest = PLUGIN_MANIFESTS.find(
      (item) => item.id === fields.pluginId && item.status === "available",
    );
    if (!manifest) {
      return {
        ok: false,
        code: "UNKNOWN_PLUGIN",
        message: `Plugin "${fields.pluginId}" is not available.`,
      };
    }

    const admin = createAdminClient();
    if (!(await verifyAgentProject(admin, actor.teamId, fields.projectId))) {
      return { ok: false, code: "NOT_FOUND", message: "Website not found." };
    }
    const supabase = await createClient();
    if (fields.pluginId === "subscribe") {
      const subRes = await activateSubscribePlugin(
        supabase,
        admin,
        fields.projectId,
        actor.planId,
      );
      if (!subRes.ok) {
        return { ok: false, code: subRes.code, message: friendlyError(subRes.code) };
      }
    } else {
      const { error } = await supabase.rpc("enable_plugin", { p_project_id: fields.projectId, p_plugin_id: fields.pluginId });
      if (error) {
        const dbCode = extractQuotaErrorCode(error) ?? "PLUGIN_FAILED";
        return { ok: false, code: dbCode, message: friendlyError(dbCode) };
      }
    }

    await logActivity({
      projectId: fields.projectId,
      actorUserId: actor.userId,
      event: "agent.enable_plugin",
      summary: "Assistant enabled a plugin",
      meta: { pluginId: fields.pluginId },
    });
    await recordSecurityEvent({
      userId: actor.userId,
      teamId: actor.teamId,
      category: "account",
      event: "agent.enable_plugin",
      severity: "notice",
      summary: "Assistant enabled a plugin",
      meta: { projectId: fields.projectId, pluginId: fields.pluginId },
      visibleToUser: true,
    });
    await broadcastRun(ctx, "plugin_enabled", { projectId: fields.projectId, pluginId: fields.pluginId });

    return { ok: true, data: { projectId: fields.projectId, pluginId: fields.pluginId } };
  },
};

export const publishSiteSchema = z.object({
  projectId: z.string().uuid(),
});

export type PublishSiteInput = z.infer<typeof publishSiteSchema>;

export const publishSite: ToolExecutor<
  PublishSiteInput,
  { actionId: string; needsConfirmation: boolean; estimatedCredits: number; summary: string; projectId: string }
> = {
  name: "publish_site",
  description: "Publish the website so it is live on the web. Needs confirmation.",
  schema: publishSiteSchema,
  jsonSchema: {
    type: "object",
    properties: { projectId: JSON_SCHEMA_STRING },
    required: ["projectId"],
  },
  execute: async (input, ctx) => {
    const actor = await getAgentActor();
    if (!actor) return { ok: false, code: "AUTH", message: "Please sign in again." };
    if (!requireAdminOrOwner(actor.role)) {
      return { ok: false, code: "FORBIDDEN", message: "Only the owner or admin can publish websites." };
    }
    const fields = input as PublishSiteInput;

    const admin = createAdminClient();
    if (!(await verifyAgentProject(admin, actor.teamId, fields.projectId))) {
      return { ok: false, code: "NOT_FOUND", message: "Website not found." };
    }
    const supabase = await createClient();
    const { data: project } = await supabase
      .from("projects")
      .select("id, name")
      .eq("id", fields.projectId)
      .maybeSingle();
    if (!project) return { ok: false, code: "NOT_FOUND", message: "Website not found." };

    return queuePendingAgentAction(admin, actor, ctx, {
      toolName: "publish_site",
      args: { projectId: fields.projectId },
      summary: `publish the website “${project.name}”`,
      risk: "medium",
      estimatedCredits: 0,
      extraData: { projectId: fields.projectId },
    });
  },
};

export const unpublishSiteSchema = z.object({
  projectId: z.string().uuid(),
});

export type UnpublishSiteInput = z.infer<typeof unpublishSiteSchema>;

export const unpublishSite: ToolExecutor<
  UnpublishSiteInput,
  { actionId: string; needsConfirmation: boolean; estimatedCredits: number; summary: string; projectId: string }
> = {
  name: "unpublish_site",
  description: "Take the website offline without deleting it. Needs confirmation.",
  schema: unpublishSiteSchema,
  jsonSchema: {
    type: "object",
    properties: { projectId: JSON_SCHEMA_STRING },
    required: ["projectId"],
  },
  execute: async (input, ctx) => {
    const actor = await getAgentActor();
    if (!actor) return { ok: false, code: "AUTH", message: "Please sign in again." };
    if (!requireAdminOrOwner(actor.role)) {
      return { ok: false, code: "FORBIDDEN", message: "Only the owner or admin can unpublish websites." };
    }
    const fields = input as UnpublishSiteInput;

    const admin = createAdminClient();
    if (!(await verifyAgentProject(admin, actor.teamId, fields.projectId))) {
      return { ok: false, code: "NOT_FOUND", message: "Website not found." };
    }
    const supabase = await createClient();
    const { data: project } = await supabase
      .from("projects")
      .select("id, name")
      .eq("id", fields.projectId)
      .maybeSingle();
    if (!project) return { ok: false, code: "NOT_FOUND", message: "Website not found." };

    return queuePendingAgentAction(admin, actor, ctx, {
      toolName: "unpublish_site",
      args: { projectId: fields.projectId },
      summary: `take the website “${project.name}” offline`,
      risk: "medium",
      estimatedCredits: 0,
      extraData: { projectId: fields.projectId },
    });
  },
};

export const restoreVersionSchema = z.object({
  versionId: z.string().uuid(),
});

export type RestoreVersionInput = z.infer<typeof restoreVersionSchema>;

export const restoreVersion: ToolExecutor<
  RestoreVersionInput,
  { actionId: string; needsConfirmation: boolean; estimatedCredits: number; summary: string; versionId: string; pageId: string }
> = {
  name: "restore_version",
  description: "Restore a page or site to an earlier version. Needs confirmation.",
  schema: restoreVersionSchema,
  jsonSchema: {
    type: "object",
    properties: { versionId: JSON_SCHEMA_STRING },
    required: ["versionId"],
  },
  execute: async (input, ctx) => {
    const actor = await getAgentActor();
    if (!actor) return { ok: false, code: "AUTH", message: "Please sign in again." };
    if (!can(actor.role, "page.edit")) {
      return { ok: false, code: "FORBIDDEN", message: "Only editors, admins and the owner can restore versions." };
    }
    const fields = input as RestoreVersionInput;

    const admin = createAdminClient();
    const { data: versionRow } = await admin
      .from("page_versions")
      .select("id, page_id")
      .eq("id", fields.versionId)
      .maybeSingle();
    if (!versionRow) {
      return { ok: false, code: "NOT_FOUND", message: "That version could not be found." };
    }
    const { data: pageRow } = await admin
      .from("pages")
      .select("id, title, project_id")
      .eq("id", versionRow.page_id)
      .maybeSingle();
    if (
      !pageRow ||
      !pageRow.project_id ||
      !(await verifyAgentProject(admin, actor.teamId, String(pageRow.project_id)))
    ) {
      return { ok: false, code: "NOT_FOUND", message: "That version could not be found." };
    }

    return queuePendingAgentAction(admin, actor, ctx, {
      toolName: "restore_version",
      args: { versionId: fields.versionId },
      summary: `restore “${pageRow.title || "this page"}” to an earlier version`,
      risk: "medium",
      estimatedCredits: 0,
      extraData: { versionId: fields.versionId, pageId: String(pageRow.id) },
    });
  },
};

export const draftReplySchema = z.object({
  messageId: z.string().uuid(),
  draftText: z.string().max(5000),
});

export type DraftReplyInput = z.infer<typeof draftReplySchema>;

export const draftReply: ToolExecutor<DraftReplyInput, { messageId: string; draftText: string }> = {
  name: "draft_reply",
  description: "Write a draft reply to a contact message without sending it.",
  schema: draftReplySchema,
  jsonSchema: {
    type: "object",
    properties: { messageId: JSON_SCHEMA_STRING, draftText: JSON_SCHEMA_STRING },
    required: ["messageId", "draftText"],
  },
  execute: async (input) => {
    const actor = await getAgentActor();
    if (!actor) return { ok: false, code: "AUTH", message: "Please sign in again." };
    if (!can(actor.role, "messages.read")) {
      return { ok: false, code: "FORBIDDEN", message: "Only editors, admins and the owner can reply to messages." };
    }
    const fields = input as DraftReplyInput;
    const admin = createAdminClient();
    const supabase = await createClient();
    const { data: message } = await supabase
      .from("contact_messages")
      .select("id, project_id")
      .eq("id", fields.messageId)
      .maybeSingle();
    if (
      !message ||
      !message.project_id ||
      !(await verifyAgentProject(admin, actor.teamId, String(message.project_id)))
    ) {
      return { ok: false, code: "NOT_FOUND", message: "Message not found." };
    }
    return { ok: true, data: { messageId: fields.messageId, draftText: fields.draftText } };
  },
};

export const sendReplySchema = z.object({
  messageId: z.string().uuid(),
  draftText: z.string().min(1).max(5000),
});

export type SendReplyInput = z.infer<typeof sendReplySchema>;

export const sendReply: ToolExecutor<
  SendReplyInput,
  { actionId: string; needsConfirmation: boolean; estimatedCredits: number; summary: string; messageId: string }
> = {
  name: "send_reply",
  description: "Send a reply to a contact message by email. Needs confirmation.",
  schema: sendReplySchema,
  jsonSchema: {
    type: "object",
    properties: { messageId: JSON_SCHEMA_STRING, draftText: JSON_SCHEMA_STRING },
    required: ["messageId", "draftText"],
  },
  execute: async (input, ctx) => {
    const actor = await getAgentActor();
    if (!actor) return { ok: false, code: "AUTH", message: "Please sign in again." };
    if (!can(actor.role, "messages.read")) {
      return { ok: false, code: "FORBIDDEN", message: "Only editors, admins and the owner can send replies." };
    }
    const fields = input as SendReplyInput;

    const admin = createAdminClient();
    const supabase = await createClient();
    const { data: message } = await supabase
      .from("contact_messages")
      .select("id, project_id, replied, email")
      .eq("id", fields.messageId)
      .maybeSingle();
    if (
      !message ||
      !message.project_id ||
      !(await verifyAgentProject(admin, actor.teamId, String(message.project_id)))
    ) {
      return { ok: false, code: "NOT_FOUND", message: "Message not found." };
    }
    if (message.replied) return { ok: false, code: "ALREADY_SENT", message: "This message has already been replied to." };

    const recipientEmail = typeof message.email === "string" ? message.email.trim() : "";
    if (!recipientEmail) {
      return { ok: false, code: "NO_RECIPIENT", message: "This message does not have a reply email address." };
    }

    return queuePendingAgentAction(admin, actor, ctx, {
      toolName: "send_reply",
      args: { messageId: fields.messageId, draftText: fields.draftText },
      summary: `send an email reply to ${recipientEmail}`,
      risk: "high",
      estimatedCredits: 0,
      extraData: { messageId: fields.messageId },
    });
  },
};

export const generatePageSchema = z.object({
  projectId: z.string().uuid(),
  brief: z.string().min(1).max(20000),
  title: z.string().min(1).max(120).optional(),
});

export type GeneratePageInput = z.infer<typeof generatePageSchema>;

export const generatePage: ToolExecutor<
  GeneratePageInput,
  { actionId: string; needsConfirmation: boolean; estimatedCredits: number; summary: string; projectId: string }
> = {
  name: "generate_page",
  description: "Create one page from a description. Needs confirmation.",
  schema: generatePageSchema,
  jsonSchema: {
    type: "object",
    properties: {
      projectId: JSON_SCHEMA_STRING,
      brief: JSON_SCHEMA_STRING,
      title: JSON_SCHEMA_STRING,
    },
    required: ["projectId", "brief"],
  },
  execute: async (input, ctx) => {
    const actor = await getAgentActor();
    if (!actor) return { ok: false, code: "AUTH", message: "Please sign in again." };
    if (!can(actor.role, "page.edit")) {
      return { ok: false, code: "FORBIDDEN", message: "Only editors, admins and the owner can create pages." };
    }
    const fields = input as GeneratePageInput;

    const admin = createAdminClient();
    if (!(await verifyAgentProject(admin, actor.teamId, fields.projectId))) {
      return { ok: false, code: "NOT_FOUND", message: "Website not found." };
    }
    const supabase = await createClient();
    const plan = planLimits(actor.planId);
    const { data: existingPages } = await supabase
      .from("pages")
      .select("id")
      .eq("project_id", fields.projectId);
    if (plan.maxPagesPerSite !== null && (existingPages?.length ?? 0) >= plan.maxPagesPerSite) {
      return { ok: false, code: "LIMIT_PAGES_REACHED", message: "You have reached your plan's page limit." };
    }

    const label = fields.title?.trim() || "new AI page";
    return queuePendingAgentAction(admin, actor, ctx, {
      toolName: "generate_page",
      args: {
        projectId: fields.projectId,
        brief: fields.brief,
        ...(fields.title?.trim() ? { title: fields.title.trim() } : {}),
      },
      summary: `generate the page “${label}”`,
      risk: "medium",
      estimatedCredits: AI_TASKS["page.generate"].capCredits,
      extraData: { projectId: fields.projectId },
    });
  },
};

export type PendingToolExecutionResult =
  | { ok: true; message: string; credits?: number; data?: unknown }
  | { ok: false; code: string; message: string; status?: number };

export async function executePendingAgentTool(
  admin: ReturnType<typeof createAdminClient>,
  actor: AgentActor,
  action: {
    id: string;
    conversation_id: string;
    tool_name: string;
    arguments: unknown;
  },
): Promise<PendingToolExecutionResult> {
  const args =
    action.arguments && typeof action.arguments === "object"
      ? (action.arguments as Record<string, unknown>)
      : {};
  const ctx: ToolContext = {
    admin,
    teamId: actor.teamId,
    userId: actor.userId,
    conversationId: String(action.conversation_id),
    actorUserId: actor.userId,
  };
  const supabase = await createClient();

  switch (action.tool_name) {
    case "delete_page": {
      if (!requireAdminOrOwner(actor.role)) {
        return {
          ok: false,
          code: "FORBIDDEN",
          message: "Only the owner or admin can delete pages.",
          status: 403,
        };
      }
      const parsed = deletePageSchema.safeParse(args);
      if (!parsed.success) {
        return { ok: false, code: "INVALID_ARGS", message: "Invalid page details.", status: 400 };
      }
      const { data: page } = await supabase
        .from("pages")
        .select("id, title, is_homepage, project_id")
        .eq("id", parsed.data.pageId)
        .maybeSingle();
      if (
        !page ||
        !page.project_id ||
        !(await verifyAgentProject(admin, actor.teamId, String(page.project_id)))
      ) {
        return { ok: false, code: "NOT_FOUND", message: "Page not found.", status: 404 };
      }
      if (page.is_homepage) {
        return {
          ok: false,
          code: "PAGE_IS_HOMEPAGE",
          message: "The homepage cannot be deleted.",
          status: 409,
        };
      }
      const { error } = await supabase.from("pages").delete().eq("id", parsed.data.pageId);
      if (error) {
        return { ok: false, code: "DELETE_FAILED", message: "We could not delete the page.", status: 500 };
      }
      await logActivity({
        projectId: String(page.project_id),
        actorUserId: actor.userId,
        event: "agent.delete_page",
        summary: "Assistant deleted a page",
        meta: { pageId: parsed.data.pageId },
      });
      await recordSecurityEvent({
        userId: actor.userId,
        teamId: actor.teamId,
        category: "account",
        event: "agent.delete_page",
        severity: "notice",
        summary: "Assistant deleted a page",
        meta: { pageId: parsed.data.pageId },
        visibleToUser: true,
      });
      await broadcastRun(ctx, "page_deleted", {
        projectId: String(page.project_id),
        pageId: parsed.data.pageId,
      });
      return {
        ok: true,
        message: `Deleted the page “${page.title || "Untitled"}”.`,
        credits: 0,
        data: { pageId: parsed.data.pageId },
      };
    }

    case "publish_site": {
      if (!requireAdminOrOwner(actor.role)) {
        return {
          ok: false,
          code: "FORBIDDEN",
          message: "Only the owner or admin can publish websites.",
          status: 403,
        };
      }
      const parsed = publishSiteSchema.safeParse(args);
      if (!parsed.success) {
        return { ok: false, code: "INVALID_ARGS", message: "Invalid website details.", status: 400 };
      }
      if (!(await verifyAgentProject(admin, actor.teamId, parsed.data.projectId))) {
        return { ok: false, code: "NOT_FOUND", message: "Website not found.", status: 404 };
      }
      const { data: project } = await supabase
        .from("projects")
        .select("id, name, subdomain, primary_host")
        .eq("id", parsed.data.projectId)
        .maybeSingle();
      if (!project) {
        return { ok: false, code: "NOT_FOUND", message: "Website not found.", status: 404 };
      }
      try {
        await publishProject({
          supabase,
          user: { id: actor.userId },
          team: { teamId: actor.teamId, planId: actor.planId },
          project: { id: project.id, name: project.name, subdomain: project.subdomain },
        });
      } catch (error) {
        if (error instanceof PublishError) {
          return { ok: false, code: error.code, message: friendlyError(error.code), status: 409 };
        }
        return { ok: false, code: "PUBLISH_FAILED", message: "We could not publish the website.", status: 500 };
      }
      await logActivity({
        projectId: parsed.data.projectId,
        actorUserId: actor.userId,
        event: "agent.publish_site",
        summary: "Assistant published the website",
        meta: { projectId: parsed.data.projectId },
      });
      await recordSecurityEvent({
        userId: actor.userId,
        teamId: actor.teamId,
        category: "account",
        event: "agent.publish_site",
        severity: "notice",
        summary: "Assistant published a website",
        meta: { projectId: parsed.data.projectId },
        visibleToUser: true,
      });
      await broadcastRun(ctx, "site_published", { projectId: parsed.data.projectId });
      return {
        ok: true,
        message: `Published “${project.name}”.`,
        credits: 0,
        data: { projectId: parsed.data.projectId, url: project.primary_host ?? null },
      };
    }

    case "unpublish_site": {
      if (!requireAdminOrOwner(actor.role)) {
        return {
          ok: false,
          code: "FORBIDDEN",
          message: "Only the owner or admin can unpublish websites.",
          status: 403,
        };
      }
      const parsed = unpublishSiteSchema.safeParse(args);
      if (!parsed.success) {
        return { ok: false, code: "INVALID_ARGS", message: "Invalid website details.", status: 400 };
      }
      if (!(await verifyAgentProject(admin, actor.teamId, parsed.data.projectId))) {
        return { ok: false, code: "NOT_FOUND", message: "Website not found.", status: 404 };
      }
      const { data: project } = await supabase
        .from("projects")
        .select("id, name, subdomain")
        .eq("id", parsed.data.projectId)
        .maybeSingle();
      if (!project) {
        return { ok: false, code: "NOT_FOUND", message: "Website not found.", status: 404 };
      }
      try {
        await unpublishProject({
          supabase,
          user: { id: actor.userId },
          team: { teamId: actor.teamId, planId: actor.planId },
          project: { id: project.id, name: project.name, subdomain: project.subdomain },
        });
      } catch (error) {
        if (error instanceof PublishError) {
          return { ok: false, code: error.code, message: friendlyError(error.code), status: 409 };
        }
        return { ok: false, code: "UNPUBLISH_FAILED", message: "We could not unpublish the website.", status: 500 };
      }
      await logActivity({
        projectId: parsed.data.projectId,
        actorUserId: actor.userId,
        event: "agent.unpublish_site",
        summary: "Assistant unpublished the website",
        meta: { projectId: parsed.data.projectId },
      });
      await recordSecurityEvent({
        userId: actor.userId,
        teamId: actor.teamId,
        category: "account",
        event: "agent.unpublish_site",
        severity: "notice",
        summary: "Assistant unpublished a website",
        meta: { projectId: parsed.data.projectId },
        visibleToUser: true,
      });
      await broadcastRun(ctx, "site_unpublished", { projectId: parsed.data.projectId });
      return {
        ok: true,
        message: `Took “${project.name}” offline.`,
        credits: 0,
        data: { projectId: parsed.data.projectId },
      };
    }

    case "restore_version": {
      if (!can(actor.role, "page.edit")) {
        return {
          ok: false,
          code: "FORBIDDEN",
          message: "Only editors, admins and the owner can restore versions.",
          status: 403,
        };
      }
      const parsed = restoreVersionSchema.safeParse(args);
      if (!parsed.success) {
        return { ok: false, code: "INVALID_ARGS", message: "Invalid version details.", status: 400 };
      }
      const { data: versionRow } = await admin
        .from("page_versions")
        .select("id, page_id")
        .eq("id", parsed.data.versionId)
        .maybeSingle();
      if (!versionRow) {
        return { ok: false, code: "NOT_FOUND", message: "That version could not be found.", status: 404 };
      }
      const { data: pageRow } = await admin
        .from("pages")
        .select("id, project_id")
        .eq("id", versionRow.page_id)
        .maybeSingle();
      if (
        !pageRow ||
        !pageRow.project_id ||
        !(await verifyAgentProject(admin, actor.teamId, String(pageRow.project_id)))
      ) {
        return { ok: false, code: "NOT_FOUND", message: "That version could not be found.", status: 404 };
      }
      const { data: newRevision, error } = await admin.rpc("restore_page_version", {
        p_version_id: parsed.data.versionId,
      });
      if (error) {
        const code = (error as { code?: string })?.code;
        if (code === "VERSION_NOT_FOUND" || code === "PAGE_NOT_FOUND") {
          return { ok: false, code: "NOT_FOUND", message: "That version could not be found.", status: 404 };
        }
        if (code === "NOT_AUTHORIZED") {
          return {
            ok: false,
            code: "FORBIDDEN",
            message: "You are not authorized to restore that version.",
            status: 403,
          };
        }
        return { ok: false, code: "RESTORE_FAILED", message: "We could not restore that version.", status: 500 };
      }
      const resolvedPageId = String(pageRow.id);
      const resolvedProjectId = String(pageRow.project_id);
      await logActivity({
        projectId: resolvedProjectId,
        actorUserId: actor.userId,
        event: "agent.restore_version",
        summary: "Assistant restored a page version",
        meta: { versionId: parsed.data.versionId, pageId: resolvedPageId },
      });
      await recordSecurityEvent({
        userId: actor.userId,
        teamId: actor.teamId,
        category: "account",
        event: "agent.restore_version",
        severity: "notice",
        summary: "Assistant restored a page version",
        meta: { versionId: parsed.data.versionId, pageId: resolvedPageId },
        visibleToUser: true,
      });
      await broadcastRun(ctx, "version_restored", {
        versionId: parsed.data.versionId,
        pageId: resolvedPageId,
        revision: Number(newRevision),
      });
      return {
        ok: true,
        message: "Restored the page to the selected version.",
        credits: 0,
        data: { pageId: resolvedPageId, revision: Number(newRevision) },
      };
    }

    case "send_reply": {
      if (!can(actor.role, "messages.read")) {
        return {
          ok: false,
          code: "FORBIDDEN",
          message: "Only editors, admins and the owner can send replies.",
          status: 403,
        };
      }
      const parsed = sendReplySchema.safeParse(args);
      if (!parsed.success) {
        return { ok: false, code: "INVALID_ARGS", message: "Invalid reply details.", status: 400 };
      }
      const { data: message } = await supabase
        .from("contact_messages")
        .select("id, project_id, status, replied, email, name")
        .eq("id", parsed.data.messageId)
        .maybeSingle();
      if (
        !message ||
        !message.project_id ||
        !(await verifyAgentProject(admin, actor.teamId, String(message.project_id)))
      ) {
        return { ok: false, code: "NOT_FOUND", message: "Message not found.", status: 404 };
      }
      if (message.replied) {
        return {
          ok: false,
          code: "ALREADY_SENT",
          message: "This message has already been replied to.",
          status: 409,
        };
      }
      const recipientEmail = typeof message.email === "string" ? message.email.trim() : "";
      if (!recipientEmail) {
        return {
          ok: false,
          code: "NO_RECIPIENT",
          message: "This message does not have a reply email address.",
          status: 409,
        };
      }
      const { data: project } = await admin
        .from("projects")
        .select("name")
        .eq("id", message.project_id)
        .maybeSingle();
      const siteName =
        typeof project?.name === "string" && project.name.trim()
          ? project.name.trim()
          : "our team";
      const textBody = parsed.data.draftText.trim();
      const escapeHtml = (value: string) =>
        value.replace(
          /[&<>"']/g,
          (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char] as string),
        );
      const htmlBody = `<div style="font-family:system-ui,-apple-system,sans-serif;line-height:1.5;color:#111"><p>${escapeHtml(textBody).replace(/\n/g, "<br />")}</p></div>`;

      const sent = await sendEmail({
        to: recipientEmail,
        subject: `Re: Your message to ${siteName}`,
        text: textBody,
        html: htmlBody,
        kind: "contact_notification",
        stream: "transactional",
        relatedType: "contact_message",
        relatedId: String(message.id),
      });
      if (sent.status === "failed" || sent.status === "suppressed") {
        return {
          ok: false,
          code: sent.status === "suppressed" ? "EMAIL_SUPPRESSED" : "SEND_FAILED",
          message:
            sent.status === "suppressed"
              ? "That email address cannot receive replies."
              : "We could not send the reply.",
          status: 409,
        };
      }
      const { error } = await supabase
        .from("contact_messages")
        .update({ status: "read", replied: true })
        .eq("id", parsed.data.messageId);
      if (error) {
        return {
          ok: false,
          code: "SEND_FAILED",
          message: "We could not update the message status after sending.",
          status: 500,
        };
      }
      await recordSecurityEvent({
        userId: actor.userId,
        teamId: actor.teamId,
        category: "email",
        event: "agent.send_reply",
        severity: "notice",
        summary: "Assistant sent a contact message reply",
        meta: { messageId: parsed.data.messageId, emailStatus: sent.status },
        visibleToUser: true,
      });
      await broadcastRun(ctx, "reply_sent", { messageId: parsed.data.messageId });
      return {
        ok: true,
        message: `Sent your reply to ${recipientEmail}.`,
        credits: 0,
        data: { messageId: parsed.data.messageId, sent: true },
      };
    }

    case "generate_page": {
      if (!can(actor.role, "page.edit")) {
        return {
          ok: false,
          code: "FORBIDDEN",
          message: "Only editors, admins and the owner can create pages.",
          status: 403,
        };
      }
      const parsed = generatePageSchema.safeParse(args);
      if (!parsed.success) {
        return { ok: false, code: "INVALID_ARGS", message: "Invalid page request.", status: 400 };
      }
      const fields = parsed.data;
      if (!(await verifyAgentProject(admin, actor.teamId, fields.projectId))) {
        return { ok: false, code: "NOT_FOUND", message: "Website not found.", status: 404 };
      }
      const plan = planLimits(actor.planId);
      const { data: existingPages } = await supabase
        .from("pages")
        .select("id, path, position")
        .eq("project_id", fields.projectId);
      if (plan.maxPagesPerSite !== null && (existingPages?.length ?? 0) >= plan.maxPagesPerSite) {
        return {
          ok: false,
          code: "LIMIT_PAGES_REACHED",
          message: "You have reached your plan's page limit.",
          status: 409,
        };
      }
      const result = await runTask("page.generate", {
        teamId: actor.teamId,
        userId: actor.userId,
        projectId: fields.projectId,
        userInput: fields.brief,
      });
      if (!result.ok) {
        return { ok: false, code: result.code, message: result.message, status: 409 };
      }
      const generatedBlocks = Array.isArray(result.data) ? (result.data as Block[]) : null;
      if (!generatedBlocks || generatedBlocks.length === 0) {
        return {
          ok: false,
          code: "AI_BAD_RESULT",
          message: "The assistant could not generate a page.",
          status: 409,
        };
      }
      const heroBlock = generatedBlocks.find((b) => b.type === "hero") ?? generatedBlocks[0];
      const heroProps = heroBlock?.props ?? {};
      const inferredTitle =
        typeof heroProps.eyebrow === "string" && heroProps.eyebrow.trim()
          ? heroProps.eyebrow.trim()
          : typeof heroProps.heading === "string" && heroProps.heading.trim()
            ? heroProps.heading.trim().slice(0, 60)
            : fields.brief.trim().split(/[.!?\n]/)[0]?.trim().slice(0, 60) || "New Page";
      const resolvedTitle = (fields.title?.trim() || inferredTitle).slice(0, 120);
      const inferredSeoDesc =
        typeof heroProps.subheading === "string" && heroProps.subheading.trim()
          ? heroProps.subheading.trim().slice(0, 160)
          : typeof heroProps.text === "string" && heroProps.text.trim()
            ? heroProps.text.trim().slice(0, 160)
            : fields.brief.trim().slice(0, 160);

      const baseSlug =
        "/" +
        (resolvedTitle
          .trim()
          .toLowerCase()
          .replace(/\s+/g, "-")
          .replace(/[^a-z0-9-]/g, "-")
          .replace(/-+/g, "-")
          .replace(/^-|-$/g, "") || "new-page");
      const takenPaths = new Set((existingPages ?? []).map((p) => String(p.path)));
      let path = baseSlug;
      let suffix = 2;
      while (takenPaths.has(path)) {
        path = `${baseSlug}-${suffix}`;
        suffix += 1;
      }
      const maxPosition = (existingPages ?? []).reduce(
        (max, p) => Math.max(max, typeof p.position === "number" ? p.position : -1),
        -1,
      );

      const v5Content = pageFromBlocks(generatedBlocks);
      const { data: createdPage, error } = await supabase
        .from("pages")
        .insert({
          project_id: fields.projectId,
          title: resolvedTitle,
          path,
          position: maxPosition + 1,
          is_homepage: false,
          blocks: v5Content,
          seo_title: resolvedTitle.slice(0, 60),
          seo_description: inferredSeoDesc || null,
          updated_by: actor.userId,
        })
        .select("id, title, path, blocks")
        .single();
      if (error || !createdPage) {
        const dbCode = extractQuotaErrorCode(error, "PAGE_PATH_TAKEN") ?? "CREATE_FAILED";
        return { ok: false, code: dbCode, message: friendlyError(dbCode), status: 409 };
      }

      await logActivity({
        projectId: fields.projectId,
        actorUserId: actor.userId,
        event: "agent.create_page",
        summary: "Assistant generated a page",
        meta: { pageId: createdPage.id },
      });
      await recordSecurityEvent({
        userId: actor.userId,
        teamId: actor.teamId,
        category: "account",
        event: "agent.create_page",
        severity: "info",
        summary: "Assistant generated a page",
        meta: { pageId: createdPage.id },
        visibleToUser: true,
      });
      await broadcastRun(ctx, "page_created", {
        projectId: fields.projectId,
        pageId: createdPage.id,
      });

      return {
        ok: true,
        message: `Created the page “${createdPage.title}” at ${createdPage.path}.`,
        credits: result.credits,
        data: {
          page: {
            id: String(createdPage.id),
            title: String(createdPage.title),
            path: String(createdPage.path),
            blocks: createdPage.blocks,
          },
        },
      };
    }

    default:
      return {
        ok: false,
        code: "AGENT_ACTION_UNSUPPORTED",
        message: "This action is not supported.",
        status: 409,
      };
  }
}

/* ---------------------------------------------------------------- */
/* Tool registry                                                    */
/* ---------------------------------------------------------------- */

export const assistantTools: Record<string, ToolExecutor> = {
  // Read-only
  get_context: getContext,
  get_page: getPage,
  get_site_settings: getSiteSettings,
  get_usage: getUsage,
  list_templates: listTemplates,
  check_subdomain: checkSubdomain,
  navigate_to: navigateTo,
  search_help: searchHelp,
  list_contact_messages: listContactMessages,
  // Create-website
  update_create_site_brief: updateCreateSiteBrief,
  generate_site: generateSite,
  // Editing
  improve_text: improveText,
  update_page_blocks: updatePageBlocks,
  create_page: createPage,
  reorder_pages: reorderPages,
  set_homepage: setHomepage,
  delete_page: deletePage,
  update_seo: updateSeo,
  enable_plugin: enablePlugin,
  publish_site: publishSite,
  unpublish_site: unpublishSite,
  restore_version: restoreVersion,
  draft_reply: draftReply,
  send_reply: sendReply,
  generate_page: generatePage,
};

export const assistantToolDefinitions = Object.values(assistantTools).map((tool) => ({
  name: tool.name,
  description: tool.description,
  inputSchema: tool.jsonSchema,
}));

export { flowMissing };
