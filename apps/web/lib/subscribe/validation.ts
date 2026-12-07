import { sanitizeFromName } from "@get-on/email";
import { cleanText } from "@/lib/contact/validation";
import {
  SUBSCRIBE_SETTINGS_DEFAULTS,
  type CampaignBrandingMode,
  type SubscribeDesign,
  type SubscribeFieldConfig,
  type SubscribeLayout,
  type SubscribeSettings,
  type SubscriberRecord,
} from "./types";

const VALID_LAYOUTS = new Set<SubscribeLayout>([
  "stacked",
  "inline-bar",
  "split-card",
  "centered-banner",
  "minimal-strip",
]);

const VALID_DESIGNS = new Set<SubscribeDesign>([
  "surface",
  "soft",
  "accent",
  "outline",
  "dark",
]);

const VALID_BRANDING_MODES = new Set<CampaignBrandingMode>(["text", "logo", "none"]);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_DIGIT_RE = /\d/g;

export function normalizeSubscribeFieldConfig(
  input?: Partial<SubscribeFieldConfig> | null,
): SubscribeFieldConfig {
  const showName = Boolean(input?.showName);
  const showEmail = input?.showEmail !== false;
  const showPhone = Boolean(input?.showPhone);
  if (!showName && !showEmail && !showPhone) {
    return { showName: false, showEmail: true, showPhone: false };
  }
  return { showName, showEmail, showPhone };
}

export function hasAtLeastOneSubscribeField(config: Partial<SubscribeFieldConfig>): boolean {
  return Boolean(config.showName || config.showEmail || config.showPhone);
}

export function parseSubscribeLayout(
  value: unknown,
  fallback: SubscribeLayout = SUBSCRIBE_SETTINGS_DEFAULTS.defaultLayout,
): SubscribeLayout {
  return typeof value === "string" && VALID_LAYOUTS.has(value as SubscribeLayout)
    ? (value as SubscribeLayout)
    : fallback;
}

export function parseSubscribeDesign(
  value: unknown,
  fallback: SubscribeDesign = SUBSCRIBE_SETTINGS_DEFAULTS.defaultDesign,
): SubscribeDesign {
  return typeof value === "string" && VALID_DESIGNS.has(value as SubscribeDesign)
    ? (value as SubscribeDesign)
    : fallback;
}

export function parseCampaignBrandingMode(
  value: unknown,
  fallback: CampaignBrandingMode = SUBSCRIBE_SETTINGS_DEFAULTS.brandingMode,
): CampaignBrandingMode {
  return typeof value === "string" && VALID_BRANDING_MODES.has(value as CampaignBrandingMode)
    ? (value as CampaignBrandingMode)
    : fallback;
}

export function safeCampaignMediaUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed.slice(0, 1024);
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString().slice(0, 1024);
    }
  } catch {
    return null;
  }
  return null;
}

export function parseCampaignLogoUrl(value: unknown): string {
  if (typeof value !== "string") return "";
  return safeCampaignMediaUrl(value) ?? "";
}

export function parseSubscribeSettings(value: unknown): SubscribeSettings {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const fields = normalizeSubscribeFieldConfig({
    showName: typeof raw.showName === "boolean" ? raw.showName : SUBSCRIBE_SETTINGS_DEFAULTS.showName,
    showEmail: typeof raw.showEmail === "boolean" ? raw.showEmail : SUBSCRIBE_SETTINGS_DEFAULTS.showEmail,
    showPhone: typeof raw.showPhone === "boolean" ? raw.showPhone : SUBSCRIBE_SETTINGS_DEFAULTS.showPhone,
  });
  const submitLabel =
    typeof raw.submitLabel === "string" && raw.submitLabel.trim()
      ? cleanText(raw.submitLabel).slice(0, 40)
      : SUBSCRIBE_SETTINGS_DEFAULTS.submitLabel;
  const successMessage =
    typeof raw.successMessage === "string" && raw.successMessage.trim()
      ? cleanText(raw.successMessage).slice(0, 200)
      : SUBSCRIBE_SETTINGS_DEFAULTS.successMessage;

  const fromName =
    typeof raw.fromName === "string"
      ? sanitizeFromName(cleanText(raw.fromName), 80)
      : SUBSCRIBE_SETTINGS_DEFAULTS.fromName;

  const brandingMode = parseCampaignBrandingMode(raw.brandingMode);
  const brandLogoUrl = parseCampaignLogoUrl(raw.brandLogoUrl);

  return {
    ...fields,
    defaultLayout: parseSubscribeLayout(raw.defaultLayout),
    defaultDesign: parseSubscribeDesign(raw.defaultDesign),
    submitLabel,
    successMessage,
    fromName,
    brandingMode,
    brandLogoUrl,
  };
}

