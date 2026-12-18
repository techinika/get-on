"use server";

import { revalidatePath } from "next/cache";
import { blockSchema, countNodes, customCodeLimits, migrateV4ToV5, preparePageContentForSave, resolveThemeColors, smartNodeFromBlock, validateContentV5, type ContentNode, type PageContentV5, type Theme } from "@get-on/blocks";
import { createClient } from "@/lib/supabase/server";
import { getCurrentTeam } from "@/lib/team";
import { publicMediaUrl } from "@/lib/media";
import { generatePageWithAi, generateSectionsWithAi, writeWithAi } from "@/lib/ai/actions";
import { materializeTemplate, requireSystemTemplate } from "@get-on/templates";
import { templatesForPlan } from "@/lib/templates/catalog";
import { parseTheme } from "@/lib/publishing/build-input";
import { touchProject } from "@/lib/project-activity";
import { parseDesignPrefs } from "@/lib/ai/design-prefs";
import {
  mergeDesignPrefsWithTuning,
  parsePromptTuning,
  resolveGenerationParams,
  type PromptTuningConfig,
} from "@/lib/ai/prompt-tuning";
import { STRUCTURED_TASKS, TEXT_TASKS } from "@/lib/ai/tasks";
import { nextDemotedHomePath } from "@/lib/pages/homepage";

export type EditorTemplateItem = {
  slug: string;
  name: string;
  tagline: string;
  description: string;
  category: string;
  tags: string[];
  planMin: string;
  requiredPlan: string | null;
  available: boolean;
  pageCount: number;
  featured: boolean;
};

export async function listEditorTemplates(): Promise<EditorTemplateItem[]> {
  const current = await getCurrentTeam();
  if (!current) return [];
  return templatesForPlan(current.team.planId).map((item) => ({
    slug: item.slug,
    name: item.name,
    tagline: item.tagline,
    description: item.description,
    category: item.category,
    tags: item.tags ?? [],
    planMin: item.planMin,
    requiredPlan: item.requiredPlan ?? null,
    available: item.available,
    pageCount: item.pageCount,
    featured: item.featured,
  }));
}

type SaveResult =
  | { ok: true; revision: number }
  | { ok: false; code: "AUTH" | "FORBIDDEN" | "INVALID" | "REVISION_CONFLICT" | "TOO_LARGE" | "UNKNOWN"; message: string };

export async function savePageContent(input: {
  projectId: string;
  pageId: string;
  content: PageContentV5;
  expectedRevision: number;
}): Promise<SaveResult> {
  const current = await getCurrentTeam();
  if (!current) return { ok: false, code: "AUTH", message: "Please sign in again." };
  if (!["owner", "admin", "editor"].includes(current.team.role)) {
    return { ok: false, code: "FORBIDDEN", message: "Only editors, admins and the owner can change this page." };
  }

  const validated = preparePageContentForSave(input.content);
  if (!validated.ok) {
    return {
      ok: false,
      code: "INVALID",
      message: validated.errors[0]?.message ?? "Those changes could not be saved.",
    };
  }
  const content = validated.content;
  const bytes = new TextEncoder().encode(JSON.stringify(content)).length;
  if (bytes > 1024 * 1024) {
    return { ok: false, code: "TOO_LARGE", message: "This page is too big. Remove something and try again." };
  }
  const cssBytes = new TextEncoder().encode(content.css ?? "").length;
  if (cssBytes > 20 * 1024) {
    return { ok: false, code: "TOO_LARGE", message: "Page CSS must be 20 KB or less. Remove some rules and try again." };
  }

  const supabase = await createClient();
  const { data: page, error: pageError } = await supabase
    .from("pages")
    .select("id, project_id, blocks")
    .eq("id", input.pageId)
    .eq("project_id", input.projectId)
    .maybeSingle();
  if (pageError) {
    console.error("[editor] draft lookup failed", { pageId: input.pageId, code: pageError.code });
    return { ok: false, code: "UNKNOWN", message: "Couldn’t load the current draft. Try saving again." };
  }
  if (!page) return { ok: false, code: "FORBIDDEN", message: "We could not find that page." };

  const stored = page.blocks as { schemaVersion?: number } | null;
  if (stored?.schemaVersion !== 5 && content.meta?.migratedFrom) {
    const { data: snapshot } = await supabase
      .from("page_versions")
      .select("id")
      .eq("page_id", input.pageId)
      .eq("label", "before_editor_v3")
      .limit(1)
      .maybeSingle();
    if (!snapshot) {
      await supabase.from("page_versions").insert({
        page_id: input.pageId,
        content: stored,
        reason: "before_editor_v3",
        label: "before_editor_v3",
        block_count: Array.isArray((stored as { blocks?: unknown[] })?.blocks)
          ? (stored as { blocks: unknown[] }).blocks.length
          : 0,
        created_by: current.user.id,
      });
    }
  }

  const { data, error } = await supabase.rpc("save_page_content", {
    p_page_id: input.pageId,
    p_content: content,
    p_expected_revision: input.expectedRevision,
  });

  if (error) {
    if (error.message.includes("REVISION_CONFLICT")) {
      return {
        ok: false,
        code: "REVISION_CONFLICT",
        message: "Someone else changed this page. Reload to see their changes.",
      };
    }
    if (error.message.includes("CONTENT_TOO_LARGE") || error.message.includes("TOO_MANY")) {
      return { ok: false, code: "TOO_LARGE", message: "This page is too big. Remove something and try again." };
    }
    console.error("[editor] draft save failed", { pageId: input.pageId, code: error.code, expectedRevision: input.expectedRevision });
    return { ok: false, code: "UNKNOWN", message: "Your changes could not be saved. Try again." };
  }

  if (!Number.isSafeInteger(data) || data <= input.expectedRevision) {
    return { ok: false, code: "UNKNOWN", message: "Couldn’t confirm the saved revision. Keep this page open." };
  }

  revalidatePath(`/dashboard/projects/${input.projectId}/pages/${input.pageId}`);
  revalidatePath(`/dashboard/projects/${input.projectId}/pages`);
  revalidatePath(`/dashboard/projects/${input.projectId}`);
  return { ok: true, revision: Number(data) };
}


