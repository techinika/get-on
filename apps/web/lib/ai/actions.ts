"use server";

import type { AiTaskId } from "@get-on/ai";
import { getR2Object, hasWorkerCredentials } from "@/lib/cloudflare/storage";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentTeam } from "@/lib/team";
import { runTask, type RunTextTaskResult } from "./pipeline";
import { runImageTask, type RunImageTaskResult } from "./image-pipeline";
import { parseSeoSuggestion, summarizePageTextForSeo } from "./seo";
import { parsePromptTuning, type PromptTuningConfig } from "./prompt-tuning";

export type AiTextActionResult =
  | RunTextTaskResult
  | { ok: false; code: "AUTH" | "FORBIDDEN"; message: string };

export type AiTextActionInput = {
  taskId: AiTaskId;
  projectId?: string | null;
  text: string;
  existingText?: string;
  tuningOverride?: Partial<PromptTuningConfig>;
};

export type AiSectionActionInput = {
  projectId?: string | null;
  brief: string;
  existingText?: string;
  tuningOverride?: Partial<PromptTuningConfig>;
};

export type AiSectionActionResult =
  | RunTextTaskResult
  | { ok: false; code: "AUTH" | "FORBIDDEN"; message: string };

export type AiPageActionInput = {
  projectId?: string | null;
  brief: string;
  existingText?: string;
  tuningOverride?: Partial<PromptTuningConfig>;
};

export type AiPageActionResult =
  | RunTextTaskResult
  | { ok: false; code: "AUTH" | "FORBIDDEN"; message: string };

export type AiImageActionInput = {
  projectId: string;
  prompt: string;
};

export type AiDescribeImageInput = {
  projectId: string;
  mediaId: string;
};

export type AiDescribeImageResult =
  | RunTextTaskResult
  | { ok: false; code: "AUTH" | "FORBIDDEN"; message: string };

export type AiImageActionResult =
  | RunImageTaskResult
  | { ok: false; code: "AUTH" | "FORBIDDEN"; message: string };

export async function writeWithAi(
  input: AiTextActionInput,
): Promise<AiTextActionResult> {
  const current = await getCurrentTeam();
  if (!current) {
    return { ok: false, code: "AUTH", message: "Please sign in again." };
  }
  if (!["owner", "admin", "editor"].includes(current.team.role)) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "Only editors, admins and the owner can use AI here.",
    };
  }
  if (input.text.trim().length === 0) {
    return {
      ok: false,
      code: "AI_TOO_LONG",
      message: "Please write a few words first.",
    };
  }
  if (input.text.length > 20000 || (input.existingText?.length ?? 0) > 20000) {
    return {
      ok: false,
      code: "AI_TOO_LONG",
      message: "That is too long for AI to work with. Try a shorter piece.",
    };
  }

  return runTask(input.taskId, {
    teamId: current.team.teamId,
    userId: current.user.id,
    projectId: input.projectId ?? null,
    userInput: input.text,
    existingText: input.existingText,
    ...(input.tuningOverride
      ? { tuningOverride: parsePromptTuning(input.tuningOverride) }
      : {}),
  });
}

export async function generateSectionsWithAi(
  input: AiSectionActionInput,
): Promise<AiSectionActionResult> {
  const current = await getCurrentTeam();
  if (!current) {
    return { ok: false, code: "AUTH", message: "Please sign in again." };
  }
  if (!["owner", "admin", "editor"].includes(current.team.role)) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "Only editors, admins and the owner can use AI here.",
    };
  }
  if (input.brief.trim().length === 0) {
    return {
      ok: false,
      code: "AI_TOO_LONG",
      message: "Please describe the section you want first.",
    };
  }
  if (input.brief.length > 20000 || (input.existingText?.length ?? 0) > 20000) {
    return {
      ok: false,
      code: "AI_TOO_LONG",
      message: "That is too long for AI to work with. Try a shorter description.",
    };
  }

  return runTask("section.generate", {
    teamId: current.team.teamId,
    userId: current.user.id,
    projectId: input.projectId ?? null,
    userInput: input.brief,
    existingText: input.existingText,
    ...(input.tuningOverride
      ? { tuningOverride: parsePromptTuning(input.tuningOverride) }
      : {}),
  });
}

export async function generateImageWithAi(
  input: AiImageActionInput,
): Promise<AiImageActionResult> {
  const current = await getCurrentTeam();
  if (!current) {
    return { ok: false, code: "AUTH", message: "Please sign in again." };
  }
  if (!["owner", "admin", "editor"].includes(current.team.role)) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "Only editors, admins and the owner can use AI here.",
    };
  }
  if (input.prompt.trim().length === 0) {
    return {
      ok: false,
      code: "AI_TOO_LONG",
      message: "Please describe the picture you want first.",
    };
  }
  if (input.prompt.length > 2000) {
    return {
      ok: false,
      code: "AI_TOO_LONG",
      message: "That is too long for AI to work with. Try a shorter description.",
    };
  }

  return runImageTask({
    teamId: current.team.teamId,
    userId: current.user.id,
    projectId: input.projectId,
    prompt: input.prompt,
  });
}

export async function generatePageWithAi(
  input: AiPageActionInput,
): Promise<AiPageActionResult> {
  const current = await getCurrentTeam();
  if (!current) {
    return { ok: false, code: "AUTH", message: "Please sign in again." };
  }
  if (!["owner", "admin", "editor"].includes(current.team.role)) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "Only editors, admins and the owner can use AI here.",
    };
  }
  if (input.brief.trim().length === 0) {
    return {
      ok: false,
      code: "AI_TOO_LONG",
      message: "Please describe the page you want first.",
    };
  }
  if (input.brief.length > 20000 || (input.existingText?.length ?? 0) > 20000) {
    return {
      ok: false,
      code: "AI_TOO_LONG",
      message: "That is too long for AI to work with. Try a shorter description.",
    };
  }

  return runTask("page.generate", {
    teamId: current.team.teamId,
    userId: current.user.id,
    projectId: input.projectId ?? null,
    userInput: input.brief,
    existingText: input.existingText,
    ...(input.tuningOverride
      ? { tuningOverride: parsePromptTuning(input.tuningOverride) }
      : {}),
  });
}

