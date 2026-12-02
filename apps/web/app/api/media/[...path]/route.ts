import { NextResponse } from "next/server";
import { contentTypeFor } from "@get-on/site-server";
import { getR2Object, hasWorkerCredentials } from "@/lib/cloudflare/storage";
import { createAdminClient } from "@/lib/supabase/admin";

type Params = { params: Promise<{ path: string[] }> };

const MEDIA_BUCKET = "project-media";

function cleanMediaPath(segments: string[]): string | null {
  const joined = segments
    .map((segment) => segment.trim())
    .filter(Boolean)
    .join("/");
  if (!joined || joined.length > 512) return null;
  if (joined.includes("..") || joined.includes("\\") || joined.includes("\0")) return null;
  if (!/^[a-zA-Z0-9._/-]+$/.test(joined)) return null;
  return joined;
}

async function serveMedia(request: Request, { params }: Params) {
  const { path } = await params;
  const key = cleanMediaPath(path);
  if (!key) {
    return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  }

  const url = new URL(request.url);
  const legacyOnly = url.searchParams.get("legacy") === "1";

  if (!legacyOnly && hasWorkerCredentials()) {
    try {
      const object = await getR2Object(`media/${key}`);
      if (object) {
        const headers = {
          "Content-Type": object.contentType || contentTypeFor(key),
          "Cache-Control": "public, max-age=31536000, immutable",
          "X-Content-Type-Options": "nosniff",
        };
        if (request.method === "HEAD") {
          return new NextResponse(null, { status: 200, headers });
        }
        const copy = new Uint8Array(object.bytes.byteLength);
        copy.set(object.bytes);
        return new NextResponse(copy.buffer, { status: 200, headers });
      }
    } catch {
      // Fall back to legacy Supabase Storage below
    }
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin.storage.from(MEDIA_BUCKET).download(key);
    if (!error && data) {
      const bytes = new Uint8Array(await data.arrayBuffer());
      const headers = {
        "Content-Type": data.type || contentTypeFor(key),
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      };
      if (request.method === "HEAD") {
        return new NextResponse(null, { status: 200, headers });
      }
      return new NextResponse(bytes.buffer as ArrayBuffer, { status: 200, headers });
    }
  } catch {
    // Missing or unavailable in Supabase
  }

  return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
}

export async function GET(request: Request, context: Params) {
  return serveMedia(request, context);
}

export async function HEAD(request: Request, context: Params) {
  return serveMedia(request, context);
}