export type EditorAiSectionsResult =
  | { ok: true; nodes: ContentNode[]; credits: number; requestId: string }
  | { ok: false; code: string; message: string };

export async function generateEditorSections(input: {
  projectId: string;
  brief: string;
  tuningOverride?: PromptTuningConfig;
}): Promise<EditorAiSectionsResult> {
  const result = await generateSectionsWithAi({
    projectId: input.projectId,
    brief: input.brief,
    ...(input.tuningOverride ? { tuningOverride: input.tuningOverride } : {}),
  });
  if (!result.ok) return { ok: false, code: result.code, message: result.message };
  const blocks = Array.isArray(result.data) ? result.data : [];
  const nodes: ContentNode[] = [];
  for (const block of blocks) {
    const parsed = blockSchema.safeParse(block);
    if (parsed.success) nodes.push(smartNodeFromBlock(parsed.data));
  }
  if (nodes.length === 0) {
    return { ok: false, code: "AI_BAD_RESULT", message: "AI did not send a usable section. Try again." };
  }
  return { ok: true, nodes, credits: result.credits, requestId: result.requestId };
}

export async function generateEditorPage(input: {
  projectId: string;
  brief: string;
  tuningOverride?: PromptTuningConfig;
}): Promise<EditorAiSectionsResult> {
  const result = await generatePageWithAi({
    projectId: input.projectId,
    brief: input.brief,
    ...(input.tuningOverride ? { tuningOverride: input.tuningOverride } : {}),
  });
  if (!result.ok) return { ok: false, code: result.code, message: result.message };
  const blocks = Array.isArray(result.data) ? result.data : [];
  const nodes: ContentNode[] = [];
  for (const block of blocks) {
    const parsed = blockSchema.safeParse(block);
    if (parsed.success) nodes.push(smartNodeFromBlock(parsed.data));
  }
  if (nodes.length === 0) {
    return { ok: false, code: "AI_BAD_RESULT", message: "AI did not send a usable page. Try again." };
  }
  return { ok: true, nodes, credits: result.credits, requestId: result.requestId };
}

export type EditorAiTextResult =
  | { ok: true; text: string; credits: number }
  | { ok: false; code: string; message: string };