export async function describeImageWithAi(
  input: AiDescribeImageInput,
): Promise<AiDescribeImageResult> {
  const current = await getCurrentTeam();
  if (!current) {
    return { ok: false, code: "AUTH", message: "Please sign in again." };
  }
  if (!["owner", "admin", "editor"].includes(current.team.role)) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "Only editors, admins and the owner can use AI here.",
    };
  }

  const admin = createAdminClient();
  const { data: project } = await admin
    .from("projects")
    .select("team_id, deleted_at")
    .eq("id", input.projectId)
    .maybeSingle();
  if (
    !project ||
    project.team_id !== current.team.teamId ||
    project.deleted_at
  ) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "We could not find that website.",
    };
  }

  const { data: media } = await admin
    .from("media")
    .select("path, mime, size_bytes")
    .eq("id", input.mediaId)
    .eq("project_id", input.projectId)
    .is("deleted_at", null)
    .maybeSingle();
  if (!media?.path) {
    return {
      ok: false,
      code: "AI_PROVIDER_ERROR",
      message: "We could not find that picture.",
    };
  }
  if (typeof media.size_bytes === "number" && media.size_bytes > 10 * 1024 * 1024) {
    return {
      ok: false,
      code: "AI_TOO_LONG",
      message: "That picture is too large for AI to look at.",
    };
  }

  if (!hasWorkerCredentials()) {
    return {
      ok: false,
      code: "AI_PROVIDER_ERROR",
      message: "Media storage is not configured.",
    };
  }

  const object = await getR2Object(`media/${media.path}`).catch(() => null);
  if (!object || object.bytes.byteLength === 0) {
    return {
      ok: false,
      code: "AI_PROVIDER_ERROR",
      message: "We could not open that picture. Please try again.",
    };
  }
  const buffer = Buffer.from(object.bytes);
  if (buffer.length > 10 * 1024 * 1024) {
    return {
      ok: false,
      code: "AI_TOO_LONG",
      message: "That picture is too large for AI to look at.",
    };
  }

  return runTask("alt.describe", {
    teamId: current.team.teamId,
    userId: current.user.id,
    projectId: input.projectId,
    userInput: "Describe this picture for someone who cannot see it.",
    image: {
      base64: buffer.toString("base64"),
      mime: media.mime || object.contentType || "image/jpeg",
    },
  });
}

export type SuggestPageSeoResult =
  | { ok: true; seoTitle: string; seoDescription: string; credits: number }
  | { ok: false; code: string; message: string };

export async function suggestPageSeoWithAi(input: {
  projectId: string;
  pageId: string;
  pageTitle?: string;
  pagePath?: string;
}): Promise<SuggestPageSeoResult> {
  const current = await getCurrentTeam();
  if (!current) {
    return { ok: false, code: "AUTH", message: "Please sign in again." };
  }
  if (!["owner", "admin", "editor"].includes(current.team.role)) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "Only editors, admins and the owner can use AI here.",
    };
  }

  const admin = createAdminClient();
  const [{ data: project }, { data: page }, { data: settings }] = await Promise.all([
    admin
      .from("projects")
      .select("name, team_id, deleted_at, settings")
      .eq("id", input.projectId)
      .maybeSingle(),
    admin
      .from("pages")
      .select("id, title, path, blocks")
      .eq("id", input.pageId)
      .eq("project_id", input.projectId)
      .maybeSingle(),
    admin
      .from("project_settings")
      .select("tagline, seo_site_title, seo_description")
      .eq("project_id", input.projectId)
      .maybeSingle(),
  ]);

  if (!project || project.team_id !== current.team.teamId || project.deleted_at) {
    return { ok: false, code: "FORBIDDEN", message: "We could not find that website." };
  }
  if (!page) {
    return { ok: false, code: "AI_BAD_RESULT", message: "We could not find that page." };
  }

  const pageTitle = (input.pageTitle ?? page.title ?? "Home").trim();
  const pagePath = (input.pagePath ?? page.path ?? "/").trim();
  const summary = summarizePageTextForSeo(page.blocks, 1400);
  const projectJson =
    project.settings && typeof project.settings === "object"
      ? (project.settings as Record<string, unknown>)
      : {};
  const businessType =
    typeof projectJson.businessType === "string" ? projectJson.businessType : "";
  const tagline =
    (settings?.tagline ?? (typeof projectJson.tagline === "string" ? projectJson.tagline : "")) || "";

  const prompt = [
    `Business: ${project.name}`,
    businessType ? `Type: ${businessType}` : "",
    tagline ? `Tagline: ${tagline}` : "",
    `Page title: ${pageTitle}`,
    `Page path: ${pagePath}`,
    summary ? `Page content: ${summary}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const result = await runTask("seo.write", {
    teamId: current.team.teamId,
    userId: current.user.id,
    projectId: input.projectId,
    userInput: prompt,
  });

  if (!result.ok) return result;
  const parsed = parseSeoSuggestion(result.text);
  const seoTitle = parsed.title || pageTitle.slice(0, 60);
  const seoDescription =
    parsed.description || summary.slice(0, 155) || (settings?.seo_description ?? "").slice(0, 155);

  return {
    ok: true,
    seoTitle,
    seoDescription,
    credits: result.credits,
  };
}
