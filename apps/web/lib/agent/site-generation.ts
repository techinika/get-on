import {
  generateStarterContent,
} from "@get-on/blocks";
import {
  materializeTemplate,
  requireSystemTemplate,
  type Block,
} from "@get-on/templates";
import { createClient } from "@/lib/supabase/server";
import { planLimits } from "@/lib/team";
import { normalizeAddress, validateAddress } from "@/lib/address";
import { friendlyError } from "@/lib/errors";
import {
  checkWebsiteCreateRateLimit,
  extractQuotaErrorCode,
  resolveEffectiveQuota,
  syncTeamPlanCache,
} from "@/lib/quotas";
import { templateAvailable, templateBySlug } from "@/lib/templates/catalog";
import { parseDesignPrefs } from "@/lib/ai/design-prefs";
import { fillTemplateTextWithAi } from "@/lib/ai/template-fill";
import {
  applyWizardDesignToPages,
  buildWizardDesign,
  chooseWizardDesign,
  designSummary,
} from "@/lib/ai/wizard-design";
import { createAdminClient } from "@/lib/supabase/admin";
import { logTeamActivity } from "@/lib/activity/log";
import { invalidateQuickFind } from "@/lib/project-activity";
import type { AgentActor } from "@/lib/agent/auth";
import type { DesignPrefs } from "@/lib/ai/design-prefs";
import { activateSubscribePlugin } from "@/lib/subscribe/store";
import type { SubscribeFieldConfig } from "@/lib/subscribe/types";
import { normalizeSubscribeFieldConfig } from "@/lib/subscribe/validation";

export type SiteBrief = {
  name: string;
  address: string;
  businessType: string;
  about: string;
  style: string | null;
  designPrefs: DesignPrefs;
  contact: { phone: string; email: string; address: string };
  includeContactForm: boolean;
  includeSubscribeForm?: boolean;
  subscribeFields?: SubscribeFieldConfig;
};

export type CreateSiteResult = {
  ok: true;
  project: { id: string; name: string; subdomain: string; status: string };
  credits: number;
  ai: { status: "ready" | "fallback"; code?: string };
} | {
  ok: false;
  code: string;
  message: string;
  upgrade_hint?: string;
};

const STARTER_SLUG = "starter";

function addressPrimary(address: string): string {
  return `https://${address}.get-on.tech`;
}

export async function validateSiteBrief(
  actor: AgentActor,
  brief: Partial<SiteBrief>,
): Promise<
  | { ok: true; brief: SiteBrief }
  | { ok: false; code: string; upgrade_hint?: string }
> {
  const name = String(brief.name ?? "").trim();
  if (!name) return { ok: false, code: "NAME_REQUIRED" };
  if (name.length > 120) return { ok: false, code: "NAME_TOO_LONG" };

  const address = normalizeAddress(String(brief.address ?? ""));
  const validation = validateAddress(address);
  if (!validation.ok) return { ok: false, code: "SUBDOMAIN_INVALID" };

  const businessType = String(brief.businessType ?? "").trim();
  if (!businessType) return { ok: false, code: "BUSINESS_TYPE_REQUIRED" };
  if (businessType.length > 80) return { ok: false, code: "BUSINESS_TYPE_TOO_LONG" };

  const about = String(brief.about ?? "").trim().slice(0, 300);

  const admin = createAdminClient();
  const templateSlug = STARTER_SLUG;
  if (!templateAvailable(actor.planId, templateSlug)) {
    return { ok: false, code: "TEMPLATE_PLAN_REQUIRED" };
  }

  const quota = await resolveEffectiveQuota(admin, actor.teamId, actor.planId);
  if (quota.max_websites !== null && quota.active_sites >= quota.max_websites) {
    return { ok: false, code: "LIMIT_WEBSITES_REACHED", upgrade_hint: "upgrade" };
  }

  const rate = await checkWebsiteCreateRateLimit(
    admin,
    actor.teamId,
    actor.userId,
    actor.planId,
  );
  if (!rate.ok) {
    return rate;
  }

  const { data: available, error: availError } = await admin.rpc("is_subdomain_available", {
    candidate: address,
  });
  if (availError) {
    console.error("[agent] is_subdomain_available failed", availError);
    return { ok: false, code: "AGENT_CREATE_FAILED" };
  }
  if (available !== true) return { ok: false, code: "SUBDOMAIN_TAKEN" };

  return {
    ok: true,
    brief: {
      name,
      address,
      businessType,
      about,
      style: brief.style ?? null,
      designPrefs: parseDesignPrefs(
        brief.designPrefs ?? { styles: [brief.style ?? "Modern"] },
      ),
      contact: brief.contact ?? { phone: "", email: "", address: "" },
      includeContactForm: brief.includeContactForm ?? false,
      includeSubscribeForm: brief.includeSubscribeForm ?? false,
      subscribeFields: brief.subscribeFields
        ? normalizeSubscribeFieldConfig(brief.subscribeFields)
        : undefined,
    },
  };
}

