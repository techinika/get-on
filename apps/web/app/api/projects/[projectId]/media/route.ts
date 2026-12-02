import { NextResponse } from "next/server";
import { requireProject } from "../pages/_lib";
import { touchProject } from "@/lib/project-activity";
import { planLimits } from "@/lib/team";
import { deleteR2Objects, hasWorkerCredentials, putR2Object } from "@/lib/cloudflare/storage";
import { publicMediaUrl } from "@/lib/media";
import { createAdminClient } from "@/lib/supabase/admin";
import { ensureBucket } from "@/lib/supabase/storage";

type Params = { params: Promise<{ projectId: string }> };

const BUCKET = "project-media";
const IMAGE_TYPES: Record<string, string> = {
  "image/webp": "webp",
  "image/jpeg": "jpg",
  "image/png": "png",
};
const VIDEO_TYPES: Record<string, string> = {
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
};
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_VIDEO_BYTES = 25 * 1024 * 1024;

function slug(input: string): string {
  return (
    input
      .trim()
      .toLowerCase()
      .replace(/\.[a-z0-9]+$/, "")
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "") || "asset"
  );
}

/** Upload a picture or video asset to the project media bucket. */
export async function POST(request: Request, { params }: Params) {
  const { projectId } = await params;
  const guard = await requireProject(projectId);
  if (!guard.ok) return guard.response;
  const ctx = guard.ctx;

  if (ctx.current.team.role === "viewer") {
    return NextResponse.json({ error: "UNKNOWN" }, { status: 403 });
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "UNKNOWN" }, { status: 400 });
  }
  const imageExt = IMAGE_TYPES[file.type];
  const videoExt = VIDEO_TYPES[file.type];
  const ext = imageExt ?? videoExt;
  if (!ext) {
    return NextResponse.json({ error: "UNSUPPORTED_FILE" }, { status: 415 });
  }
  const maxBytes = videoExt ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
  if (file.size <= 0 || file.size > maxBytes) {
    return NextResponse.json({ error: "FILE_TOO_LARGE" }, { status: 413 });
  }

  // Enforce team storage quota against active media across the team's projects.
  const limitMb = planLimits(ctx.current.team.planId).storageMb;
  if (limitMb != null && Number.isFinite(limitMb) && limitMb > 0) {
    const { data: teamProjects } = await ctx.supabase
      .from("projects")
      .select("id")
      .eq("team_id", ctx.current.team.teamId);
    const teamProjectIds = (teamProjects ?? []).map((row) => row.id);
    if (teamProjectIds.length > 0) {
      const { data: mediaSizes } = await ctx.supabase
        .from("media")
        .select("size_bytes")
        .in("project_id", teamProjectIds)
        .is("deleted_at", null);
      const usedBytes = (mediaSizes ?? []).reduce(
        (sum, row) => sum + (typeof row.size_bytes === "number" ? row.size_bytes : 0),
        0,
      );
      if (usedBytes + file.size > limitMb * 1024 * 1024) {
        return NextResponse.json({ error: "STORAGE_LIMIT_REACHED" }, { status: 413 });
      }
    }
  }

  const rawWidth = Number(form?.get("width") ?? 0);
  const rawHeight = Number(form?.get("height") ?? 0);
  const width = Number.isFinite(rawWidth) && rawWidth > 0 ? Math.round(rawWidth) : null;
  const height = Number.isFinite(rawHeight) && rawHeight > 0 ? Math.round(rawHeight) : null;
  const name = `${projectId}/${crypto.randomUUID()}-${slug(file.name)}.${ext}`;

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const useCloudflareR2 = hasWorkerCredentials();

  if (useCloudflareR2) {
    try {
      await putR2Object(`media/${name}`, bytes, file.type);
    } catch (uploadError) {
      console.error(
        "[media] R2 upload failed:",
        uploadError instanceof Error ? uploadError.message : uploadError,
      );
      return NextResponse.json({ error: "UPLOAD_FAILED" }, { status: 500 });
    }
  } else {
    const storageAdmin = createAdminClient();
    await ensureBucket(storageAdmin, BUCKET, { public: false });

    const { error: uploadError } = await storageAdmin.storage
      .from(BUCKET)
      .upload(name, buffer, { contentType: file.type, upsert: false });
    if (uploadError) {
      console.error("[media] storage upload failed:", uploadError.message);
      return NextResponse.json({ error: "UPLOAD_FAILED" }, { status: 500 });
    }
  }

  const { data: media, error: insertError } = await ctx.supabase
    .from("media")
    .insert({
      project_id: projectId,
      path: name,
      filename: file.name,
      mime: file.type,
      size_bytes: file.size,
      width,
      height,
      created_by: ctx.current.user.id,
    })
    .select("id, path, filename, mime, size_bytes, width, height, alt, created_at")
    .single();

  if (insertError || !media) {
    console.error("[media] db insert failed:", insertError?.message);
    if (useCloudflareR2) {
      await deleteR2Objects([`media/${name}`]).catch(() => undefined);
    } else {
      const storageAdmin = createAdminClient();
      await storageAdmin.storage.from(BUCKET).remove([name]);
    }
    return NextResponse.json({ error: "UNKNOWN" }, { status: 500 });
  }

  await touchProject(ctx.supabase, projectId);

  let url = publicMediaUrl(name);
  if (!useCloudflareR2 && url.startsWith("/api/media/")) {
    const storageAdmin = createAdminClient();
    const { data: signed } = await storageAdmin.storage.from(BUCKET).createSignedUrl(name, 3600);
    if (signed?.signedUrl) url = signed.signedUrl;
  }
  return NextResponse.json({ media: { ...media, url } });
}


