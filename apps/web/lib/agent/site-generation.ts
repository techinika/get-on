import { z } from "zod";
import { AI_TASKS } from "@get-on/ai";
import { generateStarterContent, validateContent } from "@get-on/blocks";
import {
  materializeTemplate,
  requireSystemTemplate,
  type Block,
} from "@get-on/templates";
import { normalizeAddress, validateAddress } from "@/lib/address";
import { parseDesignPrefs } from "@/lib/ai/design-prefs";
import {
  applyWizardDesignToPages,
  buildWizardDesign,
  chooseWizardDesign,
  designSummary,
} from "@/lib/ai/wizard-design";
import {
  batchTemplateSlots,
  collectTemplateSlots,
} from "@/lib/ai/template-slots";
import { wakeGeneration } from "@/lib/ai/generation-queue";
import { friendlyError } from "@/lib/errors";
import { planLimits } from "@/lib/team";
import { invalidateQuickFind } from "@/lib/project-activity";
import {
  checkWebsiteCreateRateLimit,
  extractQuotaErrorCode,
  resolveEffectiveQuota,
  syncTeamPlanCache,
} from "@/lib/quotas";
import { logTeamActivity } from "@/lib/activity/log";
import { normalizeSubscribeFieldConfig } from "@/lib/subscribe/validation";
import type { createAdminClient } from "@/lib/supabase/admin";
import type { AgentActor } from "./auth";

const briefSchema = z.object({
  customPages: z.array(z.string().trim().min(1).max(60)).max(8).optional(),
  homeSections: z
    .array(
      z.enum([
        "features",
        "services",
        "image-text",
        "text",
        "steps",
        "faq",
        "gallery",
        "menu",
        "team",
        "cta",
      ]),
    )
    .max(10)
    .optional(),
  name: z.string().trim().min(1).max(120),
  address: z.string().transform(normalizeAddress),
  businessType: z.string().trim().max(80).default(""),
  about: z.string().trim().max(3000).default(""),
  style: z.string().max(100).nullish(),
  designPrefs: z.unknown().optional(),
  designBrief: z.string().max(1000).optional(),
  designLookIndex: z.number().int().min(0).max(2).nullish(),
  contact: z
    .object({
      phone: z.string().max(80).default(""),
      email: z.string().max(254).default(""),
      address: z.string().max(300).default(""),
    })
    .default({ phone: "", email: "", address: "" }),
  includeContactForm: z.boolean().optional(),
  includeSubscribeForm: z.boolean().optional(),
  showcase: z.boolean().optional(),
  subscribeFields: z
    .object({
      showName: z.boolean().optional(),
      showEmail: z.boolean().optional(),
      showPhone: z.boolean().optional(),
    })
    .optional(),
  logoData: z
    .string()
    .max(3_000_000)
    .regex(/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i)
    .nullish(),
});
export type SiteBrief = z.input<typeof briefSchema>;

function remap(value: unknown, ids: Map<string, string>): unknown {
  if (typeof value === "string") return ids.get(value) ?? value;
  if (Array.isArray(value)) return value.map((item) => remap(item, ids));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, remap(v, ids)]),
  );
}

// Both the quote and the actual submission use the same plan and limits.
export async function quoteSite(
  admin: ReturnType<typeof createAdminClient>,
  actor: AgentActor,
  raw: SiteBrief,
) {
  const { data, error } = await admin
    .from("plans")
    .select("max_pages_per_site,max_plugins")
    .eq("id", actor.planId)
    .single();
  if (error || !data) throw new Error("PLAN_LOOKUP_FAILED");
  return planSite(actor, raw, {
    maxPagesPerSite: data.max_pages_per_site,
    maxPlugins: data.max_plugins,
  });
}