function replaceStringDeep(value: unknown, from: string, to: string): unknown {
  if (typeof value === "string") return value === from ? to : value;
  if (Array.isArray(value)) return value.map((item) => replaceStringDeep(item, from, to));
  if (!value || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    out[key] = replaceStringDeep(child, from, to);
  }
  return out;
}

export async function createSiteFromBrief(
  admin: ReturnType<typeof createAdminClient>,
  actor: AgentActor,
  conversationId: string,
  brief: SiteBrief,
): Promise<CreateSiteResult> {
  if (!["owner", "admin", "editor"].includes(actor.role)) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "Only editors, admins and the owner can create websites.",
    };
  }

  const validated = await validateSiteBrief(actor, brief);
  if (!validated.ok) {
    return {
      ok: false,
      code: validated.code,
      message: siteGenerationMessage(validated.code),
      upgrade_hint: validated.upgrade_hint,
    };
  }
  brief = validated.brief;

  const plan = planLimits(actor.planId);

  const design = buildWizardDesign({
    name: brief.name,
    businessType: brief.businessType,
    about: brief.about,
    prefs: brief.designPrefs,
    brief: brief.about,
    teamId: actor.teamId,
    planId: actor.planId,
    maxPages: plan.maxPagesPerSite,
  });
  const chosen = chooseWizardDesign(design, null);

  await syncTeamPlanCache(admin, actor.teamId, actor.planId);

  const supabase = await createClient();
  const { data: project, error } = await admin
    .from("projects")
    .insert({
      team_id: actor.teamId,
      name: brief.name,
      subdomain: brief.address,
      status: "draft",
      created_by: actor.userId,
      created_via: "assistant",
      last_edited_by: actor.userId,
      last_edited_at: new Date().toISOString(),
      stats_site_key: crypto.randomUUID().replaceAll("-", "").slice(0, 16),
      design_spec: design.spec,
      settings: {
        businessType: brief.businessType,
        about: brief.about,
        startChoice: "ai",
        designBrief: brief.about,
        contact: brief.contact,
        templateOrigin: {
          slug: STARTER_SLUG,
          name: templateBySlug(STARTER_SLUG)?.name ?? STARTER_SLUG,
          version: 1,
          appliedAt: new Date().toISOString(),
          mode: "full",
        },
      },
    })
    .select("id, name, subdomain, status")
    .single();

  if (error || !project) {
    const dbCode = extractQuotaErrorCode(error, "SUBDOMAIN_TAKEN");
    if (dbCode) {
      return { ok: false, code: dbCode, message: siteGenerationMessage(dbCode) };
    }
    console.error("[agent] createSiteFromBrief projects.insert failed", error);
    return { ok: false, code: "AGENT_CREATE_FAILED", message: "We could not create the website." };
  }

  const rollbackProject = async () => {
    try {
      await admin.from("projects").delete().eq("id", project.id);
    } catch (cleanupError) {
      console.error("[agent] createSiteFromBrief rollback failed", cleanupError);
    }
  };

  if (brief.includeContactForm) {
    const { error: pluginError } = await supabase.rpc("enable_plugin", {
      p_project_id: project.id,
      p_plugin_id: "contact",
    });
    if (pluginError) {
      const pluginCode = extractQuotaErrorCode(pluginError);
      if (pluginCode && pluginCode !== "PLUGIN_ALREADY_ENABLED") {
        await rollbackProject();
        return {
          ok: false,
          code: pluginCode,
          message: siteGenerationMessage(pluginCode),
        };
      }
      if (!pluginCode) {
        await admin
          .from("plugin_installs")
          .upsert(
            { project_id: project.id, plugin_id: "contact", state: "active" },
            { onConflict: "project_id,plugin_id" },
          );
      }
    }
  }

  if (brief.includeSubscribeForm) {
    const subRes = await activateSubscribePlugin(
      supabase,
      admin,
      project.id,
      actor.planId,
      brief.subscribeFields,
    );
    if (!subRes.ok) {
      await rollbackProject();
      return {
        ok: false,
        code: subRes.code,
        message: siteGenerationMessage(subRes.code),
      };
    }
  }

  const profile = {
    businessName: brief.name,
    tagline: "",
    description: brief.about,
    phone: brief.contact.phone,
    email: brief.contact.email,
    address: brief.contact.address,
    hoursNote: "",
    businessType: brief.businessType,
    city: "",
    region: "",
    country: "",
    areaServed: "",
  };

  let pages;
  try {
    const pkg = requireSystemTemplate(chosen.decision.archetype);
    const materialized = materializeTemplate(pkg, {
      profile,
      maxPages: plan.maxPagesPerSite,
      compositionId: chosen.decision.compositionId,
      imageSeed: project.id,
    });
    const starter = generateStarterContent({
      businessName: brief.name,
      businessType: brief.businessType,
      description: brief.about,
      phone: brief.contact.phone,
      email: brief.contact.email,
      address: brief.contact.address,
      includeContactForm: brief.includeContactForm,
      includeSubscribeForm: brief.includeSubscribeForm,
      subscribeFields: brief.subscribeFields,
    });
    const contactBlock =
      starter.blocks.find(
        (block) =>
          block &&
          typeof block === "object" &&
          (block as { type?: string }).type === "contact-form",
      ) ?? null;
    const subscribeBlock =
      starter.blocks.find(
        (block) =>
          block &&
          typeof block === "object" &&
          (block as { type?: string }).type === "subscribe-form",
      ) ?? null;
    pages = applyWizardDesignToPages(materialized.pages, chosen.decision, {
      includeContactForm: brief.includeContactForm,
      contactBlock: contactBlock as Block | null,
      includeSubscribeForm: Boolean(brief.includeSubscribeForm),
      subscribeBlock: subscribeBlock as Block | null,
    });
  } catch (designError) {
    console.error("[agent] createSiteFromBrief design build failed", designError);
    await rollbackProject();
    return { ok: false, code: "AGENT_CREATE_FAILED", message: "We could not build the website design." };
  }

  const { error: settingsError } = await admin
    .from("project_settings")
    .upsert(
      {
        project_id: project.id,
        theme: chosen.decision.theme,
        design_prefs: brief.designPrefs,
        seo_site_title: brief.name.slice(0, 60),
        seo_description: brief.about.trim().slice(0, 160) || null,
      },
      { onConflict: "project_id" },
    );
  if (settingsError) {
    console.error("[agent] createSiteFromBrief project_settings.upsert failed", settingsError);
    await rollbackProject();
    const dbCode = extractQuotaErrorCode(settingsError) ?? "AGENT_CREATE_FAILED";
    return { ok: false, code: dbCode, message: siteGenerationMessage(dbCode) };
  }

  const pageIdMap = new Map<string, string>();
  const generatedIds = pages.map((page) => {
    const nextId = crypto.randomUUID();
    if (page.id) pageIdMap.set(page.id, nextId);
    return nextId;
  });
  const remapBlocks = (input: unknown): unknown => {
    let current = input;
    for (const [fromId, toId] of pageIdMap) {
      if (fromId !== toId) {
        current = replaceStringDeep(current, fromId, toId);
      }
    }
    return current;
  };

  const { error: pageError } = await admin.from("pages").insert(
    pages.map((page, index) => ({
      id: generatedIds[index]!,
      project_id: project.id,
      title: page.title,
      path: page.path,
      position: page.position,
      is_homepage: page.isHome,
      blocks: remapBlocks(page.blocks),
      show_in_menu: page.showInMenu,
      seo_title: page.seoTitle || null,
      seo_description: page.seoDescription || null,
    })),
  );
  if (pageError) {
    console.error("[agent] createSiteFromBrief pages.insert failed", pageError);
    await rollbackProject();
    const dbCode = extractQuotaErrorCode(pageError) ?? "AGENT_CREATE_FAILED";
    return { ok: false, code: dbCode, message: siteGenerationMessage(dbCode) };
  }

  let aiResult;
  try {
    aiResult = await fillTemplateTextWithAi({
      projectId: project.id,
      taskId: "site.generate",
      compact: true,
      actor: {
        teamId: actor.teamId,
        userId: actor.userId,
        role: actor.role,
      },
      context: [
        designSummary(chosen.decision),
        `Business: ${brief.name}.`,
        brief.businessType ? `Business type: ${brief.businessType}.` : "",
        brief.about ? `About: ${brief.about}.` : "",
      ].filter(Boolean).join(" "),
      notes: "Write the whole first draft from these text slots. Keep the chosen design and the business facts.",
    });
  } catch (aiError) {
    console.error("[agent] createSiteFromBrief fillTemplateTextWithAi threw", aiError);
    aiResult = null;
  }

  try {
    await logTeamActivity({
      teamId: actor.teamId,
      actor: { userId: actor.userId },
      event: "website_created",
      summary: `${actor.teamName} created the website ${brief.name} with AI`,
      project: { id: project.id, name: brief.name },
      meta: !aiResult || !aiResult.ok
        ? { via: "assistant", fallback: true }
        : { via: "assistant", design: chosen.decision.archetype },
    });
  } catch (logError) {
    console.error("[agent] logTeamActivity failed", logError);
  }
  try {
    await invalidateQuickFind(actor.teamId);
  } catch {
    // Non-fatal cache invalidation.
  }
  try {
    await admin
      .from("agent_conversations")
      .update({ project_id: project.id })
      .eq("id", conversationId);
  } catch {
    // Non-fatal conversation link.
  }

  if (!aiResult || !aiResult.ok) {
    return {
      ok: true,
      project: { id: project.id, name: project.name, subdomain: project.subdomain, status: project.status },
      credits: 0,
      ai: { status: "fallback", code: aiResult && !aiResult.ok ? aiResult.code : "UNKNOWN" },
    };
  }

  return {
    ok: true,
    project: { id: project.id, name: project.name, subdomain: project.subdomain, status: project.status },
    credits: aiResult.credits,
    ai: { status: "ready" },
  };
}

function siteGenerationMessage(code: string): string {
  switch (code) {
    case "LIMIT_WEBSITES_REACHED":
      return "You have reached your plan’s website limit.";
    case "WEBSITE_CREATE_RATE":
      return "You’re creating websites too quickly. Try again later.";
    case "SUBDOMAIN_TAKEN":
      return "That web address is already taken.";
    case "TEMPLATE_PLAN_REQUIRED":
      return "That template is not available on your plan.";
    case "NAME_REQUIRED":
      return "Please give your website a name.";
    case "BUSINESS_TYPE_REQUIRED":
      return "Please tell me what kind of business it is.";
    case "SUBDOMAIN_INVALID":
      return "Please enter a valid web address.";
    default: {
      const mapped = friendlyError(code);
      return mapped !== friendlyError("UNKNOWN")
        ? mapped
        : "We could not prepare the website.";
    }
  }
}

export { addressPrimary };