export async function improveEditorText(input: {
  projectId: string;
  text: string;
  instruction: string;
  tuningOverride?: PromptTuningConfig;
}): Promise<EditorAiTextResult> {
  const text = input.text.trim();
  if (text.length === 0) {
    return { ok: false, code: "AI_EMPTY", message: "Write something first, then ask AI to help." };
  }
  const result = await writeWithAi({
    projectId: input.projectId,
    taskId: "text.improve",
    text: `${input.instruction.trim()}\n\n${text}`,
    existingText: text,
    ...(input.tuningOverride ? { tuningOverride: input.tuningOverride } : {}),
  });
  if (!result.ok) return { ok: false, code: result.code, message: result.message };
  return { ok: true, text: result.text.trim(), credits: result.credits };
}

export type SavePromptTuningResult =
  | { ok: true; tuning: PromptTuningConfig }
  | { ok: false; code: string; message: string };

export async function saveEditorPromptTuning(input: {
  projectId: string;
  tuning: PromptTuningConfig;
}): Promise<SavePromptTuningResult> {
  const current = await getCurrentTeam();
  if (!current) return { ok: false, code: "AUTH", message: "Please sign in again." };
  if (!["owner", "admin", "editor"].includes(current.team.role)) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "Only editors, admins and the owner can save AI prompt tuning.",
    };
  }

  const supabase = await createClient();
  const { data: project } = await supabase
    .from("projects")
    .select("id, settings, deleted_at")
    .eq("id", input.projectId)
    .eq("team_id", current.team.teamId)
    .maybeSingle();
  if (!project || project.deleted_at) {
    return { ok: false, code: "NOT_FOUND", message: "We could not find that website." };
  }

  const normalized = parsePromptTuning(input.tuning);

  const { data: settingsRow } = await supabase
    .from("project_settings")
    .select("brand_voice, design_prefs")
    .eq("project_id", input.projectId)
    .maybeSingle();

  const existingBrandVoice =
    settingsRow?.brand_voice && typeof settingsRow.brand_voice === "object"
      ? (settingsRow.brand_voice as Record<string, unknown>)
      : {};
  const nextBrandVoice: Record<string, unknown> = {
    ...existingBrandVoice,
    promptTuning: normalized,
  };
  const nextDesignPrefs = mergeDesignPrefsWithTuning(
    parseDesignPrefs(settingsRow?.design_prefs),
    normalized,
  );

  const { error: settingsErr } = await supabase.from("project_settings").upsert(
    {
      project_id: input.projectId,
      brand_voice: nextBrandVoice,
      design_prefs: nextDesignPrefs,
    },
    { onConflict: "project_id" },
  );
  if (settingsErr) {
    return {
      ok: false,
      code: "UNKNOWN",
      message: "Could not save prompt tuning settings. Try again.",
    };
  }

  const projectSettings =
    project.settings && typeof project.settings === "object"
      ? (project.settings as Record<string, unknown>)
      : {};
  const nextTemplateSlug =
    normalized.archetype && normalized.archetype !== "auto"
      ? normalized.archetype
      : null;
  if (nextTemplateSlug !== (typeof projectSettings.templateSlug === "string" ? projectSettings.templateSlug : null)) {
    const nextProjectSettings: Record<string, unknown> = { ...projectSettings };
    if (nextTemplateSlug) {
      nextProjectSettings.templateSlug = nextTemplateSlug;
    } else {
      delete nextProjectSettings.templateSlug;
    }
    await supabase
      .from("projects")
      .update({ settings: nextProjectSettings })
      .eq("id", input.projectId)
      .eq("team_id", current.team.teamId);
  }

  await touchProject(supabase, input.projectId);
  revalidatePath(`/dashboard/projects/${input.projectId}`);
  revalidatePath(`/dashboard/projects/${input.projectId}/pages`);
  revalidatePath(`/dashboard/projects/${input.projectId}/settings`, "layout");
  revalidatePath(`/dashboard/projects/${input.projectId}/settings/writing`);
  return { ok: true, tuning: normalized };
}

export type TestPromptTuningResult =
  | {
      ok: true;
      mode: "section" | "page" | "copy";
      nodes: ContentNode[];
      text: string;
      credits: number;
      requestId: string;
      effectiveParams: {
        temperature: number;
        maxOutputTokens: number;
        archetype: string;
        modelPreference: PromptTuningConfig["modelPreference"];
      };
    }
  | { ok: false; code: string; message: string };

