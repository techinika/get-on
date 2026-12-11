import { NextResponse } from "next/server";
import { contentTypeFor } from "@get-on/site-server";
import { getR2Object, hasWorkerCredentials } from "@/lib/cloudflare/storage";

type Params = { params: Promise<{ path: string[] }> };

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

  if (!hasWorkerCredentials()) {
    return NextResponse.json({ error: "STORAGE_NOT_CONFIGURED" }, { status: 503 });
  }

  try {
    const object = await getR2Object(`media/${key}`);
    if (object) {
      const headers = {
        "Content-Type": object.contentType || contentTypeFor(key),
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox",
      };
      if (request.method === "HEAD") {
        return new NextResponse(null, { status: 200, headers });
      }
      const copy = new Uint8Array(object.bytes.byteLength);
      copy.set(object.bytes);
      return new NextResponse(copy.buffer, { status: 200, headers });
    }
  } catch {
    return NextResponse.json({ error: "STORAGE_UNAVAILABLE" }, { status: 502 });
  }

  return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
}

export async function GET(request: Request, context: Params) {
  return serveMedia(request, context);
}

export async function HEAD(request: Request, context: Params) {
  return serveMedia(request, context);
}