export function planSite(
  actor: AgentActor,
  raw: SiteBrief,
  limits: Pick<
    ReturnType<typeof planLimits>,
    "maxPagesPerSite" | "maxPlugins"
  > = planLimits(actor.planId),
) {
  const b = briefSchema.parse(raw);
  const prefs = parseDesignPrefs(b.designPrefs);
  const design = buildWizardDesign({
    name: b.name,
    businessType: b.businessType,
    about: b.about,
    prefs,
    brief: [b.style, b.designBrief].filter(Boolean).join(" "),
    teamId: actor.teamId,
    planId: actor.planId,
    maxPages: limits.maxPagesPerSite,
  });
  const { decision, look } = chooseWizardDesign(
    design,
    b.designLookIndex ?? null,
  );
  const plugins: string[] = [];
  const request = `${b.about} ${b.designBrief ?? ""}`;
  function enable(id: string, wanted: boolean) {
    if (
      !wanted ||
      !["owner", "admin"].includes(actor.role) ||
      plugins.length >= (limits.maxPlugins ?? Infinity)
    )
      return false;
    plugins.push(id);
    return true;
  }
  const subscribe = enable(
    "subscribe",
    b.includeSubscribeForm ??
      /newsletter|mailing list|subscribe/i.test(request),
  );
  const contact = enable(
    "contact",
    b.includeContactForm ??
      /contact form|enquir|inquir|request a quote/i.test(request),
  );
  const showcase = enable(
    "showcase",
    b.showcase ?? /showcase|product catalog|portfolio gallery/i.test(request),
  );
  const fields = normalizeSubscribeFieldConfig(b.subscribeFields ?? {});
  const id = crypto.randomUUID();
  const profile = {
    businessName: b.name,
    tagline: "",
    description: b.about.slice(0, 300),
    ...b.contact,
    hoursNote: "",
    businessType: b.businessType,
    city: "",
    region: "",
    country: "",
    areaServed: "",
  };
  const source = materializeTemplate(
    requireSystemTemplate(decision.archetype),
    {
      profile,
      maxPages: limits.maxPagesPerSite,
      compositionId: decision.compositionId,
      imageSeed: id,
    },
  );
  const starter = generateStarterContent({
    ...profile,
    includeContactForm: contact,
    includeSubscribeForm: subscribe,
    subscribeFields: fields,
  });
  const form = (type: string) =>
    starter.blocks.find((block) => (block as Block).type === type) as
      | Block
      | undefined;
  const selected = applyWizardDesignToPages(source.pages, decision, {
    excluded: design.spec.sections.exclude,
    includeContactForm: contact,
    includeSubscribeForm: subscribe,
    contactBlock: form("contact-form"),
    subscribeBlock: form("subscribe-form"),
  });
  const home = selected.find((p) => p.isHome)!;
  const blockId = () => crypto.randomUUID().replaceAll("-", "").slice(0, 20);
  const custom = [...new Set(b.customPages ?? [])];
  if (custom.length) {
    const ordered = [home];
    for (const title of custom) {
      if (ordered.length >= (limits.maxPagesPerSite ?? Infinity)) break;
      const slug = title
        .toLowerCase()
        .normalize("NFKD")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      const key = slug || `page-${ordered.length}`;
      if (
        [
          "home",
          "api",
          "media",
          "assets",
          "admin",
          "dashboard",
          "login",
          "signup",
          "forms",
        ].includes(key) ||
        ordered.some((p) => p.path === `/${key}`)
      )
        continue;
      const match = selected.find((p) => p.path === `/${key}`);
      ordered.push(
        match ?? {
          ...home,
          id: crypto.randomUUID(),
          key,
          path: `/${key}`,
          title,
          menuLabel: title,
          isHome: false,
          showInMenu: true,
          blocks: [
            {
              id: blockId(),
              type: "hero",
              props: {
                layout: "minimal",
                heading: title,
                subheading: `Introduce ${title} for ${b.name}`,
              },
            },
            {
              id: blockId(),
              type: "text",
              props: {
                heading: `About ${title}`,
                text: `Explain ${title} using only the supplied business information.`,
              },
            },
          ],
        },
      );
    }
    selected.splice(0, selected.length, ...ordered);
  }
  const ids = new Map<string, string>(
    selected.map((page) => [page.id, crypto.randomUUID()]),
  );
  for (const [i, page] of selected.entries()) page.position = i;
  if (b.homeSections?.length) {
    const pool = source.pages.flatMap((page) => page.blocks);
    const sections = [...new Set(b.homeSections)]
      .filter((kind) => !design.spec.sections.exclude.includes(kind))
      .map((kind) => {
        const existing = pool.find((block) => block.type === kind);
        if (existing) return { ...structuredClone(existing), id: blockId() };
        const hint = kind.replaceAll("-", " ");
        return {
          id: blockId(),
          type: kind,
          props: {
            heading: `Our ${hint}`,
            text: `Introduce our ${hint}`,
            items: [
              {
                title: `${hint} overview`,
                text: `Explain our ${hint} without inventing facts.`,
              },
            ],
          },
        } as Block;
      });
    home.blocks = [
      ...home.blocks.filter((block) => block.type === "hero"),
      ...sections,
      ...home.blocks.filter((block) =>
        ["contact-form", "subscribe-form"].includes(block.type),
      ),
    ];
  }
  if (showcase && !home.blocks.some((block) => block.type === "showcase")) {
    home.blocks.splice(1, 0, {
      id: blockId(),
      type: "showcase",
      props: {
        layout: "cards-grid",
        heading: "Our work",
        items: [
          {
            title: b.name,
            description: b.about.slice(0, 160) || b.businessType,
          },
        ],
      },
    } as Block);
  }
  decision.pages = selected.map((page) => page.key);
  for (const p of source.pages)
    if (!ids.has(p.id)) ids.set(p.id, ids.get(home.id)!);
  const pages = selected
    .map((page) => {
      const visible = page.blocks.filter(
        (block) => block.type !== "showcase" || showcase,
      );
      for (const block of visible) {
        const props = block.props as Record<string, unknown>;
        for (const prefix of ["button", "button2", "primary", "secondary"]) {
          const link = props[`${prefix}Link`] as { url?: string } | undefined;
          if (
            link?.url?.startsWith("/") &&
            !selected.some((p) => p.path === link.url)
          ) {
            delete props[`${prefix}Link`];
            delete props[`${prefix}Label`];
          }
        }
      }
      const blocks = remap(visible, ids);
      if (!validateContent(blocks).ok) throw new Error("INVALID_TEMPLATE");
      const title = page.isHome ? b.name : `${page.title} | ${b.name}`;
      return {
        id: ids.get(page.id)!,
        title: page.title,
        path: page.path,
        position: page.position,
        is_homepage: page.isHome,
        show_in_menu: page.showInMenu,
        blocks,
        seo_title: title.slice(0, 60),
        seo_description: `${title}: ${b.about || b.businessType}`.slice(0, 160),
      };
    })
    .sort((a, b) => a.position - b.position);
  const plan = collectTemplateSlots(pages,{maxSlots:501,maxTotalChars:Infinity});
  if(plan.slots.length>500)throw new Error("AI_TOO_LONG");
  if (!plan.slots.length || plan.refs.size !== plan.slots.length)
    throw new Error("INVALID_SLOTS");
  const batches = batchTemplateSlots(plan.slots, {
    compact: true,
    maxCharsPerBatch: 6500,
  }).map((group) => group.map((slot) => slot.id));
  const budget = batches.length * AI_TASKS["site.generate"].capCredits;
  const settings = {
    businessType: b.businessType,
    about: b.about,
    startChoice: "ai",
    designBrief: b.designBrief,
    contact: b.contact,
    logoData: b.logoData,
    templateOrigin: {
      slug: decision.archetype,
      version: 1,
      appliedAt: new Date().toISOString(),
      mode: "full",
    },
    ...(subscribe
      ? { subscribeEnabled: true, subscribeData: { settings: fields } }
      : {}),
  };
  return {
    id,
    name: b.name,
    address: b.address,
    settings,
    pages,
    plugins,
    prefs,
    spec: design.spec,
    theme: decision.theme,
    budget,
    batches,
    context: [
      designSummary(decision),
      `Business: ${b.name}. Type: ${b.businessType}.`,
      b.about,
      b.designBrief,
      `Enabled features: ${plugins.join(", ") || "none"}.`,
    ]
      .filter(Boolean)
      .join("\n"),
    report: {
      archetype: decision.archetype,
      accuracy: decision.report.accuracy,
      weights: decision.report.weights,
      unmet: decision.report.unmet,
      unsupported: decision.report.unsupported,
      variants: { chosen: look.key },
      result: {
        theme: decision.theme,
        heroLayout: decision.heroLayout,
        header: decision.header,
        footer: decision.footer,
        pages: selected.map((p) => p.key),
      },
    },
  };
}

