import { assertStyledHtml, buildSite } from "@get-on/publisher";
import { addResponsiveImages } from "./responsive-images";
import { runSeoChecks } from "@/lib/settings/seo-checks";
import { createClient } from "@/lib/supabase/server";
import { invalidateQuickFind } from "@/lib/project-activity";
import {
  primaryAddress,
  readPublishConfig,
  siteHostname,
} from "./config";
import {
  buildSiteInput,
  buildSnapshot,
  usedImageIds,
  type SourceMedia,
  type SourcePage,
  type SourceProject,
  type SourceSettings,
} from "./build-input";
import { builtinTemplateImages } from "./builtin-images";
import {
  pauseFromSettings,
  redirectsFromRows,
  type RedirectRow,
} from "./live-pointer";
import { createPublishStore } from "./store";
import { createAdminClient } from "@/lib/supabase/admin";
import { getR2Object, hasWorkerCredentials } from "@/lib/cloudflare/storage";
import { markReferralPublished } from "@/lib/referral-rewards";
import { logTeamActivity } from "@/lib/activity/log";
import { isSubscribePluginEnabled } from "@/lib/subscribe/store";
import { isShowcasePluginEnabled } from "@/lib/showcase/store";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export type PublishContext = {
  supabase: Supabase;
  user: { id: string };
  team: { teamId: string; planId: string };
  project: { id: string; name: string; subdomain: string };
  /** The admin console publishes without the normal per-project rate limit. */
  bypassRateLimit?: boolean;
  /** Rebuild even when there are no draft changes (used after a domain goes live). */
  force?: boolean;
};

export class PublishError extends Error {
  code: string;
  publishId?: string;
  constructor(code: string, publishId?: string) {
    super(code);
    this.code = code;
    this.publishId = publishId;
  }
}

export type PublishResult = {
  publishId: string;
  status: "live" | "no_changes";
  url: string;
  warnings: string[];
  pagesCount: number;
  sizeBytes: number;
};

const PROBE_TIMEOUT_MS = 8_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Checks that the address visitors use really serves a styled page. */
async function probeLiveSiteOnce(url: string): Promise<void> {
  const response = await fetch(`${url}${url.includes("?") ? "&" : "?"}__gs_probe=${Date.now()}`, {
    headers: { "cache-control": "no-cache" },
    // A free address that redirects to the custom main address is already
    // serving the pointer. Following it would make a custom DNS problem look
    // like a failed publish.
    redirect: "manual",
    signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
  });
  if (response.status >= 300 && response.status < 400) return;
  if (!response.ok) throw new Error(`LIVE_PROBE_STATUS_${response.status}`);
  const html = await response.text();
  assertStyledHtml(html);
}

/** KV and DNS can take a few seconds to see a new pointer. */
async function probeLiveSite(url: string, attempts = 4): Promise<void> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      await probeLiveSiteOnce(url);
      return;
    } catch (error) {
      lastError = error;
      if (attempt < attempts) await sleep(700 * 2 ** (attempt - 1));
    }
  }
  throw lastError;
}

type LoadedSite = {
  project: SourceProject & {
    content_revision: number;
    review_state: string;
    suspended_reason: string | null;
    primary_host: string | null;
    plan_paused_at: string | null;
    redirect_free_address: boolean;
  };
  settings: SourceSettings | null;
  pages: SourcePage[];
  media: SourceMedia[];
  /** The plugins that are switched on for the website. */
  activePlugins: string[];
  redirects: RedirectRow[];
};

function asProject(row: Record<string, unknown>): LoadedSite["project"] {
  return {
    id: String(row.id),
    name: String(row.name),
    subdomain: String(row.subdomain),
    settings: row.settings ?? {},
    content_revision: Number(row.content_revision ?? 0),
    review_state: String(row.review_state ?? "none"),
    suspended_reason: (row.suspended_reason as string | null) ?? null,
    primary_host:
      typeof row.primary_host === "string" ? row.primary_host : null,
    plan_paused_at:
      typeof row.plan_paused_at === "string" ? row.plan_paused_at : null,
    redirect_free_address: row.redirect_free_address !== false,
  };
}