export async function testEditorPromptTuning(input: {
  projectId: string;
  mode: "section" | "page" | "copy";
  brief: string;
  tuning: PromptTuningConfig;
}): Promise<TestPromptTuningResult> {
  const current = await getCurrentTeam();
  if (!current) return { ok: false, code: "AUTH", message: "Please sign in again." };
  if (!["owner", "admin", "editor"].includes(current.team.role)) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "Only editors, admins and the owner can test AI generation.",
    };
  }

  const cleanBrief = input.brief.trim();
  if (cleanBrief.length === 0) {
    return {
      ok: false,
      code: "AI_TOO_LONG",
      message: "Write a short prompt brief to test first.",
    };
  }
  if (cleanBrief.length > 4000) {
    return {
      ok: false,
      code: "AI_TOO_LONG",
      message: "Keep the test brief under 4,000 characters.",
    };
  }

  const parsedTuning = parsePromptTuning(input.tuning);
  const taskDef =
    input.mode === "section"
      ? STRUCTURED_TASKS["section.generate"]!
      : input.mode === "page"
        ? STRUCTURED_TASKS["page.generate"]!
        : TEXT_TASKS["text.write"]!;
  const resolved = resolveGenerationParams(parsedTuning, {
    taskId: taskDef.taskId,
    temperature: taskDef.temperature,
    maxOutputTokens: taskDef.maxOutputTokens,
    expectedOutputTokens: taskDef.expectedOutputTokens,
    requirement: taskDef.requirement,
  });

  if (input.mode === "copy") {
    const res = await writeWithAi({
      projectId: input.projectId,
      taskId: "text.write",
      text: cleanBrief,
      tuningOverride: parsedTuning,
    });
    if (!res.ok) return { ok: false, code: res.code, message: res.message };
    return {
      ok: true,
      mode: "copy",
      nodes: [],
      text: res.text.trim(),
      credits: res.credits,
      requestId: res.requestId,
      effectiveParams: {
        temperature: resolved.temperature,
        maxOutputTokens: resolved.maxOutputTokens,
        archetype: parsedTuning.archetype,
        modelPreference: parsedTuning.modelPreference,
      },
    };
  }

  const genRes =
    input.mode === "section"
      ? await generateSectionsWithAi({
          projectId: input.projectId,
          brief: cleanBrief,
          tuningOverride: parsedTuning,
        })
      : await generatePageWithAi({
          projectId: input.projectId,
          brief: cleanBrief,
          tuningOverride: parsedTuning,
        });
  if (!genRes.ok) return { ok: false, code: genRes.code, message: genRes.message };

  const blocks = Array.isArray(genRes.data) ? genRes.data : [];
  const nodes: ContentNode[] = [];
  for (const block of blocks) {
    const parsedBlock = blockSchema.safeParse(block);
    if (parsedBlock.success) nodes.push(smartNodeFromBlock(parsedBlock.data));
  }
  if (nodes.length === 0) {
    return {
      ok: false,
      code: "AI_BAD_RESULT",
      message: "AI did not return a usable section block. Adjust constraints and retry.",
    };
  }

  return {
    ok: true,
    mode: input.mode,
    nodes,
    text: "",
    credits: genRes.credits,
    requestId: genRes.requestId,
    effectiveParams: {
      temperature: resolved.temperature,
      maxOutputTokens: resolved.maxOutputTokens,
      archetype: parsedTuning.archetype,
      modelPreference: parsedTuning.modelPreference,
    },
  };
}


export type EditorMediaItem = {
  id: string;
  src: string;
  alt: string;
  width?: number;
  height?: number;
  mime?: string | null;
};

export async function listEditorMedia(projectId: string): Promise<EditorMediaItem[]> {
  const current = await getCurrentTeam();
  if (!current) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("media")
    .select("id, path, mime, width, height, alt")
    .eq("project_id", projectId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(120);
  return (data ?? []).map((row) => ({
    id: String(row.id),
    src: publicMediaUrl(String(row.path)),
    alt: String(row.alt ?? ""),
    width: row.width ? Number(row.width) : undefined,
    height: row.height ? Number(row.height) : undefined,
    mime: row.mime ? String(row.mime) : null,
  }));
}

export type PageBasicsResult =
  | {
      ok: true;
      title?: string;
      path?: string;
      showInMenu?: boolean;
      seoTitle?: string;
      seoDescription?: string;
    }
  | { ok: false; code: string; message: string };

function slugPagePath(input: string): string {
  return (
    "/" +
    input
      .trim()
      .toLowerCase()
      .replace(/\s+/g, "-")
      .replace(/[^a-z0-9-]/g, "")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "")
  );
}

