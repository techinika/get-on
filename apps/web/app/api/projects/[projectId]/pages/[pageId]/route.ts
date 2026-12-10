import { NextResponse } from "next/server";
import { isPageContentV5, preparePageContentForSave, validateContent } from "@get-on/blocks";
import { PAGE_COLUMNS, requireProject } from "../_lib";
import { invalidateQuickFind, touchProject } from "@/lib/project-activity";
import { can } from "@/lib/permissions";
import { logActivity } from "@/lib/activity";
import { nextDemotedHomePath } from "@/lib/pages/homepage";

type Params = { params: Promise<{ projectId: string; pageId: string }> };

function slugify(input: string): string {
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

export async function PATCH(request: Request, { params }: Params) {
  const { projectId, pageId } = await params;
  const guard = await requireProject(projectId);
  if (!guard.ok) return guard.response;
  const ctx = guard.ctx;

  if (!can(ctx.current.team.role, "page.edit")) {
    return NextResponse.json({ error: "UNKNOWN" }, { status: 403 });
  }

  const body = (await request.json().catch(() => null)) as {
    title?: string;
    path?: string;
    isHomepage?: boolean;
    showInMenu?: boolean;
    seoTitle?: string | null;
    seoDescription?: string | null;
    position?: number;
    blocks?: unknown;
    expectedRevision?: number;
  } | null;
  if (!body) {
    return NextResponse.json({ error: "UNKNOWN" }, { status: 400 });
  }

  const { data: page } = await ctx.supabase
    .from("pages")
    .select("id, path, is_homepage, position, revision")
    .eq("id", pageId)
    .eq("project_id", projectId)
    .maybeSingle();

  if (!page) {
    return NextResponse.json({ error: "PAGE_NOT_FOUND" }, { status: 404 });
  }

  const updates: Record<string, unknown> = {};
  let validatedBlocks: unknown | undefined;

  if (typeof body.title === "string" && body.title.trim()) {
    updates.title = body.title.trim();
  }
  if (typeof body.showInMenu === "boolean") {
    updates.show_in_menu = body.showInMenu;
  }
  if (body.seoTitle !== undefined) {
    const cleanSeoTitle = typeof body.seoTitle === "string" ? body.seoTitle.trim().slice(0, 60) : "";
    updates.seo_title = cleanSeoTitle || null;
  }
  if (body.seoDescription !== undefined) {
    const cleanSeoDesc =
      typeof body.seoDescription === "string" ? body.seoDescription.trim().slice(0, 160) : "";
    updates.seo_description = cleanSeoDesc || null;
  }
  if (typeof body.path === "string") {
    const path = slugify(body.path);
    if (path !== "/" && !/^\/[a-z0-9-]+$/.test(path)) {
      return NextResponse.json({ error: "UNKNOWN" }, { status: 400 });
    }
    const { data: clash } = await ctx.supabase
      .from("pages")
      .select("id")
      .eq("project_id", projectId)
      .eq("path", path)
      .neq("id", pageId)
      .maybeSingle();
    if (clash && path !== "/") {
      return NextResponse.json({ error: "PAGE_PATH_TAKEN" }, { status: 409 });
    }
    updates.path = path;
  }
  if (typeof body.position === "number" && Number.isFinite(body.position)) {
    updates.position = body.position;
  }
  if (body.blocks !== undefined) {
    if (isPageContentV5(body.blocks)) {
      const prepared = preparePageContentForSave(body.blocks);
      if (!prepared.ok) {
        return NextResponse.json(
          { error: "INVALID_CONTENT", message: prepared.errors[0]?.message ?? "Invalid page content." },
          { status: 400 },
        );
      }
      validatedBlocks = prepared.content;
    } else if (Array.isArray(body.blocks)) {
      const checked = validateContent(body.blocks);
      if (!checked.ok) {
        return NextResponse.json(
          { error: "INVALID_CONTENT", message: checked.errors[0] ?? "Invalid page blocks." },
          { status: 400 },
        );
      }
      validatedBlocks = body.blocks;
    } else {
      return NextResponse.json({ error: "INVALID_CONTENT" }, { status: 400 });
    }
  }

  const promotingHomepage =
    !page.is_homepage &&
    ((typeof body.isHomepage === "boolean" && body.isHomepage) || updates.path === "/");

  if (Object.keys(updates).length === 0 && validatedBlocks === undefined && !promotingHomepage) {
    return NextResponse.json({ error: "UNKNOWN" }, { status: 400 });
  }

  if (promotingHomepage) {
    const { data: projectPages, error: listError } = await ctx.supabase
      .from("pages")
      .select("id, path, is_homepage")
      .eq("project_id", projectId);
    if (listError || !projectPages) {
      return NextResponse.json({ error: "UNKNOWN" }, { status: 500 });
    }
    const taken = new Set(
      projectPages
        .filter((p) => p.id !== pageId && !p.is_homepage)
        .map((p) => String(p.path)),
    );
    for (const prevHome of projectPages.filter(
      (p) => (p.is_homepage || p.path === "/") && p.id !== pageId,
    )) {
      const nextPath = nextDemotedHomePath(taken);
      taken.add(nextPath);
      const { error: demoteError } = await ctx.supabase
        .from("pages")
        .update({ is_homepage: false, path: nextPath })
        .eq("id", prevHome.id)
        .eq("project_id", projectId);
      if (demoteError) {
        return NextResponse.json({ error: "UNKNOWN" }, { status: 500 });
      }
    }
    updates.is_homepage = true;
    updates.path = "/";
  }

  if (validatedBlocks !== undefined) {
    const expectedRevision =
      typeof body.expectedRevision === "number" && Number.isInteger(body.expectedRevision) && body.expectedRevision >= 0
        ? body.expectedRevision
        : Number(page.revision ?? 0);
    const { error: saveBlocksError } = await ctx.supabase.rpc("save_page_content", {
      p_page_id: pageId,
      p_content: validatedBlocks,
      p_expected_revision: expectedRevision,
    });
    if (saveBlocksError) {
      if (saveBlocksError.message?.includes("REVISION_CONFLICT")) {
        return NextResponse.json({ error: "REVISION_CONFLICT" }, { status: 409 });
      }
      return NextResponse.json({ error: "UNKNOWN" }, { status: 500 });
    }
  }

  updates.updated_at = new Date().toISOString();
  updates.updated_by = ctx.current.user.id;

  const { data: updated, error } = await ctx.supabase
    .from("pages")
    .update(updates)
    .eq("id", pageId)
    .select(PAGE_COLUMNS)
    .single();

  if (error || !updated) {
    return NextResponse.json({ error: "UNKNOWN" }, { status: 500 });
  }

  await touchProject(ctx.supabase, projectId);
  await ctx.supabase
    .from("projects")
    .update({ last_edited_by: ctx.current.user.id, last_edited_at: new Date().toISOString() })
    .eq("id", projectId);
  await logActivity({
    projectId,
    actorUserId: ctx.current.user.id,
    event: "page.edited",
    summary: `${ctx.current.user.email ?? "Someone"} edited the page ${updated.title}`,
    meta: { pageId },
  });
  invalidateQuickFind(ctx.current.team.teamId);

  return NextResponse.json({ page: updated });
}

export async function DELETE(_request: Request, { params }: Params) {
  const { projectId, pageId } = await params;
  const guard = await requireProject(projectId);
  if (!guard.ok) return guard.response;
  const ctx = guard.ctx;

  if (!can(ctx.current.team.role, "page.edit")) {
    return NextResponse.json({ error: "UNKNOWN" }, { status: 403 });
  }

  const { data: page } = await ctx.supabase
    .from("pages")
    .select("id, title, is_homepage")
    .eq("id", pageId)
    .eq("project_id", projectId)
    .maybeSingle();

  if (!page) {
    return NextResponse.json({ error: "PAGE_NOT_FOUND" }, { status: 404 });
  }
  if (page.is_homepage) {
    return NextResponse.json({ error: "PAGE_IS_HOMEPAGE" }, { status: 409 });
  }

  const { error } = await ctx.supabase.from("pages").delete().eq("id", pageId);
  if (error) {
    return NextResponse.json({ error: "UNKNOWN" }, { status: 500 });
  }

  await touchProject(ctx.supabase, projectId);
  await logActivity({
    projectId,
    actorUserId: ctx.current.user.id,
    event: "page_deleted",
    summary: `${ctx.current.user.email ?? "Someone"} deleted the page ${page.title}`,
    meta: { pageId },
  });
  invalidateQuickFind(ctx.current.team.teamId);

  return NextResponse.json({ ok: true });
}
