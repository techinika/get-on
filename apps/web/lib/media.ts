export const MEDIA_BUCKET = "project-media";

function resolvePublicApiOrigin(): string {
  const explicitPublic = (process.env.NEXT_PUBLIC_API_ORIGIN ?? "").trim().replace(/\/+$/, "");
  if (explicitPublic) return explicitPublic;

  if (typeof process !== "undefined") {
    const serverExplicit = (process.env.AI_WORKER_URL || process.env.API_ORIGIN || "")
      .trim()
      .replace(/\/+$/, "");
    if (serverExplicit) return serverExplicit;
    const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || process.env.APP_ORIGIN || "").trim();
    if (/(?:^|\/\/)(?:www\.)?get-on\.tech(?:\/|$)/i.test(siteUrl)) {
      return "https://api.get-on.tech";
    }
  }

  if (typeof window !== "undefined") {
    if (/(?:^|\.)get-on\.tech$/i.test(window.location.hostname)) {
      return "https://api.get-on.tech";
    }
  }

  return "";
}

/** Public URL for a file stored in project media (Cloudflare R2 via api-worker, or app proxy). */
export function publicMediaUrl(path: string | null | undefined): string {
  if (!path) return "";
  if (path.startsWith("http://") || path.startsWith("https://") || path.startsWith("/")) {
    return path;
  }
  const clean = path.replace(/^\/+/, "");
  const apiOrigin = resolvePublicApiOrigin();
  if (apiOrigin) {
    return `${apiOrigin}/media/${clean}`;
  }
  return `/api/media/${clean}`;
}

/** Human readable file size, for example "1.4 MB". */
export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return "0 KB";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