/** Save a picture description. */
export async function PATCH(request: Request, { params }: Params) {
  const { projectId } = await params;
  const guard = await requireProject(projectId);
  if (!guard.ok) return guard.response;
  const ctx = guard.ctx;

  if (ctx.current.team.role === "viewer") {
    return NextResponse.json({ error: "UNKNOWN" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const id = body && typeof body === "object" ? String((body as Record<string, unknown>).id ?? "") : "";
  const alt = body && typeof body === "object" ? String((body as Record<string, unknown>).alt ?? "") : "";
  if (!id) {
    return NextResponse.json({ error: "UNKNOWN" }, { status: 400 });
  }
  if (alt.length > 160) {
    return NextResponse.json({ error: "UNKNOWN" }, { status: 400 });
  }

  const { error } = await ctx.supabase
    .from("media")
    .update({ alt: alt.trim() })
    .eq("id", id)
    .eq("project_id", projectId)
    .is("deleted_at", null);
  if (error) {
    return NextResponse.json({ error: "UNKNOWN" }, { status: 500 });
  }

  await touchProject(ctx.supabase, projectId);
  return NextResponse.json({ ok: true });
}

/** Delete a picture. Editors archive it, owners and admins remove it for good. */
export async function DELETE(request: Request, { params }: Params) {
  const { projectId } = await params;
  const guard = await requireProject(projectId);
  if (!guard.ok) return guard.response;
  const ctx = guard.ctx;

  if (ctx.current.team.role === "viewer") {
    return NextResponse.json({ error: "UNKNOWN" }, { status: 403 });
  }

  const id = new URL(request.url).searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "UNKNOWN" }, { status: 400 });
  }

  const { data: media } = await ctx.supabase
    .from("media")
    .select("id, path")
    .eq("id", id)
    .eq("project_id", projectId)
    .is("deleted_at", null)
    .maybeSingle();

  if (!media) {
    return NextResponse.json({ error: "UNKNOWN" }, { status: 404 });
  }

  if (ctx.current.team.role === "owner" || ctx.current.team.role === "admin") {
    if (hasWorkerCredentials()) {
      await deleteR2Objects([`media/${media.path}`]).catch(() => undefined);
    }
    const storageAdmin = createAdminClient();
    await storageAdmin.storage.from(BUCKET).remove([media.path]).catch(() => undefined);
    const { error } = await ctx.supabase.from("media").delete().eq("id", media.id);
    if (error) {
      return NextResponse.json({ error: "UNKNOWN" }, { status: 500 });
    }
  } else {
    const { error } = await ctx.supabase
      .from("media")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", media.id);
    if (error) {
      return NextResponse.json({ error: "UNKNOWN" }, { status: 500 });
    }
  }

  await touchProject(ctx.supabase, projectId);

  return NextResponse.json({ ok: true });
}