export async function updatePageBasics(input: {
  projectId: string;
  pageId: string;
  title?: string | null;
  path?: string | null;
  showInMenu?: boolean;
  seoTitle?: string | null;
  seoDescription?: string | null;
}): Promise<PageBasicsResult> {
  const current = await getCurrentTeam();
  if (!current) return { ok: false, code: "AUTH", message: "Please sign in again." };
  if (!["owner", "admin", "editor"].includes(current.team.role)) {
    return { ok: false, code: "FORBIDDEN", message: "Only editors, admins and the owner can change page settings." };
  }
  const title = input.title == null ? undefined : input.title.trim();
  const path = input.path == null ? undefined : slugPagePath(input.path);
  const hasSeoTitle = input.seoTitle !== undefined;
  const hasSeoDesc = input.seoDescription !== undefined;
  const seoTitle = hasSeoTitle ? String(input.seoTitle ?? "").trim().slice(0, 60) : undefined;
  const seoDescription = hasSeoDesc ? String(input.seoDescription ?? "").trim().slice(0, 160) : undefined;

  if (title !== undefined && title.length === 0) {
    return { ok: false, code: "INVALID", message: "Give the page a title." };
  }
  if (path !== undefined && path !== "/" && !/^\/[a-z0-9-]+$/.test(path)) {
    return { ok: false, code: "INVALID", message: "That page address is not valid." };
  }
  if (
    title === undefined &&
    path === undefined &&
    typeof input.showInMenu !== "boolean" &&
    !hasSeoTitle &&
    !hasSeoDesc
  ) {
    return { ok: true };
  }

  const supabase = await createClient();
  const { data: page } = await supabase
    .from("pages")
    .select("id, path, is_homepage")
    .eq("id", input.pageId)
    .eq("project_id", input.projectId)
    .maybeSingle();
  if (!page) return { ok: false, code: "NOT_FOUND", message: "We could not find that page." };

  const updates: Record<string, unknown> = {};
  if (title !== undefined) updates.title = title;
  if (typeof input.showInMenu === "boolean") updates.show_in_menu = input.showInMenu;
  if (hasSeoTitle) updates.seo_title = seoTitle || null;
  if (hasSeoDesc) updates.seo_description = seoDescription || null;
  if (path !== undefined) {
    const isPromotingToRoot = path === "/" && !page.is_homepage;
    if (path !== page.path && !isPromotingToRoot) {
      const { data: clash } = await supabase
        .from("pages")
        .select("id")
        .eq("project_id", input.projectId)
        .eq("path", path)
        .neq("id", input.pageId)
        .maybeSingle();
      if (clash) {
        return { ok: false, code: "PAGE_PATH_TAKEN", message: "That page address is already in use." };
      }
    }
    updates.path = path;
    if (isPromotingToRoot) {
      updates.is_homepage = true;
      const { data: projectPages, error: listError } = await supabase
        .from("pages")
        .select("id, path, is_homepage")
        .eq("project_id", input.projectId);
      if (listError || !projectPages) {
        return { ok: false, code: "UNKNOWN", message: "The previous homepage could not be updated." };
      }
      const taken = new Set(
        projectPages
          .filter((p) => p.id !== input.pageId && !p.is_homepage)
          .map((p) => String(p.path)),
      );
      for (const prevHome of projectPages.filter(
        (p) => (p.is_homepage || p.path === "/") && p.id !== input.pageId,
      )) {
        const demotedPath = nextDemotedHomePath(taken);
        taken.add(demotedPath);
        const { error: demoteError } = await supabase
          .from("pages")
          .update({ is_homepage: false, path: demotedPath })
          .eq("id", prevHome.id)
          .eq("project_id", input.projectId);
        if (demoteError) {
          return { ok: false, code: "UNKNOWN", message: "The previous homepage could not be updated." };
        }
      }
    }
  }
  updates.updated_at = new Date().toISOString();
  updates.updated_by = current.user.id;

  const { error } = await supabase.from("pages").update(updates).eq("id", input.pageId);
  if (error) return { ok: false, code: "UNKNOWN", message: "The page settings could not be saved." };
  revalidatePath(`/dashboard/projects/${input.projectId}/pages`);
  revalidatePath(`/dashboard/projects/${input.projectId}/pages/${input.pageId}`);
  return {
    ok: true,
    ...(title !== undefined ? { title } : {}),
    ...(path !== undefined ? { path } : {}),
    ...(typeof input.showInMenu === "boolean" ? { showInMenu: input.showInMenu } : {}),
    ...(hasSeoTitle ? { seoTitle: seoTitle ?? "" } : {}),
    ...(hasSeoDesc ? { seoDescription: seoDescription ?? "" } : {}),
  };
}