async function loadSite(
  supabase: Supabase,
  projectId: string,
): Promise<LoadedSite | null> {
  const { data: row, error } = await supabase
    .from("projects")
    .select(
      "id, name, subdomain, settings, content_revision, review_state, suspended_reason, primary_host, plan_paused_at, redirect_free_address",
    )
    .eq("id", projectId)
    .maybeSingle();

  if (error || !row) return null;
  const project = asProject(row as Record<string, unknown>);

  const [
    { data: settings },
    { data: pages },
    { data: media },
    { data: installs },
    { data: redirects },
  ] = await Promise.all([
      supabase
        .from("project_settings")
        .select(
          "theme, show_watermark, stats_enabled, seo_site_title, seo_description, seo_title_format, social_image_url, sitemap_include_images, search_indexing, tagline, timezone, theme_color, twitter_handle, address_parts, verification, maintenance, custom_404, ga",
        )
        .eq("project_id", projectId)
        .maybeSingle(),
      supabase
        .from("pages")
        .select(
          "id, title, path, position, is_homepage, blocks, show_in_menu, is_hidden, seo_title, seo_description, hide_from_search",
        )
        .eq("project_id", projectId)
        .order("position", { ascending: true }),
      supabase
        .from("media")
        .select("id, path, alt, width, height, mime")
        .eq("project_id", projectId)
        .is("deleted_at", null),
      supabase
        .from("plugin_installs")
        .select("plugin_id, state")
        .eq("project_id", projectId)
        .eq("state", "active"),
      supabase
        .from("redirects")
        .select("from_path, to_value, code")
        .eq("project_id", projectId),
    ]);

  const activePlugins = (installs ?? []).map((row) =>
    String((row as { plugin_id: unknown }).plugin_id),
  );
  if (!activePlugins.includes("subscribe")) {
    const subEnabled = await isSubscribePluginEnabled(supabase, projectId, project.settings);
    if (subEnabled) activePlugins.push("subscribe");
  }
  if (!activePlugins.includes("showcase")) {
    const scEnabled = await isShowcasePluginEnabled(supabase, projectId, project.settings);
    if (scEnabled) activePlugins.push("showcase");
  }
  const statsEnabled =
    (settings as { stats_enabled?: boolean | null } | null)?.stats_enabled !== false;
  if (statsEnabled && !activePlugins.includes("analytics")) {
    activePlugins.push("analytics");
  }

  return {
    project,
    settings: (settings as SourceSettings | null) ?? null,
    pages: (pages ?? []) as SourcePage[],
    media: (media ?? []) as SourceMedia[],
    activePlugins,
    redirects: (redirects ?? []) as RedirectRow[],
  };
}

async function readImageBytes(
  _supabase: Supabase,
  media: SourceMedia[],
): Promise<Map<string, Uint8Array>> {
  const bytes = new Map<string, Uint8Array>();
  if (!hasWorkerCredentials() || media.length === 0) return bytes;
  let cursor = 0;
  const workers = Array.from({ length: Math.min(4, media.length) }, async () => {
    while (cursor < media.length) {
      const item = media[cursor]!;
      cursor += 1;
      try {
        const object = await getR2Object(`media/${item.path}`).catch(() => null);
        if (object && object.bytes.byteLength > 0) {
          bytes.set(item.id, object.bytes);
        }
      } catch {
        // A missing picture only means it is left out of the site.
      }
    }
  });
  await Promise.all(workers);
  return bytes;
}