export type NormalizedSubscribeSubmission = {
  name: string | null;
  email: string | null;
  phone: string | null;
  pagePath: string;
};

export function normalizeEmailValue(raw: string): string | null {
  const cleaned = cleanText(raw).slice(0, 254).toLowerCase();
  if (!cleaned || !EMAIL_RE.test(cleaned)) return null;
  return cleaned;
}

export function normalizePhoneValue(raw: string): string | null {
  const cleaned = cleanText(raw).slice(0, 32);
  if (!cleaned) return null;
  const digits = cleaned.match(PHONE_DIGIT_RE) ?? [];
  if (digits.length < 6 || digits.length > 20) return null;
  return cleaned;
}

export function normalizeSubscribeSubmission(
  values: Record<string, string>,
  rawConfig: Partial<SubscribeFieldConfig>,
): { ok: true; value: NormalizedSubscribeSubmission } | { ok: false; reason: string } {
  const config = normalizeSubscribeFieldConfig(rawConfig);
  const rawName = cleanText(values.name ?? "").slice(0, 80);
  const rawEmail = cleanText(values.email ?? "").slice(0, 254);
  const rawPhone = cleanText(values.phone ?? "").slice(0, 32);

  let name: string | null = null;
  let email: string | null = null;
  let phone: string | null = null;

  if (config.showName) {
    if (!rawName) return { ok: false, reason: "name_required" };
    name = rawName;
  } else if (rawName) {
    name = rawName;
  }

  if (config.showEmail) {
    email = normalizeEmailValue(rawEmail);
    if (!email) return { ok: false, reason: "email_invalid" };
  } else if (rawEmail) {
    email = normalizeEmailValue(rawEmail);
    if (!email) return { ok: false, reason: "email_invalid" };
  }

  if (config.showPhone) {
    phone = normalizePhoneValue(rawPhone);
    if (!phone) return { ok: false, reason: "phone_invalid" };
  } else if (rawPhone) {
    phone = normalizePhoneValue(rawPhone);
    if (!phone) return { ok: false, reason: "phone_invalid" };
  }

  if (!name && !email && !phone) {
    return { ok: false, reason: "empty_submission" };
  }

  return {
    ok: true,
    value: {
      name,
      email,
      phone,
      pagePath: cleanText(values._b ?? "").slice(0, 200) || "/",
    },
  };
}

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) before CSV quoting.
 */
export function csvSafeCell(value: string | null | undefined): string {
  const str = String(value ?? "");
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(neutralized)) {
    return `"${neutralized.replaceAll('"', '""')}"`;
  }
  return neutralized;
}

export function serializeSubscribersCsv(subscribers: SubscriberRecord[]): string {
  const header = ["Name", "Email", "Phone", "Status", "Source Page", "Subscribed At"].join(",");
  const rows = subscribers.map((sub) =>
    [
      csvSafeCell(sub.name),
      csvSafeCell(sub.email),
      csvSafeCell(sub.phone),
      csvSafeCell(sub.status),
      csvSafeCell(sub.sourcePage),
      csvSafeCell(sub.createdAt),
    ].join(","),
  );
  return [header, ...rows].join("\r\n");
}

export function parseCsvTable(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  const normalized = csvText.replace(/^\uFEFF/, "");
  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (normalized[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r") {
      if (normalized[i + 1] === "\n") i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim().length > 0));
}