export async function saveEditorSiteSettings(input: {
  projectId: string;
  theme?: Theme;
  business?: {
    name?: string;
    tagline?: string;
    phone?: string;
    email?: string;
    address?: string;
    hours?: string;
    socialLinks?: { network: string; url: string }[];
  };
}): Promise<{ ok: true } | { ok: false; code: string; message: string }> {
  const current = await getCurrentTeam();
  if (!current) return { ok: false, code: "AUTH", message: "Please sign in again." };
  if (!["owner", "admin", "editor"].includes(current.team.role)) {
    return { ok: false, code: "FORBIDDEN", message: "Only editors, admins and the owner can change site style or header/footer." };
  }

  const supabase = await createClient();
  const { data: project } = await supabase
    .from("projects")
    .select("id, name, settings")
    .eq("id", input.projectId)
    .eq("team_id", current.team.teamId)
    .maybeSingle();
  if (!project) {
    return { ok: false, code: "NOT_FOUND", message: "We could not find that website." };
  }

  const business = input.business;
  if (business) {
    const cleanName = typeof business.name === "string" ? business.name.trim().slice(0, 60) : "";
    if (cleanName && cleanName.length < 2) {
      return { ok: false, code: "INVALID", message: "Business name should be at least 2 characters." };
    }
    const cleanEmail = typeof business.email === "string" ? business.email.trim().slice(0, 200) : "";
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { ok: false, code: "INVALID", message: "Enter a valid contact email address." };
    }
    const existingSettings =
      project.settings && typeof project.settings === "object"
        ? (project.settings as Record<string, unknown>)
        : {};
    const existingContact =
      existingSettings.contact && typeof existingSettings.contact === "object"
        ? (existingSettings.contact as Record<string, unknown>)
        : {};

    const cleanLinks = Array.isArray(business.socialLinks)
      ? business.socialLinks
          .map((item) => ({
            network: String(item.network ?? "website").trim().slice(0, 32) || "website",
            url: String(item.url ?? "").trim().slice(0, 300),
          }))
          .filter((item) => /^https?:\/\//i.test(item.url))
          .slice(0, 8)
      : undefined;

    const nextSettings: Record<string, unknown> = {
      ...existingSettings,
      contact: {
        ...existingContact,
        phone: typeof business.phone === "string" ? business.phone.trim().slice(0, 40) : existingContact.phone,
        email: cleanEmail,
        address: typeof business.address === "string" ? business.address.trim().slice(0, 200) : existingContact.address,
      },
      hours: typeof business.hours === "string" ? business.hours.trim().slice(0, 120) : existingSettings.hours,
      ...(cleanLinks !== undefined ? { socialLinks: cleanLinks } : {}),
    };

    const { error: projectErr } = await supabase
      .from("projects")
      .update({
        ...(cleanName ? { name: cleanName } : {}),
        settings: nextSettings,
      })
      .eq("id", input.projectId)
      .eq("team_id", current.team.teamId);

    if (projectErr) {
      return { ok: false, code: "UNKNOWN", message: "Could not save header & footer details." };
    }

    if (typeof business.tagline === "string") {
      const { error: taglineErr } = await supabase
        .from("project_settings")
        .upsert(
          { project_id: input.projectId, tagline: business.tagline.trim().slice(0, 120) },
          { onConflict: "project_id" },
        );
      if (taglineErr) {
        return { ok: false, code: "UNKNOWN", message: "Could not save tagline." };
      }
    }
  }

  if (input.theme) {
    const { data: settingsRow } = await supabase
      .from("project_settings")
      .select("theme")
      .eq("project_id", input.projectId)
      .maybeSingle();
    const existingTheme =
      settingsRow?.theme && typeof settingsRow.theme === "object"
        ? (settingsRow.theme as Record<string, unknown>)
        : {};
    const resolvedBase = resolveThemeColors(existingTheme as Theme);
    const mergedRaw = {
      ...existingTheme,
      ...input.theme,
      version: 2,
      colors: {
        primary: resolvedBase.primary,
        accent: resolvedBase.accent,
        background: resolvedBase.background,
        text: resolvedBase.text,
        soft: resolvedBase.soft,
        ...(existingTheme.colors && typeof existingTheme.colors === "object"
          ? (existingTheme.colors as Record<string, unknown>)
          : {}),
        ...(input.theme.colors ?? {}),
      },
      fonts: {
        ...(existingTheme.fonts && typeof existingTheme.fonts === "object"
          ? (existingTheme.fonts as Record<string, unknown>)
          : {}),
        ...(input.theme.fonts ?? {}),
      },
      header: {
        ...(existingTheme.header && typeof existingTheme.header === "object"
          ? (existingTheme.header as Record<string, unknown>)
          : {}),
        ...(input.theme.header ?? {}),
      },
      design: {
        ...(existingTheme.design && typeof existingTheme.design === "object"
          ? (existingTheme.design as Record<string, unknown>)
          : {}),
        ...(input.theme.design ?? {}),
      },
    };
    const sanitizedTheme = parseTheme(mergedRaw);
    const { error: themeErr } = await supabase
      .from("project_settings")
      .upsert(
        { project_id: input.projectId, theme: sanitizedTheme },
        { onConflict: "project_id" },
      );
    if (themeErr) {
      return { ok: false, code: "UNKNOWN", message: "Could not save site style." };
    }
  }

  await touchProject(supabase, input.projectId);
  revalidatePath(`/dashboard/projects/${input.projectId}`);
  revalidatePath(`/dashboard/projects/${input.projectId}/pages`);
  revalidatePath(`/dashboard/projects/${input.projectId}/settings`, "layout");
  return { ok: true };
}

