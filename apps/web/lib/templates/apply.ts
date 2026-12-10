import { collectContentBlocks } from "@get-on/blocks";
import { requireSystemTemplate, materializeTemplate } from "@get-on/templates";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { extractQuotaErrorCode } from "@/lib/quotas";

type SupabaseLike = SupabaseClient;

export type ApplyMode = "full" | "design" | "pages" | "add";

export type ApplyTemplateArgs = {
  supabase: SupabaseLike;
  projectId: string;
  teamId: string;
  slug: string;
  mode?: ApplyMode;
  maxPages?: number | null;
  appliedBy?: string | null;
};

type ProjectRow = {
  id: string;
  name: string;
  subdomain: string;
  settings: unknown;
  status: string;
};

type PageRow = {
  id: string;
  title: string;
  path: string;
  position: number;
  is_homepage: boolean;
  blocks: unknown;
  show_in_menu?: boolean | null;
  seo_title?: string | null;
  seo_description?: string | null;
  is_hidden?: boolean | null;
  hide_from_search?: boolean | null;
};

export type Snapshot = {
  at: string;
  slug: string;
  theme: unknown;
  pages: Array<{
    title: string;
    path: string;
    position: number;
    isHome: boolean;
    blocks: unknown;
    showInMenu: boolean;
    seoTitle: string | null;
    seoDescription: string | null;
    isHidden: boolean;
    hideFromSearch: boolean;
  }>;
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function profileOf(project: ProjectRow, projectSettings?: unknown) {
  const settings = asRecord(project.settings);
  const ps = asRecord(projectSettings);
  const contact = asRecord(settings.contact);
  const addressParts = { ...asRecord(ps.address_parts), ...asRecord(settings.address_parts) };
  const social = Array.isArray(settings.socialLinks)
    ? (settings.socialLinks as Array<Record<string, unknown>>)
        .map((item) => ({ network: stringValue(item.network), url: stringValue(item.url) }))
        .filter((item) => item.url)
    : [];
  const formattedAddress = [
    stringValue(addressParts.street),
    stringValue(addressParts.city),
    stringValue(addressParts.region),
    stringValue(addressParts.postal),
    stringValue(addressParts.country),
  ].filter(Boolean).join(", ");
  return {
    businessName: project.name,
    tagline: stringValue(ps.tagline) || stringValue(settings.tagline),
    description: stringValue(settings.about),
    phone: stringValue(contact.phone),
    email: stringValue(contact.email),
    address: stringValue(contact.address) || formattedAddress,
    hoursNote: stringValue(settings.hours),
    social,
    businessType: stringValue(settings.businessType),
    city: stringValue(addressParts.city),
    region: stringValue(addressParts.region),
    country: stringValue(addressParts.country),
    areaServed: stringValue(settings.area_served ?? settings.areaServed),
    logo: Boolean(settings.logoData),
  };
}

function blockTypes(blocks: unknown): string[] {
  return collectContentBlocks(blocks).map((block) => block.type).filter(Boolean);
}

async function enablePluginsIfNeeded(
  supabase: SupabaseLike,
  projectId: string,
  blocks: unknown,
): Promise<{ subscribeEnabled: boolean }> {
  const types = new Set(blockTypes(blocks));
  if (types.has("contact-form")) {
    await supabase.rpc("enable_plugin", { p_project_id: projectId, p_plugin_id: "contact" });
  }
  if (types.has("subscribe-form")) {
    const { error: rpcError } = await supabase.rpc("enable_plugin", {
      p_project_id: projectId,
      p_plugin_id: "subscribe",
    });
    if (rpcError) {
      try {
        const admin = createAdminClient();
        await admin
          .from("plugin_installs")
          .upsert(
            { project_id: projectId, plugin_id: "subscribe", state: "active" },
            { onConflict: "project_id,plugin_id" },
          );
      } catch {
        // Ignore if admin env is unavailable in unit tests
      }
    }
    return { subscribeEnabled: true };
  }
  return { subscribeEnabled: false };
}

async function writeSnapshot(
  supabase: SupabaseLike,
  project: ProjectRow,
  slug: string,
  theme: unknown,
): Promise<Snapshot | null> {
  const { data: pages } = await supabase
    .from("pages")
    .select(
      "id, title, path, position, is_homepage, blocks, show_in_menu, seo_title, seo_description, is_hidden, hide_from_search",
    )
    .eq("project_id", project.id)
    .order("position", { ascending: true });

  const rows = (pages ?? []) as PageRow[];
  if (rows.length === 0) return null;

  const snapshot: Snapshot = {
    at: new Date().toISOString(),
    slug,
    theme,
    pages: rows.map((page) => ({
      title: page.title,
      path: page.path,
      position: page.position,
      isHome: page.is_homepage,
      blocks: page.blocks,
      showInMenu: page.show_in_menu !== false,
      seoTitle: page.seo_title ?? null,
      seoDescription: page.seo_description ?? null,
      isHidden: page.is_hidden === true,
      hideFromSearch: page.hide_from_search === true,
    })),
  };

  const settings = asRecord(project.settings);
  await supabase
    .from("projects")
    .update({
      settings: {
        ...settings,
        templateSnapshot: snapshot,
      },
    })
    .eq("id", project.id);

  return snapshot;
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

export function uniquePagePath(path: string, taken: Set<string>): string {
  const base = path.startsWith("/") ? path : `/${path}`;
  const clean = base.length > 1 ? base.replace(/\/+$/, "") : "/";
  if (clean !== "/" && !taken.has(clean.toLowerCase())) return clean;
  const stem = clean === "/" ? "/page" : clean;
  if (!taken.has(stem.toLowerCase())) return stem;
  let suffix = 2;
  while (taken.has(`${stem}-${suffix}`.toLowerCase())) suffix += 1;
  return `${stem}-${suffix}`;
}

export async function applyTemplateToProject({
  supabase,
  projectId,
  teamId,
  slug,
  mode = "full",
  maxPages = null,
  appliedBy = null,
}: ApplyTemplateArgs): Promise<
  | { ok: true; homePageId: string; pageCount: number; mode: ApplyMode }
  | {
      ok: false;
      error:
        | "NOT_FOUND"
        | "THEME_FAILED"
        | "PAGES_FAILED"
        | "SETTINGS_FAILED"
        | "NOTHING_TO_ADD"
        | "PAGE_LIMIT";
      code?: string;
    }
> {
  const pkg = requireSystemTemplate(slug);

  const { data: projectData } = await supabase
    .from("projects")
    .select("id, name, subdomain, settings, status")
    .eq("id", projectId)
    .eq("team_id", teamId)
    .maybeSingle();

  const project = projectData as ProjectRow | null;
  if (!project) return { ok: false, error: "NOT_FOUND" };

  const { data: settingsData } = await supabase
    .from("project_settings")
    .select("theme, tagline, address_parts, seo_site_title, seo_description")
    .eq("project_id", project.id)
    .maybeSingle();
  const settingsRow = settingsData as {
    theme?: unknown;
    tagline?: string | null;
    address_parts?: unknown;
    seo_site_title?: string | null;
    seo_description?: string | null;
  } | null;
  const previousTheme = settingsRow?.theme ?? null;

  const profile = profileOf(project, settingsData);
  const materialized = materializeTemplate(pkg, {
    profile,
    maxPages: mode === "add" ? null : maxPages,
    imageSeed: project.id,
  });
  const home = materialized.pages.find((page) => page.isHome) ?? materialized.pages[0]!;

  let existingPages: Array<{ id: string; path: string; position: number; is_homepage: boolean }> = [];
  let addedPages = materialized.pages;
  let existingHomeId: string | null = null;
  if (mode === "add") {
    const { data, error } = await supabase
      .from("pages")
      .select("id, path, position, is_homepage")
      .eq("project_id", project.id)
      .order("position", { ascending: true });
    if (error) return { ok: false, error: "PAGES_FAILED" };
    existingPages = (data ?? []) as typeof existingPages;
    existingHomeId = existingPages.find((page) => page.is_homepage)?.id ?? null;
    addedPages = materialized.pages.filter((page) => !page.isHome);
    if (addedPages.length === 0) return { ok: false, error: "NOTHING_TO_ADD" };
    if (maxPages !== null && existingPages.length + addedPages.length > maxPages) {
      return { ok: false, error: "PAGE_LIMIT" };
    }
  }

  const snapshot =
    mode === "full" || mode === "add"
      ? await writeSnapshot(supabase, project, slug, previousTheme)
      : null;

  if (mode !== "pages") {
    const defaultSeoDesc = (
      profile.tagline ||
      profile.description ||
      pkg.meta.description ||
      home.seoDescription ||
      ""
    )
      .trim()
      .slice(0, 160);
    const { error: themeError } = await supabase.from("project_settings").upsert(
      {
        project_id: project.id,
        theme: materialized.theme,
        ...(mode === "full" && !stringValue(settingsRow?.seo_site_title)
          ? { seo_site_title: project.name.slice(0, 60) }
          : {}),
        ...(mode === "full" && !stringValue(settingsRow?.seo_description) && defaultSeoDesc
          ? { seo_description: defaultSeoDesc }
          : {}),
      },
      { onConflict: "project_id" },
    );
    if (themeError) {
      return {
        ok: false,
        error: "THEME_FAILED",
        code: extractQuotaErrorCode(themeError) ?? undefined,
      };
    }
  }

  let shouldEnableSubscribe = false;

  if (mode === "add") {
    const taken = new Set(existingPages.map((page) => page.path.toLowerCase()));
    const startPosition = existingPages.reduce((max, page) => Math.max(max, page.position), -1) + 1;
    const templateHomeId = home.id;
    const pageIdMap = new Map<string, string>();
    if (existingHomeId && templateHomeId) {
      pageIdMap.set(templateHomeId, existingHomeId);
    }
    const generatedIds = addedPages.map((page) => {
      const nextId = crypto.randomUUID();
      pageIdMap.set(page.id, nextId);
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
    const remappedBlocksList: unknown[] = [];
    const rows = addedPages.map((page, index) => {
      const path = uniquePagePath(page.path, taken);
      taken.add(path.toLowerCase());
      const blocks = remapBlocks(page.blocks);
      remappedBlocksList.push(blocks);
      return {
        id: generatedIds[index]!,
        project_id: project.id,
        title: page.title,
        path,
        position: startPosition + index,
        is_homepage: false,
        blocks,
        show_in_menu: page.showInMenu,
        seo_title: page.seoTitle || null,
        seo_description: page.seoDescription || null,
        is_hidden: false,
        hide_from_search: false,
      };
    });

    const { error: pageError } = await supabase.from("pages").insert(rows);
    if (pageError) {
      console.error("[templates] add pages insert failed", pageError);
      return {
        ok: false,
        error: "PAGES_FAILED",
        code: extractQuotaErrorCode(pageError) ?? undefined,
      };
    }

    for (const blocks of remappedBlocksList) {
      const res = await enablePluginsIfNeeded(supabase, project.id, blocks);
      if (res.subscribeEnabled) shouldEnableSubscribe = true;
    }
  } else if (mode !== "design") {
    const { error: deleteError } = await supabase
      .from("pages")
      .delete()
      .eq("project_id", project.id);
    if (deleteError) {
      console.error("[templates] clear pages failed", deleteError);
      return {
        ok: false,
        error: "PAGES_FAILED",
        code: extractQuotaErrorCode(deleteError) ?? undefined,
      };
    }

    const pageIdMap = new Map<string, string>();
    const generatedIds = materialized.pages.map((page) => {
      const nextId = crypto.randomUUID();
      pageIdMap.set(page.id, nextId);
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
    const remappedBlocksList: unknown[] = [];
    const rows = materialized.pages.map((page, index) => {
      const blocks = remapBlocks(page.blocks);
      remappedBlocksList.push(blocks);
      return {
        id: generatedIds[index]!,
        project_id: project.id,
        title: page.title,
        path: page.path,
        position: page.position,
        is_homepage: page.isHome,
        blocks,
        show_in_menu: page.showInMenu,
        seo_title: page.seoTitle || null,
        seo_description: page.seoDescription || null,
        is_hidden: false,
        hide_from_search: false,
      };
    });

    const { error: pageError } = await supabase.from("pages").insert(rows);
    if (pageError) {
      console.error("[templates] replace pages insert failed", pageError);
      return {
        ok: false,
        error: "PAGES_FAILED",
        code: extractQuotaErrorCode(pageError) ?? undefined,
      };
    }

    for (const blocks of remappedBlocksList) {
      const res = await enablePluginsIfNeeded(supabase, project.id, blocks);
      if (res.subscribeEnabled) shouldEnableSubscribe = true;
    }
  }

  const settings = asRecord(project.settings);
  const nextSettings = {
    ...settings,
    ...(shouldEnableSubscribe ? { subscribeEnabled: true } : {}),
    templateOrigin: {
      slug,
      name: pkg.meta.name,
      version: 1,
      appliedAt: new Date().toISOString(),
      mode,
      snapshotAt: snapshot?.at ?? null,
    },
  };

  const { error: settingsError } = await supabase
    .from("projects")
    .update({ settings: nextSettings })
    .eq("id", project.id);
  if (settingsError) return { ok: false, error: "SETTINGS_FAILED" };

  void appliedBy;

  const resolvedHomeId =
    mode === "add"
      ? existingHomeId ?? home.id
      : materialized.pages.find((page) => page.isHome)?.id ?? home.id;
  const homePageId =
    mode === "full" || mode === "pages"
      ? (await supabase
          .from("pages")
          .select("id")
          .eq("project_id", project.id)
          .eq("is_homepage", true)
          .maybeSingle()).data?.id ?? resolvedHomeId
      : resolvedHomeId;
  const pageCount = mode === "add" ? addedPages.length : materialized.pages.length;
  return { ok: true, homePageId: String(homePageId), pageCount, mode };
}

export async function restoreTemplateSnapshot({
  supabase,
  projectId,
  teamId,
}: {
  supabase: SupabaseLike;
  projectId: string;
  teamId: string;
}): Promise<{ ok: true; homePageId: string } | { ok: false; error: string }> {
  const { data: projectData } = await supabase
    .from("projects")
    .select("id, settings")
    .eq("id", projectId)
    .eq("team_id", teamId)
    .maybeSingle();
  const project = projectData as { id: string; settings: unknown } | null;
  if (!project) return { ok: false, error: "NOT_FOUND" };

  const settings = asRecord(project.settings);
  const snapshot = asRecord(settings.templateSnapshot) as unknown as Snapshot;
  if (!snapshot || !Array.isArray(snapshot.pages) || snapshot.pages.length === 0) {
    return { ok: false, error: "NO_SNAPSHOT" };
  }

  if (snapshot.theme) {
    const { error } = await supabase.from("project_settings").upsert(
      { project_id: project.id, theme: snapshot.theme },
      { onConflict: "project_id" },
    );
    if (error) return { ok: false, error: "THEME_FAILED" };
  }

  const { error: deleteError } = await supabase.from("pages").delete().eq("project_id", project.id);
  if (deleteError) return { ok: false, error: "PAGES_FAILED" };

  const rows = snapshot.pages.map((page) => ({
    project_id: project.id,
    title: page.title,
    path: page.path,
    position: page.position,
    is_homepage: page.isHome,
    blocks: page.blocks,
    show_in_menu: page.showInMenu,
    seo_title: page.seoTitle,
    seo_description: page.seoDescription,
    is_hidden: page.isHidden,
    hide_from_search: page.hideFromSearch,
  }));

  const { data: inserted, error: insertError } = await supabase
    .from("pages")
    .insert(rows)
    .select("id, is_homepage")
    .order("position", { ascending: true });
  if (insertError) return { ok: false, error: "PAGES_FAILED" };

  const rest = { ...settings };
  delete rest.templateSnapshot;
  delete rest.templateOrigin;
  await supabase.from("projects").update({ settings: rest }).eq("id", project.id);

  const home =
    ((inserted ?? []) as Array<{ id: string; is_homepage: boolean }>).find((page) => page.is_homepage) ??
    ((inserted ?? []) as Array<{ id: string; is_homepage: boolean }>)[0];
  if (!home) return { ok: false, error: "PAGES_FAILED" };
  return { ok: true, homePageId: home.id };
}

export function snapshotOf(settings: unknown): Snapshot | null {
  const record = asRecord(settings);
  const value = asRecord(record.templateSnapshot);
  if (!Array.isArray(value.pages) || value.pages.length === 0) return null;
  return value as unknown as Snapshot;
}

export function templateOriginOf(settings: unknown): { slug: string; name?: string; appliedAt?: string } | null {
  const record = asRecord(settings);
  const origin = asRecord(record.templateOrigin);
  if (typeof origin.slug !== "string") return null;
  return {
    slug: origin.slug,
    name: typeof origin.name === "string" ? origin.name : undefined,
    appliedAt: typeof origin.appliedAt === "string" ? origin.appliedAt : undefined,
  };
}