export type CsvImportMapping = {
  nameCol: number | null;
  emailCol: number | null;
  phoneCol: number | null;
};

export function inferCsvMapping(headers: string[]): CsvImportMapping {
  let nameCol: number | null = null;
  let emailCol: number | null = null;
  let phoneCol: number | null = null;
  headers.forEach((raw, idx) => {
    const h = raw.trim().toLowerCase();
    if (emailCol === null && (h.includes("email") || h.includes("e-mail") || h === "mail")) {
      emailCol = idx;
    } else if (phoneCol === null && (h.includes("phone") || h.includes("mobile") || h.includes("tel") || h.includes("sms"))) {
      phoneCol = idx;
    } else if (nameCol === null && (h.includes("name") || h === "subscriber" || h === "contact")) {
      nameCol = idx;
    }
  });
  return { nameCol, emailCol, phoneCol };
}

export type ParsedCsvSubscriberRow = {
  name: string | null;
  email: string | null;
  phone: string | null;
  valid: boolean;
};

export function parseMappedCsvSubscribers(
  dataRows: string[][],
  mapping: CsvImportMapping,
): ParsedCsvSubscriberRow[] {
  const results: ParsedCsvSubscriberRow[] = [];
  for (const row of dataRows.slice(0, 2000)) {
    const rawName = mapping.nameCol !== null ? cleanText(row[mapping.nameCol] ?? "").slice(0, 80) : "";
    const rawEmail = mapping.emailCol !== null ? cleanText(row[mapping.emailCol] ?? "").slice(0, 254) : "";
    const rawPhone = mapping.phoneCol !== null ? cleanText(row[mapping.phoneCol] ?? "").slice(0, 32) : "";

    const email = rawEmail ? normalizeEmailValue(rawEmail) : null;
    const phone = rawPhone ? normalizePhoneValue(rawPhone) : null;
    const name = rawName ? rawName : null;

    // A CSV row is valid if it provides at least one usable identifier (email, phone, or name)
    // without containing malformed email/phone when those columns were supplied.
    const emailBad = Boolean(rawEmail && !email);
    const phoneBad = Boolean(rawPhone && !phone);
    const valid = !emailBad && !phoneBad && Boolean(email || phone || name);

    results.push({ name, email, phone, valid });
  }
  return results;
}

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;