export type SavedPattern = {
  id: string;
  name: string;
  category: string;
  tags: string[];
  content: ContentNode;
  usageCount: number;
};

export type SavedPatternsResult =
  | { ok: true; patterns: SavedPattern[] }
  | { ok: false; message: string };

export async function listEditorPatterns(): Promise<SavedPatternsResult> {
  const current = await getCurrentTeam();
  if (!current) return { ok: false, message: "Please sign in again." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("editor_patterns")
    .select("id, name, category, tags, content, usage_count")
    .eq("team_id", current.team.teamId)
    .order("updated_at", { ascending: false })
    .limit(100);
  if (error) return { ok: false, message: "Saved patterns are not available yet." };
  return {
    ok: true,
    patterns: (data ?? []).map((row) => ({
      id: String(row.id),
      name: String(row.name),
      category: String(row.category),
      tags: Array.isArray(row.tags) ? row.tags.map(String) : [],
      content: row.content as ContentNode,
      usageCount: Number(row.usage_count ?? 0),
    })),
  };
}

export type SavePatternResult =
  | { ok: true; pattern: SavedPattern }
  | { ok: false; code: string; message: string };

export async function saveEditorPattern(input: {
  name: string;
  category: string;
  tags: string[];
  node: ContentNode;
}): Promise<SavePatternResult> {
  const current = await getCurrentTeam();
  if (!current) return { ok: false, code: "AUTH", message: "Please sign in again." };
  if (!["owner", "admin", "editor"].includes(current.team.role)) {
    return { ok: false, code: "FORBIDDEN", message: "Only editors, admins and the owner can save patterns." };
  }
  const name = input.name.trim().slice(0, 80);
  if (name.length === 0) {
    return { ok: false, code: "INVALID", message: "Give the pattern a name first." };
  }
  if (input.node.type === "page") {
    return { ok: false, code: "INVALID", message: "Choose one section or element to save." };
  }
  const wrapper: PageContentV5 = {
    schemaVersion: 5,
    root: { id: "page", type: "page", props: {}, children: [input.node] },
  };
  const validated = validateContentV5(wrapper);
  const node = validated.ok ? validated.content.root.children?.[0] : undefined;
  if (!validated.ok || !node) {
    return {
      ok: false,
      code: "INVALID",
      message: validated.ok ? "That element cannot be saved." : validated.errors[0]?.message ?? "That element cannot be saved.",
    };
  }
  if (countNodes(node) > 500) {
    return { ok: false, code: "TOO_LARGE", message: "That pattern is too big. Choose a smaller part." };
  }

  const supabase = await createClient();
  const { count } = await supabase
    .from("editor_patterns")
    .select("id", { count: "exact", head: true })
    .eq("team_id", current.team.teamId);
  const limit = customCodeLimits(current.team.planId).patterns;
  if ((count ?? 0) >= limit) {
    return {
      ok: false,
      code: "PLAN_LIMIT",
      message: `Your plan can keep ${limit} saved patterns. Delete one first, or upgrade.`,
    };
  }

  const tags = input.tags
    .map((tag) => tag.trim().slice(0, 24))
    .filter(Boolean)
    .slice(0, 8);
  const category = input.category.trim().slice(0, 40) || "My patterns";
  const { data, error } = await supabase
    .from("editor_patterns")
    .insert({
      team_id: current.team.teamId,
      created_by: current.user.id,
      name,
      category,
      tags,
      content: node,
      schema_version: 5,
    })
    .select("id, name, category, tags, content, usage_count")
    .single();
  if (error || !data) {
    return { ok: false, code: "UNKNOWN", message: "That pattern could not be saved. Try again." };
  }
  revalidatePath("/dashboard/projects");
  return {
    ok: true,
    pattern: {
      id: String(data.id),
      name: String(data.name),
      category: String(data.category),
      tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
      content: data.content as ContentNode,
      usageCount: Number(data.usage_count ?? 0),
    },
  };
}

export async function recordEditorPatternUse(id: string): Promise<void> {
  const current = await getCurrentTeam();
  if (!current) return;
  const supabase = await createClient();
  const { data } = await supabase
    .from("editor_patterns")
    .select("usage_count")
    .eq("id", id)
    .eq("team_id", current.team.teamId)
    .maybeSingle();
  if (!data) return;
  await supabase
    .from("editor_patterns")
    .update({ usage_count: Number(data.usage_count ?? 0) + 1, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("team_id", current.team.teamId);
}

export async function deleteEditorPattern(id: string): Promise<{ ok: boolean; message?: string }> {
  const current = await getCurrentTeam();
  if (!current) return { ok: false, message: "Please sign in again." };
  if (!["owner", "admin", "editor"].includes(current.team.role)) {
    return { ok: false, message: "Only editors, admins and the owner can delete patterns." };
  }
  const supabase = await createClient();
  const { error } = await supabase
    .from("editor_patterns")
    .delete()
    .eq("id", id)
    .eq("team_id", current.team.teamId);
  if (error) return { ok: false, message: "That pattern could not be deleted." };
  return { ok: true };
}

export type EditorTemplatePage = {
  id: string;
  key: string;
  title: string;
  path: string;
  position: number;
  isHome: boolean;
  showInMenu: boolean;
  menuLabel: string;
  seoTitle: string;
  seoDescription: string;
  nodes: ContentNode[];
};

export type EditorTemplateResult =
  | { ok: true; template: { slug: string; name: string; theme: unknown; pages: EditorTemplatePage[] } }
  | { ok: false; code: string; message: string };

export async function getEditorTemplate(input: { slug: string }): Promise<EditorTemplateResult> {
  const current = await getCurrentTeam();
  if (!current) return { ok: false, code: "AUTH", message: "Please sign in again." };
  if (!["owner", "admin", "editor"].includes(current.team.role)) {
    return { ok: false, code: "FORBIDDEN", message: "Only editors, admins and the owner can use templates." };
  }

  const item = templatesForPlan(current.team.planId).find((template) => template.slug === input.slug);
  if (!item) return { ok: false, code: "NOT_FOUND", message: "We could not find that template." };
  if (!item.available) {
    return { ok: false, code: "PLAN_LIMIT", message: `This template is available on ${item.requiredPlan ?? "Free"} and above.` };
  }

  const pkg = requireSystemTemplate(input.slug);
  const materialized = materializeTemplate(pkg, { profile: {}, maxPages: null });

  const pages: EditorTemplatePage[] = materialized.pages.map((page) => {
    const v5 = migrateV4ToV5(page.blocks);
    return {
      id: page.id,
      key: page.key,
      title: page.title,
      path: page.path,
      position: page.position,
      isHome: page.isHome,
      showInMenu: page.showInMenu,
      menuLabel: page.menuLabel,
      seoTitle: page.seoTitle,
      seoDescription: page.seoDescription,
      nodes: v5.root.children ?? [],
    };
  });

  return {
    ok: true,
    template: { slug: materialized.slug, name: materialized.name, theme: materialized.theme, pages },
  };
}
