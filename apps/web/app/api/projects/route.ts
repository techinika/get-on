import { NextResponse } from "next/server";
import { generateStarterContent } from "@get-on/blocks";
import {
  materializeTemplate,
  requireSystemTemplate,
  withDefaultImages,
} from "@get-on/templates";
import { createClient } from "@/lib/supabase/server";
import { getCurrentTeam, planLimits } from "@/lib/team";
import { normalizeAddress, validateAddress } from "@/lib/address";
import { invalidateQuickFind } from "@/lib/project-activity";
import { templateAvailable, templateBySlug } from "@/lib/templates/catalog";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAdminSupabaseConfigured } from "@/lib/supabase/fallback";
import {
  checkWebsiteCreateRateLimit,
  extractQuotaErrorCode,
  quotaErrorStatus,
  resolveEffectiveQuota,
  syncTeamPlanCache,
} from "@/lib/quotas";
import { logTeamActivity } from "@/lib/activity/log";
import { activateSubscribePlugin } from "@/lib/subscribe/store";
import { normalizeSubscribeFieldConfig } from "@/lib/subscribe/validation";
import { createSiteFromBrief, quoteSite } from "@/lib/agent/site-generation";
import { z } from "zod";

export const maxDuration = 120;

function failure(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

export async function POST(request: Request) {
  const current = await getCurrentTeam();
  if (!current) return failure("TEAM_NOT_FOUND", 401);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return failure("UNKNOWN");
  const name = String(body.name ?? "").trim();
  const address = normalizeAddress(String(body.address ?? ""));
  const about = String(body.about ?? "");
  const businessType = String(body.businessType ?? "");
  const startChoice = String(body.startChoice ?? "blank");
  const templateSlug = String(body.templateSlug ?? "").trim();
  const contact = {
    phone: String(body.contact?.phone ?? ""),
    email: String(body.contact?.email ?? ""),
    address: String(body.contact?.address ?? ""),
  };
  const includeContactForm = body.includeContactForm === true;
  const includeSubscribeForm = body.includeSubscribeForm === true;
  const subscribeFields =
    body.subscribeFields && typeof body.subscribeFields === "object"
      ? normalizeSubscribeFieldConfig(body.subscribeFields)
      : undefined;
  const { team, user } = current;
  if (!name) return failure("NAME_REQUIRED");
  if (!validateAddress(address).ok) return failure("SUBDOMAIN_INVALID");
  if (startChoice === "ai") {
    if (!["owner", "admin", "editor"].includes(team.role))
      return failure("FORBIDDEN", 403);
    const actor = {
      teamId: team.teamId,
      userId: user.id,
      teamName: team.teamName,
      planId: team.planId,
      role: team.role,
    };
    try {
      if (body.quote === true) {
        const draft = await quoteSite(createAdminClient(), actor, body);
        return NextResponse.json({
          budget: draft.budget,
          plugins: draft.plugins,
          pages: draft.pages.length,
        });
      }
      const key = z.string().uuid().safeParse(body.requestKey);
      if (!key.success) return failure("INVALID_BRIEF");
      const result = await createSiteFromBrief(
        createAdminClient(),
        actor,
        null,
        body,
        key.data,
      );
      return result.ok
        ? NextResponse.json(result, { status: 202 })
        : failure(result.code, 409);
    } catch (error) {
      if (error instanceof z.ZodError) return failure("INVALID_BRIEF");
      console.error("[generation] unable to queue draft");
      return failure("AGENT_CREATE_FAILED", 500);
    }
  }
  if (templateSlug && !templateBySlug(templateSlug))
    return failure("TEMPLATE_NOT_FOUND");
  if (templateSlug && !templateAvailable(team.planId, templateSlug))
    return failure("TEMPLATE_PLAN_REQUIRED", 403);
  const supabase = await createClient();
  const plan = planLimits(team.planId);
  const quota = await resolveEffectiveQuota(supabase, team.teamId, team.planId);
  if (quota.max_websites !== null && quota.active_sites >= quota.max_websites)
    return failure("LIMIT_WEBSITES_REACHED", 403);
  const rate = await checkWebsiteCreateRateLimit(
    supabase,
    team.teamId,
    user.id,
    team.planId,
  );
  if (!rate.ok) return failure(rate.code, 429);
  if (isAdminSupabaseConfigured())
    await syncTeamPlanCache(createAdminClient(), team.teamId, team.planId);
  const { data: available } = await supabase.rpc("is_subdomain_available", {
    candidate: address,
  });
  if (available !== true) return failure("SUBDOMAIN_TAKEN", 409);
  const { data: project, error } = await supabase
    .from("projects")
    .insert({
      team_id: team.teamId,
      name,
      subdomain: address,
      status: "draft",
      created_by: user.id,
      created_via: templateSlug ? "template" : "wizard",
      last_edited_by: user.id,
      last_edited_at: new Date().toISOString(),
      stats_site_key: crypto.randomUUID().replaceAll("-", "").slice(0, 16),
      settings: {
        businessType,
        about: about.trim().slice(0, 300),
        startChoice,
        contact,
        logoData: body.logoData ? String(body.logoData) : null,
        ...(templateSlug
          ? {
              templateOrigin: {
                slug: templateSlug,
                name: templateBySlug(templateSlug)?.name,
                version: 1,
                appliedAt: new Date().toISOString(),
                mode: "full",
              },
            }
          : {}),
      },
    })
    .select("id, name, subdomain, status")
    .single();
  if (error || !project) {
    const code = extractQuotaErrorCode(error, "SUBDOMAIN_TAKEN") ?? "UNKNOWN";
    return failure(code, quotaErrorStatus(code));
  }
  async function rollback(code: string) {
    await supabase.from("projects").delete().eq("id", project!.id);
    return failure(code, quotaErrorStatus(code));
  }
  const profile = {
    businessName: name,
    tagline: typeof body.tagline === "string" ? body.tagline : "",
    description: about,
    ...contact,
    hoursNote: typeof body.hours === "string" ? body.hours : "",
    businessType,
    city: typeof body.city === "string" ? body.city : "",
    region: typeof body.region === "string" ? body.region : "",
    country: typeof body.country === "string" ? body.country : "",
    areaServed: typeof body.areaServed === "string" ? body.areaServed : "",
  };
  const template = templateSlug
    ? materializeTemplate(requireSystemTemplate(templateSlug), {
        imageSeed: project.id,
        profile,
        maxPages: plan.maxPagesPerSite,
      })
    : null;
  const blocks = template?.pages.flatMap((p) => p.blocks) ?? [];
  if (
    includeContactForm ||
    blocks.some((block) => block.type === "contact-form")
  ) {
    const { error: pluginError } = await supabase.rpc("enable_plugin", {
      p_project_id: project.id,
      p_plugin_id: "contact",
    });
    const code = extractQuotaErrorCode(pluginError);
    if (includeContactForm && pluginError && code !== "PLUGIN_ALREADY_ENABLED")
      return rollback(code ?? "UNKNOWN");
  }
  if (
    (includeSubscribeForm ||
      blocks.some((block) => block.type === "subscribe-form")) &&
    isAdminSupabaseConfigured()
  ) {
    const sub = await activateSubscribePlugin(
      supabase,
      createAdminClient(),
      project.id,
      team.planId,
      subscribeFields,
    );
    if (includeSubscribeForm && !sub.ok) return rollback(sub.code);
  }
  const seo = {
    seo_site_title: name.slice(0, 60),
    seo_description: about.trim().slice(0, 160) || null,
  };
  const { error: themeError } = await supabase
    .from("project_settings")
    .upsert(
      {
        project_id: project.id,
        ...seo,
        ...(template ? { theme: template.theme } : {}),
      },
      { onConflict: "project_id" },
    );
  if (themeError)
    return rollback(extractQuotaErrorCode(themeError) ?? "UNKNOWN");
  const rows = template
    ? template.pages.map((page) => ({
        id: page.id,
        project_id: project.id,
        title: page.title,
        path: page.path,
        position: page.position,
        is_homepage: page.isHome,
        blocks: page.blocks,
        show_in_menu: page.showInMenu,
        seo_title: page.seoTitle || null,
        seo_description: page.seoDescription || null,
      }))
    : [
        {
          id: crypto.randomUUID(),
          show_in_menu: true,
          project_id: project.id,
          title: "Home",
          path: "/",
          position: 0,
          is_homepage: true,
          blocks: withDefaultImages(
            generateStarterContent({
              ...profile,
              includeContactForm,
              includeSubscribeForm,
              subscribeFields,
            }).blocks,
            project.id,
          ),
          seo_title: seo.seo_site_title,
          seo_description: seo.seo_description,
        },
      ];
  const { error: pageError } = await supabase.from("pages").insert(rows);
  if (pageError) return rollback(extractQuotaErrorCode(pageError) ?? "UNKNOWN");
  invalidateQuickFind(team.teamId);
  await logTeamActivity({
    teamId: team.teamId,
    actor: { userId: user.id },
    event: "website_created",
    summary: `${user.email ?? "Someone"} created the website ${name}${templateSlug ? ` from the ${templateBySlug(templateSlug)?.name ?? "template"} template` : ""}`,
    project: { id: project.id, name },
    meta: templateSlug
      ? { via: "template", template: templateSlug }
      : { via: "wizard" },
  });
  return NextResponse.json({ project }, { status: 201 });
}