export function parseYouTubeVideoId(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (host === "youtu.be") {
      const id = parsed.pathname.split("/").filter(Boolean)[0] ?? "";
      return YOUTUBE_ID_RE.test(id) ? id : null;
    }
    if (host === "youtube.com" || host === "m.youtube.com" || host === "youtube-nocookie.com") {
      const v = parsed.searchParams.get("v");
      if (v && YOUTUBE_ID_RE.test(v)) return v;
      const parts = parsed.pathname.split("/").filter(Boolean);
      if ((parts[0] === "embed" || parts[0] === "shorts" || parts[0] === "live") && parts[1]) {
        return YOUTUBE_ID_RE.test(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function youtubeWatchUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
}

export function youtubeThumbnailUrl(videoId: string): string {
  return `https://img.youtube.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;
}

function escapeAttr(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function escapeHtmlText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function safeCampaignHttpUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:" || parsed.protocol === "mailto:") {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

export function resolveAbsoluteMediaUrl(rawUrl: string, appOrigin?: string): string | null {
  const safe = safeCampaignMediaUrl(rawUrl);
  if (!safe) return null;
  if (safe.startsWith("/")) {
    const base = (appOrigin || process.env.NEXT_PUBLIC_SITE_URL || "https://get-on.tech").replace(/\/+$/, "");
    return `${base}${safe}`;
  }
  return safe;
}

function resolveCampaignLinkUrl(rawUrl: string, appOrigin?: string): string | null {
  const safe = safeCampaignHttpUrl(rawUrl);
  if (!safe) return null;
  if (safe.startsWith("/")) {
    const base = (appOrigin || process.env.NEXT_PUBLIC_SITE_URL || "https://get-on.tech").replace(/\/+$/, "");
    return `${base}${safe}`;
  }
  return safe;
}

function readAttr(attrs: string, name: string): string {
  const re = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
  const match = re.exec(attrs);
  return (match?.[1] ?? match?.[2] ?? match?.[3] ?? "").trim();
}

const ALLOWED_INLINE_TAGS = new Set([
  "p",
  "br",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "s",
  "h2",
  "h3",
  "ul",
  "ol",
  "li",
  "blockquote",
  "hr",
]);

function sanitizeCampaignInlineFragment(
  fragment: string,
  options: { appOrigin?: string; forEmail: boolean },
): string {
  const forEmail = options.forEmail;
  return fragment.replace(/<\/?([a-zA-Z0-9-]+)([^>]*)>/g, (full, rawTag: string, attrs: string) => {
    const tag = rawTag.toLowerCase();
    const isClosing = full.startsWith("</");

    if (tag === "a") {
      if (isClosing) return "</a>";
      const href = resolveCampaignLinkUrl(readAttr(attrs, "href"), options.appOrigin);
      if (!href) return '<a href="#">';
      return `<a href="${escapeAttr(href)}" target="_blank" rel="noopener noreferrer" style="color:#0B6B4F;text-decoration:underline;">`;
    }
    if (tag === "img") {
      if (isClosing) return "";
      const src = resolveAbsoluteMediaUrl(readAttr(attrs, "src"), options.appOrigin);
      if (!src) return "";
      const alt = cleanText(readAttr(attrs, "alt")).slice(0, 200);
      return `<img src="${escapeAttr(src)}" alt="${escapeAttr(alt)}" style="display:block;max-width:100%;height:auto;border-radius:8px;margin:14px 0;border:0;" />`;
    }
    if (!forEmail && tag === "video") {
      if (isClosing) return "</video>";
      const src = resolveAbsoluteMediaUrl(readAttr(attrs, "src"), options.appOrigin);
      if (!src) return "";
      return `<video src="${escapeAttr(src)}" controls playsinline>`;
    }

    if (!ALLOWED_INLINE_TAGS.has(tag)) return "";
    if (isClosing) return `</${tag}>`;
    if (tag === "br") return "<br />";
    if (tag === "hr") {
      return forEmail
        ? '<hr style="border:0;border-top:1px solid #E8DFD0;margin:18px 0;" />'
        : "<hr />";
    }
    if (tag === "blockquote") {
      return '<blockquote style="margin:14px 0;padding:10px 16px;border-left:3px solid #0B6B4F;background:#F9F6F0;color:#473E36;">';
    }
    if (forEmail) {
      if (tag === "p") return '<p style="margin:0 0 12px;">';
      if (tag === "h2") {
        return '<h2 style="margin:20px 0 10px;font-size:18px;line-height:1.3;font-weight:700;color:#1F1A17;">';
      }
      if (tag === "h3") {
        return '<h3 style="margin:16px 0 8px;font-size:16px;line-height:1.35;font-weight:600;color:#1F1A17;">';
      }
      if (tag === "ul") return '<ul style="margin:0 0 14px;padding-left:20px;">';
      if (tag === "ol") return '<ol style="margin:0 0 14px;padding-left:20px;">';
      if (tag === "li") return '<li style="margin:4px 0;">';
    }
    return `<${tag}>`;
  });
}

function renderMediaEmbedCard(
  type: "youtube-embed" | "uploaded-video",
  attrs: string,
  options: { appOrigin?: string; forEmail: boolean },
): string {
  const forEmail = options.forEmail;
  if (type === "youtube-embed") {
    const videoId = readAttr(attrs, "data-video-id");
    if (!YOUTUBE_ID_RE.test(videoId)) return "";
    const title = cleanText(readAttr(attrs, "data-title")) || "Watch YouTube video";
    const watchUrl = youtubeWatchUrl(videoId);
    const thumbUrl = youtubeThumbnailUrl(videoId);
    if (forEmail) {
      return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:18px 0;border:1px solid #E8DFD0;border-radius:10px;overflow:hidden;background:#F9F6F0;"><tr><td><a href="${escapeAttr(watchUrl)}" target="_blank" rel="noopener noreferrer" style="display:block;text-decoration:none;"><img src="${escapeAttr(thumbUrl)}" alt="${escapeAttr(title)}" style="display:block;width:100%;max-height:320px;object-fit:cover;border:0;" /></a></td></tr><tr><td style="padding:12px 16px;"><p style="margin:0 0 6px;font-weight:600;color:#1F1A17;">${escapeHtmlText(title)}</p><p style="margin:0;"><a href="${escapeAttr(watchUrl)}" target="_blank" rel="noopener noreferrer" style="color:#0B6B4F;font-weight:600;text-decoration:none;">&#9654; Watch video on YouTube</a></p></td></tr></table>`;
    }
    return `<div data-type="youtube-embed" data-video-id="${escapeAttr(videoId)}" data-title="${escapeAttr(title)}"><a href="${escapeAttr(watchUrl)}" target="_blank" rel="noopener noreferrer"><img src="${escapeAttr(thumbUrl)}" alt="${escapeAttr(title)}" /><p>${escapeHtmlText(title)}</p></a></div>`;
  }

  const rawSrc = readAttr(attrs, "data-src");
  const src = resolveAbsoluteMediaUrl(rawSrc, options.appOrigin);
  if (!src) return "";
  const title = cleanText(readAttr(attrs, "data-title")) || "Watch uploaded video";
  if (forEmail) {
    return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:18px 0;border:1px solid #E8DFD0;border-radius:10px;background:#F9F6F0;"><tr><td style="padding:16px;"><p style="margin:0 0 6px;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:#0B6B4F;">Video message</p><p style="margin:0 0 12px;font-weight:600;color:#1F1A17;">${escapeHtmlText(title)}</p><a href="${escapeAttr(src)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background:#0B6B4F;color:#FFFFFF;text-decoration:none;font-weight:600;padding:10px 18px;border-radius:8px;">Watch video</a></td></tr></table>`;
  }
  return `<div data-type="uploaded-video" data-src="${escapeAttr(src)}" data-title="${escapeAttr(title)}"><video src="${escapeAttr(src)}" controls></video><p>${escapeHtmlText(title)}</p></div>`;
}

/**
 * Strict allowlist sanitizer & email-safe HTML compiler for rich campaign designer content.
 * Strips scripts, iframes, styles, and event handlers, and converts YouTube/video blocks
 * into clean email-client-compatible cards.
 */
export function compileCampaignHtml(
  rawHtml: string,
  options: { appOrigin?: string; forEmail?: boolean } = {},
): { html: string; text: string } {
  const forEmail = options.forEmail ?? true;
  const cleaned = rawHtml
    .replace(/<(script|style|iframe|object|embed|form|input|textarea|select|button)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<(script|style|iframe|object|embed|meta|link|base)[^>]*\/?>/gi, "");

  const mediaRe =
    /<div([^>]*data-type=["'](youtube-embed|uploaded-video)["'][^>]*)>(?:[\s\S]*?)<\/div>/gi;
  const parts: string[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = mediaRe.exec(cleaned)) !== null) {
    if (match.index > cursor) {
      parts.push(
        sanitizeCampaignInlineFragment(cleaned.slice(cursor, match.index), {
          appOrigin: options.appOrigin,
          forEmail,
        }),
      );
    }
    const cardType = match[2]!.toLowerCase() as "youtube-embed" | "uploaded-video";
    parts.push(
      renderMediaEmbedCard(cardType, match[1] ?? "", {
        appOrigin: options.appOrigin,
        forEmail,
      }),
    );
    cursor = match.index + match[0].length;
  }

  if (cursor < cleaned.length) {
    parts.push(
      sanitizeCampaignInlineFragment(cleaned.slice(cursor), {
        appOrigin: options.appOrigin,
        forEmail,
      }),
    );
  }

  const sanitized = parts.join("");

  const plainText = sanitized
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|h2|h3|li|blockquote|div|tr)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, "$2 ($1)")
    .replace(/<[^>]+>/g, "")
    .replaceAll("&nbsp;", " ")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return {
    html: sanitized.trim(),
    text: plainText,
  };
}