/** Publishes the current pages and settings, then flips the live pointer. */
export async function publishProject(
  ctx: PublishContext,
): Promise<PublishResult> {
  const config = readPublishConfig();
  const loaded = await loadSite(ctx.supabase, ctx.project.id);
  if (!loaded) throw new PublishError("PROJECT_NOT_FOUND");

  const { project, settings, pages, media, activePlugins, redirects } = loaded;
  if (project.suspended_reason) {
    throw new PublishError("SUSPENDED");
  }
  if (project.plan_paused_at) {
    throw new PublishError("PLAN_PAUSED");
  }
  if (project.review_state === "pending") {
    throw new PublishError("UNDER_REVIEW");
  }

  if (!ctx.bypassRateLimit) {
    const { data: rateOk, error: rateError } = await ctx.supabase.rpc(
      "publish_rate_ok",
      {
        p_project_id: project.id,
        p_max: 10,
        p_window_minutes: 60,
      },
    );
    if (rateError) throw new PublishError("UNKNOWN");
    if (rateOk !== true) throw new PublishError("PUBLISH_RATE_LIMITED");
  }

  if (!ctx.force) {
    const { data: hasChanges, error: changesError } = await ctx.supabase.rpc(
      "project_has_unpublished_changes",
      { p_project_id: project.id },
    );
    if (changesError) throw new PublishError("UNKNOWN");
    if (hasChanges !== true) {
      return {
        publishId: "",
        status: "no_changes",
        url: primaryAddress(config, project.subdomain, project.primary_host),
        warnings: [],
        pagesCount: pages.filter((page) => !page.is_hidden).length,
        sizeBytes: 0,
      };
    }
  }

  const { data: publishRow, error: insertError } = await ctx.supabase
    .from("publishes")
    .insert({
      project_id: project.id,
      status: "building",
      content_revision: project.content_revision,
      snapshot: buildSnapshot(project, settings, pages),
      pages_count: pages.filter((page) => !page.is_hidden).length,
      created_by: ctx.user.id,
    })
    .select("id")
    .single();

  if (insertError || !publishRow) throw new PublishError("UNKNOWN");
  const publishId = String(publishRow.id);

  try {
    const wantedImages = usedImageIds(pages);
    const socialImg = typeof settings?.social_image_url === "string" ? settings.social_image_url.trim() : "";
    if (socialImg) wantedImages.add(socialImg);
    const socialPathCandidates = new Set<string>();
    if (socialImg) {
      const noLead = socialImg.replace(/^\/+/, "");
      socialPathCandidates.add(noLead);
      socialPathCandidates.add(noLead.replace(/^(?:api\/)?media\//, ""));
      try {
        const pathname = new URL(socialImg).pathname.replace(/^\/+/, "");
        socialPathCandidates.add(pathname);
        socialPathCandidates.add(pathname.replace(/^(?:api\/)?media\//, ""));
      } catch {
        // Not a full URL
      }
    }
    const builtin = await builtinTemplateImages(
      pages,
      socialImg ? [socialImg] : undefined,
    );
    const usedMedia = [
      ...media.filter(
        (item) =>
          wantedImages.has(item.id) ||
          socialPathCandidates.has(item.path) ||
          socialPathCandidates.has(`media/${item.path}`) ||
          socialPathCandidates.has(`api/media/${item.path}`),
      ),
      ...builtin.media,
    ];
    const imageBytes = new Map([
      ...(await readImageBytes(ctx.supabase, usedMedia.filter(item=>!builtin.bytes.has(item.id)))),
      ...builtin.bytes,
    ]);
    const builtAt = new Date();

    const input = buildSiteInput({
      project,
      projectSettings: settings,
      pages,
      media: usedMedia,
      imageBytes,
      planId: ctx.team.planId,
      publishId,
      rootDomain:
        config.kind === "local" ? config.localRootDomain : config.rootDomain,
      primaryHost: project.primary_host,
      activePlugins,
      builtAt,
    });

    await addResponsiveImages(input.images??[]);
    const result = await buildSite(input);
    const searchChecks=runSeoChecks({
      siteTitle:input.settings.seo?.title??input.settings.businessName,
      siteDescription:input.settings.seo?.description,
      allowIndexing:input.settings.seo?.allowIndexing,
      socialImageUrl:input.settings.seo?.socialImage,
      missingAltCount:usedMedia.filter(image=>!image.alt?.trim() && !image.mime?.startsWith("video/")).length,
      pages:input.pages.map(page=>({id:page.id,title:page.title,seoTitle:page.seoTitle,seoDescription:page.seoDescription,isHome:!page.slug || page.slug==="/",noindex:page.noindex,isHidden:page.hidden})),
    });
    for(const check of searchChecks){
      if(check.status==="warn" || check.status==="bad")result.warnings.push(check.detail??`Review: ${check.title}`);
    }
    const store = createPublishStore(config);

    await store.writeShared(result.shared);

    const pagesCount = input.pages.filter((page) => !page.hidden).length;
    const { error: readyError } = await ctx.supabase
      .from("publishes")
      .update({
        status: "ready",
        pages_count: pagesCount,
        size_bytes: result.totalBytes,
        forms: result.forms,
        plugins: activePlugins,
        renderer_version: result.rendererVersion,
        css_hash: result.cssHash,
        css_bytes: result.cssBytes,
        build_meta: {
          rendererVersion: result.rendererVersion,
          cssHash: result.cssHash,
          cssBytes: result.cssBytes,
          warnings: result.warnings,
        },
      })
      .eq("id", publishId);
    if (readyError) throw new PublishError("PUBLISH_FAILED", publishId);

    await store.writeVersion(project.id, publishId, result.files);

    const hostname = siteHostname(config, project.subdomain);
    const previous = await store.getPointer(hostname).catch(() => null);
    const pointer = {
      siteId: project.id,
      publishId,
      state: "live" as const,
      builtAt: builtAt.toISOString(),
      plan: ctx.team.planId,
      pause: pauseFromSettings(settings?.maintenance),
      redirects: redirectsFromRows(redirects),
      primaryHost: project.primary_host ?? null,
      freeHost: hostname,
      redirectToPrimary: project.redirect_free_address,
    };
    await store.writePointer(hostname, pointer);

    if (config.kind === "cloudflare") {
      try {
        // The free address is the one we control. A custom main address may
        // still be waiting for DNS or proxy setup, so a failure there must not
        // roll back an otherwise good publish.
        await probeLiveSite(primaryAddress(config, project.subdomain, null));
        if (project.primary_host) {
          await probeLiveSite(
            primaryAddress(config, project.subdomain, project.primary_host),
            2,
          ).catch((error) => {
            console.warn("[publish] custom address probe failed", error);
          });
        }
      } catch (probeError) {
        console.error("[publish] live style probe failed", probeError);
        if (previous) {
          await store.writePointer(hostname, previous).catch((rollbackError) => {
            console.error("[publish] pointer rollback failed", rollbackError);
          });
        } else {
          await store
            .writePointer(hostname, { ...pointer, state: "unpublished" })
            .catch((rollbackError) => {
              console.error("[publish] pointer rollback failed", rollbackError);
            });
        }
        throw new PublishError("LIVE_PROBE_FAILED", publishId);
      }
    }

    // Keep each custom address self-contained for Workers running an older
    // build. New Workers read site:{siteId}, but the old ones read host:{host}
    // directly, so the copy must be refreshed on every successful publish.
    const { data: customHosts } = await ctx.supabase
      .from("domain_hostnames")
      .select("hostname")
      .eq("project_id", project.id)
      .in("status", ["active", "live"]);
    for (const row of customHosts ?? []) {
      const customHost = String(row.hostname ?? "").trim().toLowerCase();
      if (!customHost || customHost === hostname) continue;
      const existing = await store.getPointer(customHost).catch(() => null);
      await store
        .writeHostPointer(customHost, project.id, {
          planLapsed: existing?.planLapsed === true,
          supportPaused: existing?.supportPaused === true,
        })
        .catch((error) => {
          console.error(`[publish] could not update ${customHost}`, error);
        });
    }

    const now = new Date().toISOString();
    await ctx.supabase
      .from("publishes")
      .update({ status: "superseded" })
      .eq("project_id", project.id)
      .eq("status", "live");
    const { error: liveError } = await ctx.supabase
      .from("publishes")
      .update({ status: "live", live_at: now, finished_at: now })
      .eq("id", publishId);
    if (liveError) {
      console.error("[publish] pointer is live but the row could not be updated", liveError);
    }
    await ctx.supabase
      .from("projects")
      .update({ status: "published" })
      .eq("id", project.id);

    try {
      await markReferralPublished(createAdminClient(), ctx.user.id, project.id);
    } catch (referralError) {
      console.error("[publish] referral update failed", referralError);
    }

    invalidateQuickFind(ctx.team.teamId);
    await logTeamActivity({
      teamId: ctx.team.teamId,
      actor: { userId: ctx.user.id },
      event: "website_published",
      summary: `${project.name} was published`,
      project: { id: project.id, name: project.name },
      meta: { pages: pagesCount, publishId },
    }).catch(() => undefined);

    return {
      publishId,
      status: "live",
      url: primaryAddress(config, project.subdomain, project.primary_host),
      warnings: result.warnings,
      pagesCount,
      sizeBytes: result.totalBytes,
    };
  } catch (error) {
    const code = error instanceof PublishError ? error.code : "PUBLISH_FAILED";
    await ctx.supabase
      .from("publishes")
      .update({
        status: "failed",
        error_code: code,
        error_message:
          error instanceof Error ? error.message.slice(0, 500) : "Unknown error",
        finished_at: new Date().toISOString(),
      })
      .eq("id", publishId);
    if (error instanceof PublishError) throw error;
    console.error("[publish] failed", error);
    throw new PublishError(code, publishId);
  }
}

/** Takes a live website offline without deleting its files or history. */
export async function unpublishProject(ctx: PublishContext): Promise<void> {
  const config = readPublishConfig();
  const loaded = await loadSite(ctx.supabase, ctx.project.id);
  if (!loaded) throw new PublishError("PROJECT_NOT_FOUND");

  const { data: live } = await ctx.supabase
    .from("publishes")
    .select("id, live_at, finished_at, created_at")
    .eq("project_id", ctx.project.id)
    .eq("status", "live")
    .maybeSingle();
  if (!live) throw new PublishError("NO_LIVE_VERSION");

  const store = createPublishStore(config);
  await store.writePointer(
    siteHostname(config, loaded.project.subdomain),
    {
      siteId: ctx.project.id,
      publishId: String(live.id),
      state: "unpublished",
      builtAt: String(live.live_at ?? live.finished_at ?? live.created_at),
      plan: ctx.team.planId,
    },
  );

  await ctx.supabase
    .from("publishes")
    .update({ status: "offline" })
    .eq("id", live.id);
  await ctx.supabase
    .from("projects")
    .update({ status: "draft" })
    .eq("id", ctx.project.id);
  invalidateQuickFind(ctx.team.teamId);
  await logTeamActivity({
    teamId: ctx.team.teamId,
    actor: { userId: ctx.user.id },
    event: "website_unpublished",
    summary: `${loaded.project.name} was taken offline`,
    project: { id: loaded.project.id, name: loaded.project.name },
  }).catch(() => undefined);
}

/** Best-effort unpublish for deleted websites so live hosts stop serving stale content. */
export async function takeDeletedProjectOffline(
  supabase: Supabase,
  project: { id: string; subdomain?: string | null; primary_host?: string | null },
): Promise<void> {
  const config = readPublishConfig();
  const store = createPublishStore(config);
  const subdomain = typeof project.subdomain === "string" ? project.subdomain.trim() : "";
  const freeHost = subdomain ? siteHostname(config, subdomain) : null;

  try {
    if (freeHost) {
      const [{ data: live }, existingPointer] = await Promise.all([
        supabase
          .from("publishes")
          .select("id")
          .eq("project_id", project.id)
          .eq("status", "live")
          .maybeSingle(),
        store.getPointer(freeHost).catch(() => null),
      ]);
      const publishId = live?.id
        ? String(live.id)
        : existingPointer?.publishId || "offline";
      await store.writePointer(freeHost, {
        siteId: project.id,
        publishId,
        state: "unpublished",
        builtAt: new Date().toISOString(),
      });
    }
  } catch (error) {
    console.error("[publish] failed to unpublish deleted project free host", error);
  }

  try {
    const hosts = new Set<string>();
    if (typeof project.primary_host === "string" && project.primary_host.trim()) {
      hosts.add(project.primary_host.trim().toLowerCase());
    }
    const { data: customHosts } = await supabase
      .from("domain_hostnames")
      .select("hostname")
      .eq("project_id", project.id)
      .in("status", ["active", "live"]);
    for (const row of customHosts ?? []) {
      const host = String(row.hostname ?? "").trim().toLowerCase();
      if (host) hosts.add(host);
    }
    if (freeHost) hosts.delete(freeHost);
    for (const host of hosts) {
      await store.deleteHostPointer(host).catch((error) => {
        console.error(`[publish] failed to remove host pointer for ${host}`, error);
      });
    }
  } catch (error) {
    console.error("[publish] failed to clear deleted project custom hosts", error);
  }

  try {
    await supabase
      .from("publishes")
      .update({ status: "offline" })
      .eq("project_id", project.id)
      .eq("status", "live");
  } catch (error) {
    console.error("[publish] failed to mark deleted project publishes offline", error);
  }
}

export type RestoreResult = { publishId: string; url: string };

/** Flips the pointer back to an earlier successful version. */
export async function restorePublish(
  ctx: PublishContext,
  publishId: string,
): Promise<RestoreResult> {
  const config = readPublishConfig();
  const loaded = await loadSite(ctx.supabase, ctx.project.id);
  if (!loaded) throw new PublishError("PROJECT_NOT_FOUND");
  if (loaded.project.plan_paused_at) throw new PublishError("PLAN_PAUSED");

  const { data: target } = await ctx.supabase
    .from("publishes")
    .select("id, status, live_at, finished_at, created_at, size_bytes")
    .eq("id", publishId)
    .eq("project_id", ctx.project.id)
    .maybeSingle();
  if (!target) throw new PublishError("PUBLISH_NOT_FOUND");
  if (target.status === "live") {
    return {
      publishId: String(target.id),
      url: primaryAddress(config, loaded.project.subdomain, loaded.project.primary_host),
    };
  }
  if (!["offline", "superseded"].includes(String(target.status))) {
    throw new PublishError("PUBLISH_NOT_RESTORABLE");
  }

  const store = createPublishStore(config);
  const hostname = siteHostname(config, loaded.project.subdomain);
  await store.writePointer(hostname, {
    siteId: ctx.project.id,
    publishId: String(target.id),
    state: "live",
    builtAt: String(target.live_at ?? target.finished_at ?? target.created_at),
    plan: ctx.team.planId,
    pause: pauseFromSettings(loaded.settings?.maintenance),
    redirects: redirectsFromRows(loaded.redirects),
    primaryHost: loaded.project.primary_host ?? null,
    freeHost: hostname,
    redirectToPrimary: loaded.project.redirect_free_address,
  });

  const { data: customHosts } = await ctx.supabase
    .from("domain_hostnames")
    .select("hostname")
    .eq("project_id", ctx.project.id)
    .in("status", ["active", "live"]);
  for (const row of customHosts ?? []) {
    const customHost = String(row.hostname ?? "").trim().toLowerCase();
    if (!customHost || customHost === hostname) continue;
    const existing = await store.getPointer(customHost).catch(() => null);
    await store
      .writeHostPointer(customHost, ctx.project.id, {
        planLapsed: existing?.planLapsed === true,
        supportPaused: existing?.supportPaused === true,
      })
      .catch(() => undefined);
  }

  const now = new Date().toISOString();
  await ctx.supabase
    .from("publishes")
    .update({ status: "superseded" })
    .eq("project_id", ctx.project.id)
    .eq("status", "live");
  const { error } = await ctx.supabase
    .from("publishes")
    .update({ status: "live", live_at: now })
    .eq("id", target.id);
  if (error) {
    console.error("[publish] pointer restored but the row could not be updated", error);
  }
  await ctx.supabase
    .from("projects")
    .update({ status: "published" })
    .eq("id", ctx.project.id);
  invalidateQuickFind(ctx.team.teamId);
  await logTeamActivity({
    teamId: ctx.team.teamId,
    actor: { userId: ctx.user.id },
    event: "website_rolled_back",
    summary: `${loaded.project.name} was rolled back to an earlier version`,
    project: { id: loaded.project.id, name: loaded.project.name },
    meta: { publishId: target.id },
  }).catch(() => undefined);

  return {
    publishId: String(target.id),
    url: primaryAddress(config, loaded.project.subdomain, loaded.project.primary_host),
  };
}

/**
 * Rebuilds a live website with the current renderer stylesheet, but only when
 * the live version still matches the draft. This is used by the admin console
 * and by the scheduled rebuild job, so a stale stylesheet can be replaced
 * without silently publishing unfinished changes.
 */
export async function rebuildPublishedSite(
  ctx: PublishContext,
): Promise<PublishResult> {
  const loaded = await loadSite(ctx.supabase, ctx.project.id);
  if (!loaded) throw new PublishError("PROJECT_NOT_FOUND");

  const { data: live, error } = await ctx.supabase
    .from("publishes")
    .select("id, content_revision, renderer_version")
    .eq("project_id", ctx.project.id)
    .eq("status", "live")
    .maybeSingle();
  if (error) throw new PublishError("UNKNOWN");
  if (!live) throw new PublishError("NO_LIVE_VERSION");
  if (Number(live.content_revision) !== loaded.project.content_revision) {
    throw new PublishError("HAS_UNPUBLISHED_CHANGES");
  }

  return publishProject({
    ...ctx,
    force: true,
    bypassRateLimit: true,
  });
}