export async function createSiteFromBrief(
  admin: ReturnType<typeof createAdminClient>,
  actor: AgentActor,
  actionId: string | null,
  brief: SiteBrief,
  wizardKey?: string,
) {
  const fail = (code: string) => ({
    ok: false as const,
    code,
    message: friendlyError(code),
  });
  if (!["owner", "admin", "editor"].includes(actor.role))
    return fail("FORBIDDEN");
  const key = actionId
    ? `action:${actionId}`
    : `wizard:${wizardKey ?? crypto.randomUUID()}`;
  const previous = await admin
    .from("site_generation_jobs")
    .select("project_id,status")
    .eq("user_id", actor.userId)
    .eq("team_id", actor.teamId)
    .eq("request_key", key)
    .maybeSingle();
  if (previous.error) throw previous.error;
  if (previous.data)
    return {
      ok: true as const,
      project: { id: previous.data.project_id },
      ai: { status: previous.data.status },
    };
  const parsed = briefSchema.safeParse(brief);
  if (!parsed.success) return fail("INVALID_BRIEF");
  if (!validateAddress(parsed.data.address).ok)
    return fail("SUBDOMAIN_INVALID");
  const quota = await resolveEffectiveQuota(admin, actor.teamId, actor.planId);
  if (quota.max_websites !== null && quota.active_sites >= quota.max_websites)
    return fail("LIMIT_WEBSITES_REACHED");
  const rate = await checkWebsiteCreateRateLimit(
    admin,
    actor.teamId,
    actor.userId,
    actor.planId,
  );
  if (!rate.ok) return fail(rate.code);
  await syncTeamPlanCache(admin, actor.teamId, actor.planId);
  const draft = await quoteSite(admin, actor, parsed.data);
  if (!actionId && draft.budget !== (brief as { budget?: number }).budget)
    return fail("PLAN_CHANGED");
  const { data, error } = await admin.rpc("queue_site_generation", {
    p_team: actor.teamId,
    p_user: actor.userId,
    p_key: key,
    p_action: actionId,
    p_plan: actor.planId,
    p_draft: draft,
  });
  if (error || !data)
    return fail(
      extractQuotaErrorCode(error, "SUBDOMAIN_TAKEN") ??
        (error?.message.includes("SUBDOMAIN_TAKEN")
          ? "SUBDOMAIN_TAKEN"
          : "AGENT_CREATE_FAILED"),
    );
  const project = { id: String(data), name: draft.name };
  if (project.id === draft.id) {
    await Promise.allSettled([
      wakeGeneration(),
      Promise.resolve(invalidateQuickFind(actor.teamId)),
      admin
        .from("ai_design_reports")
        .insert({
          ...draft.report,
          team_id: actor.teamId,
          project_id: project.id,
          spec: draft.spec,
          rounds: 0,
        }),
      logTeamActivity({
        teamId: actor.teamId,
        actor: { userId: actor.userId },
        event: "website_created",
        summary: `Created the draft ${draft.name} with AI`,
        project,
        meta: {
          via: actionId ? "assistant" : "wizard",
          plugins: draft.plugins,
        },
      }),
    ]);
  }
  return {
    ok: true as const,
    project,
    ai: { status: "queued", budget: draft.budget },
  };
}
