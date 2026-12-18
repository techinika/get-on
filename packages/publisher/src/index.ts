import {
  collectContentBlocks,
  compileStyles,
  isPageContentV5,
  normalizeShowcaseLayout,
  richTextToPlain,
  sanitizeHtml,
  showcaseInitials,
  themeGoogleFontsUrl,
  themeTokens,
  type Block,
  type ContentNode,
  type PageContentV5,
  type RichNode,
  type Theme,
} from "@get-on/blocks";
import { RENDERER_CSS, RENDERER_CSS_VERSION } from "@get-on/renderer";

export type BuiltFile = {
  body: Uint8Array;
  contentType: string;
  size: number;
};

export type PublishImage = {
  variants?: Array<{width:number;bytes:Uint8Array}>;
  id: string;
  filename?: string;
  path?: string;
  alt?: string | null;
  width?: number | null;
  height?: number | null;
  contentType?: string;
  mime?: string | null;
  bytes: Uint8Array;
};

type PublishedImage = {src:string;alt?:string;width?:number|null;height?:number|null;srcset?:string};
function imageHints(image:PublishedImage,hero=false){
  const dimensions=image.width && image.height && Number.isSafeInteger(image.width) && Number.isSafeInteger(image.height)?` width="${image.width}" height="${image.height}"`:"";
  const sources=image.srcset?` srcset="${escapeHtml(image.srcset)}" sizes="(min-width: 960px) ${hero?"55vw":"50vw"}, 100vw"`:"";
  return `${dimensions}${sources} decoding="async" ${hero?'loading="eager" fetchpriority="high"':'loading="lazy"'}`;
}

export type SocialLink = {
  network: string;
  url: string;
};

export type ContactFormConfig = {
  id: string;
  kind?: "contact" | "subscribe";
  pagePath: string;
  showName: boolean;
  showEmail?: boolean;
  showPhone: boolean;
  phoneRequired: boolean;
  successMessage?: string;
};

export type SiteSettings = {
  businessName: string;
  tagline?: string;
  locale?: string;
  theme: Theme;
  themeColor?: string | null;
  businessType?: string | null;
  phone?: string;
  email?: string;
  address?: string;
  addressParts?: {
    street?: string;
    city?: string;
    region?: string;
    postal?: string;
    country?: string;
  };
  hours?: string;
  socialLinks?: SocialLink[];
  logo?: { contentType: string; bytes: Uint8Array } | null;
  plan?: string;
  showWatermark?: boolean;
  verification?: {
    gscTag?: string;
    gscFile?: string;
    bing?: string;
    [key: string]: unknown;
  };
  seo?: {
    title?: string;
    description?: string;
    titleFormat?: string;
    twitterHandle?: string;
    allowIndexing?: boolean;
    socialImage?: string;
    sitemapIncludeImages?: boolean;
  };
  customNotFound?: {
    title?: string;
    text?: string;
    button?: string;
  } | null;
  ga?: {
    enabled: boolean;
    measurementId: string | null;
    consent?: "ask" | "all";
  } | null;
};

export type PublishPage = {
  id: string;
  slug: string;
  title: string;
  description?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  noindex?: boolean;
  hideFromSearch?: boolean;
  hidden?: boolean;
  showInMenu?: boolean;
  position?: number;
  blocks: Block[] | unknown[] | PageContentV5 | { blocks?: Block[] | unknown[] };
};

export type PluginSandboxPermissionsInput = {
  allowNetwork?: boolean;
  allowForms?: boolean;
  allowPopups?: boolean;
  allowNavigate?: boolean;
  allowResize?: boolean;
};

export type ThirdPartyPluginInput = {
  id: string;
  name?: string;
  script: string;
  html?: string;
  css?: string;
  config?: Record<string, unknown>;
  placement?: "inline" | "floating" | "headless";
  defaultHeight?: number;
  permissions?: PluginSandboxPermissionsInput;
  enabled?: boolean;
};

export type BuildSiteInput = {
  siteId: string;
  subdomain?: string;
  publishId: string;
  builtAt?: Date;
  rootDomain?: string;
  primaryHost?: string | null;
  activePlugins?: string[];
  thirdPartyPlugins?: ThirdPartyPluginInput[];
  forms?: { enabled: boolean };
  settings: SiteSettings;
  pages: PublishPage[];
  images?: PublishImage[];
};

export function readRendererCss(): string {
  return RENDERER_CSS;
}

export function assertStyledHtml(html: string): void {
  const required = ['data-gs="1"', ".gs-root", ".gs-header", ".gs-section", ".gs-btn"];
  for (const needle of required) {
    if (!html.includes(needle)) {
      throw new Error(`UPLOAD_VERIFY_FAILED: missing ${needle}`);
    }
  }
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function fnv1aHex(str: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

function cssVarsInline(theme: Theme): string {
  return Object.entries(themeTokens(theme))
    .map(([k, v]) => `${k}:${v}`)
    .join(";");
}

export function normalizeFormId(rawId: string, fallbackSeed = "form"): string {
  if (/^[A-Za-z0-9_-]{6,32}$/.test(rawId)) return rawId;
  const cleaned = rawId.replace(/[^A-Za-z0-9_-]/g, "");
  if (cleaned.length >= 6 && cleaned.length <= 32) return cleaned;
  const digest = fnv1aHex(rawId || fallbackSeed);
  if (cleaned.length > 32) {
    return `${cleaned.slice(0, 23)}_${digest}`;
  }
  const base = cleaned || "contact";
  return `${base}_${digest}`.slice(0, 32);
}

type NormalizedSandboxPlugin = {
  id: string;
  name: string;
  script: string;
  html: string;
  css: string;
  config: Record<string, unknown>;
  placement: "inline" | "floating" | "headless";
  defaultHeight: number;
  permissions: {
    allowNetwork: boolean;
    allowForms: boolean;
    allowPopups: boolean;
    allowNavigate: boolean;
    allowResize: boolean;
  };
  docPath: string;
  scriptPath: string;
  sandboxAttr: string;
};

const FORBIDDEN_CONFIG_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function normalizePluginId(rawId: string, fallbackSeed = "plugin"): string {
  const lowered = rawId.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
  if (lowered.length >= 2 && lowered.length <= 40) return lowered;
  const digest = fnv1aHex(rawId || fallbackSeed);
  const base = lowered || "plugin";
  return `${base}_${digest}`.slice(0, 40);
}

function sanitizeJsonValue(value: unknown, depth: number): unknown {
  if (depth > 4) return null;
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "string") return value.slice(0, 8192);
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => sanitizeJsonValue(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    let count = 0;
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (count >= 50) break;
      if (FORBIDDEN_CONFIG_KEYS.has(k) || typeof v === "undefined" || typeof v === "function") {
        continue;
      }
      out[k.slice(0, 80)] = sanitizeJsonValue(v, depth + 1);
      count += 1;
    }
    return out;
  }
  return null;
}

function sanitizePluginConfig(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return sanitizeJsonValue(raw, 0) as Record<string, unknown>;
}

function sanitizePluginCss(rawCss: string): string {
  if (!rawCss) return "";
  return rawCss
    .replace(/[<>]/g, "")
    .replace(/@import\b[^;]*(;|$)/gi, "")
    .replace(/expression\s*\(/gi, "")
    .replace(/javascript\s*:/gi, "")
    .replace(/vbscript\s*:/gi, "")
    .slice(0, 128 * 1024);
}

function sandboxAttributesForPlugin(perms: NormalizedSandboxPlugin["permissions"]): string {
  const tokens = ["allow-scripts"];
  if (perms.allowForms) tokens.push("allow-forms");
  if (perms.allowPopups) tokens.push("allow-popups", "allow-popups-to-escape-sandbox");
  return tokens.join(" ");
}

function buildPluginSandboxRuntimeJs(plugin: { id: string; script: string }): string {
  return `(function(){
"use strict";
var PLUGIN_ID=${JSON.stringify(plugin.id)};
var rootEl=document.getElementById("gs-plugin-root");
var instanceId=(window.location.hash||"").replace(/^#/,"").slice(0,80);
var channelToken="";
var readyFired=false;
var currentCtx=null;
var callbacks=[];
function deliver(ctx){
for(var i=0;i<callbacks.length;i+=1){
try{callbacks[i](ctx);}catch(_err){}
}
}
function postToHost(payload){
try{
if(window.parent&&window.parent!==window){
window.parent.postMessage(payload,"*");
}
}catch(_err){}
}
var sdk={
version:1,
pluginId:PLUGIN_ID,
instanceId:instanceId,
mount:rootEl,
config:Object.create(null),
onReady:function(fn){
if(typeof fn!=="function")return;
callbacks.push(fn);
if(currentCtx){try{fn(currentCtx);}catch(_err){}}
},
init:function(fn){sdk.onReady(fn);},
resize:function(height){
if(!channelToken||typeof height!=="number"||!isFinite(height))return;
postToHost({type:"gs:plugin:resize",token:channelToken,pluginId:PLUGIN_ID,instanceId:instanceId,height:height});
},
navigate:function(url){
if(!channelToken||typeof url!=="string")return;
postToHost({type:"gs:plugin:navigate",token:channelToken,pluginId:PLUGIN_ID,instanceId:instanceId,url:url});
},
emit:function(name,detail){
if(!channelToken||typeof name!=="string")return;
postToHost({type:"gs:plugin:event",token:channelToken,pluginId:PLUGIN_ID,instanceId:instanceId,name:name,detail:detail===undefined?null:detail});
}
};
window.GetOnPlugin=sdk;
window.addEventListener("message",function(ev){
if(ev.source!==window.parent)return;
var d=ev.data;
if(!d||typeof d!=="object"||d.type!=="gs:plugin:init")return;
if(d.pluginId!==PLUGIN_ID)return;
if(instanceId&&d.instanceId&&d.instanceId!==instanceId)return;
if(typeof d.instanceId==="string"&&d.instanceId&&!instanceId){
instanceId=d.instanceId;
sdk.instanceId=instanceId;
}
if(typeof d.token!=="string"||!d.token)return;
var first=!channelToken;
channelToken=d.token;
sdk.config=d.config&&typeof d.config==="object"?d.config:Object.create(null);
currentCtx={pluginId:PLUGIN_ID,instanceId:instanceId,pagePath:typeof d.pagePath==="string"?d.pagePath:"/",config:sdk.config,mount:rootEl,resize:sdk.resize,navigate:sdk.navigate,emit:sdk.emit};
if(first&&!readyFired){
readyFired=true;
deliver(currentCtx);
}
});
function announce(){
postToHost({type:"gs:plugin:ready",pluginId:PLUGIN_ID,instanceId:instanceId});
}
if(document.readyState==="loading"){
document.addEventListener("DOMContentLoaded",announce,{once:true});
}else{
announce();
}
try{
(function(GetOnPlugin,root){
"use strict";
${plugin.script}
})(sdk,rootEl);
}catch(_pluginErr){}
})();`;
}

function buildPluginSandboxHtml(
  plugin: NormalizedSandboxPlugin,
  scriptPath: string,
): string {
  const safeCss = sanitizePluginCss(plugin.css);
  const safeMarkup = plugin.html ? sanitizeHtml(plugin.html).html : "";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(plugin.name)}</title>
<style>*,*::before,*::after{box-sizing:border-box}html,body{margin:0;padding:0;background:transparent;font-family:system-ui,-apple-system,sans-serif}#gs-plugin-root{width:100%}${safeCss}</style>
<script src="/${escapeHtml(scriptPath)}" defer></script>
</head>
<body>
<div id="gs-plugin-root" data-gs-plugin="${escapeHtml(plugin.id)}">${safeMarkup}</div>
</body>
</html>`;
}

function normalizeThirdPartyPlugins(
  raw: ThirdPartyPluginInput[] | undefined,
  encoder: TextEncoder,
): {
  plugins: NormalizedSandboxPlugin[];
  pluginById: Map<string, NormalizedSandboxPlugin>;
  files: Record<string, BuiltFile>;
} {
  const plugins: NormalizedSandboxPlugin[] = [];
  const pluginById = new Map<string, NormalizedSandboxPlugin>();
  const files: Record<string, BuiltFile> = {};
  if (!Array.isArray(raw)) return { plugins, pluginById, files };

  for (let i = 0; i < raw.length && plugins.length < 20; i += 1) {
    const item = raw[i];
    if (!item || typeof item !== "object" || item.enabled === false) continue;
    const id = normalizePluginId(typeof item.id === "string" ? item.id : `plugin_${i + 1}`, `plugin_${i + 1}`);
    if (pluginById.has(id)) continue;

    const script = typeof item.script === "string" ? item.script.trim() : "";
    const html = typeof item.html === "string" ? item.html : "";
    const css = typeof item.css === "string" ? item.css : "";
    if (!script && !html.trim()) continue;
    if (script.length > 256 * 1024 || html.length > 128 * 1024 || css.length > 128 * 1024) {
      continue;
    }

    const placement =
      item.placement === "floating" || item.placement === "headless" ? item.placement : "inline";
    const heightNum = Number(item.defaultHeight);
    const defaultHeight =
      placement === "headless"
        ? 0
        : Number.isFinite(heightNum)
          ? Math.max(48, Math.min(2400, Math.round(heightNum)))
          : 220;

    const permissions = {
      allowNetwork: item.permissions?.allowNetwork === true,
      allowForms: item.permissions?.allowForms === true,
      allowPopups: item.permissions?.allowPopups === true,
      allowNavigate: item.permissions?.allowNavigate === true,
      allowResize: item.permissions?.allowResize !== false,
    };

    const jsText = buildPluginSandboxRuntimeJs({ id, script });
    const jsHash = fnv1aHex(jsText);
    const scriptPath = `_plugins/${id}/plugin-${jsHash}.js`;
    const docPath = `_plugins/${id}/${permissions.allowNetwork ? "net.html" : "index.html"}`;

    const normalized: NormalizedSandboxPlugin = {
      id,
      name:
        typeof item.name === "string" && item.name.trim()
          ? item.name.trim().slice(0, 80)
          : id,
      script,
      html,
      css,
      config: sanitizePluginConfig(item.config),
      placement,
      defaultHeight,
      permissions,
      docPath,
      scriptPath,
      sandboxAttr: sandboxAttributesForPlugin(permissions),
    };

    const jsBytes = encoder.encode(jsText);
    files[scriptPath] = {
      body: jsBytes,
      contentType: "text/javascript; charset=utf-8",
      size: jsBytes.byteLength,
    };

    const htmlText = buildPluginSandboxHtml(normalized, scriptPath);
    const htmlBytes = encoder.encode(htmlText);
    files[docPath] = {
      body: htmlBytes,
      contentType: "text/html; charset=utf-8",
      size: htmlBytes.byteLength,
    };

    plugins.push(normalized);
    pluginById.set(id, normalized);
  }

  return { plugins, pluginById, files };
}

function sanitizeSafeHrefValue(raw: string, fallback: "#" | ""): string {
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]+/g, "").trim();
  if (!cleaned) return fallback;
  if (cleaned.startsWith("//") || cleaned.startsWith("\\\\")) return fallback;
  if (cleaned.startsWith("/") || cleaned.startsWith("#")) return cleaned;
  if (/^https?:/i.test(cleaned)) {
    try {
      const parsed = new URL(cleaned);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return cleaned;
      }
    } catch {
      return fallback;
    }
    return fallback;
  }
  if (/^(mailto:|tel:)/i.test(cleaned)) {
    return cleaned;
  }
  return fallback;
}

function resolveLinkHref(
  link: unknown,
  pageHrefById?: Map<string, string>,
): string {
  if (typeof link === "string" && link.trim()) {
    return sanitizeSafeHrefValue(link, "#");
  }
  if (!link || typeof link !== "object") return "#";
  const rec = link as Record<string, unknown>;
  if (rec.type === "url" && typeof rec.url === "string") {
    return sanitizeSafeHrefValue(rec.url, "#");
  }
  if (rec.type === "email" && typeof rec.email === "string") {
    return sanitizeSafeHrefValue(`mailto:${rec.email.trim()}`, "#");
  }
  if (rec.type === "phone" && typeof rec.phone === "string") {
    return sanitizeSafeHrefValue(`tel:${rec.phone.trim()}`, "#");
  }
  if (rec.type === "anchor" && typeof rec.anchor === "string") {
    const cleanAnchor = rec.anchor.replace(/[\u0000-\u001f\u007f]+/g, "").trim().replace(/^#+/, "");
    return cleanAnchor ? `#${cleanAnchor}` : "#";
  }
  if (rec.type === "page" && typeof rec.pageId === "string" && pageHrefById) {
    return sanitizeSafeHrefValue(pageHrefById.get(rec.pageId) ?? "#", "#");
  }
  return "#";
}

function renderVideoEmbedHtml(rawUrl: string, title = "Embedded video"): string {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
    if (parsed.hostname.includes("youtube.com")) {
      const id = parsed.searchParams.get("v");
      if (id && /^[A-Za-z0-9_-]{6,20}$/.test(id)) {
        return `<iframe src="https://www.youtube-nocookie.com/embed/${id}" title="${escapeHtml(title)}" allowfullscreen style="width:100%;aspect-ratio:16/9;border:0;border-radius:var(--s-radius)"></iframe>`;
      }
    }
    if (parsed.hostname === "youtu.be") {
      const id = parsed.pathname.slice(1);
      if (id && /^[A-Za-z0-9_-]{6,20}$/.test(id)) {
        return `<iframe src="https://www.youtube-nocookie.com/embed/${id}" title="${escapeHtml(title)}" allowfullscreen style="width:100%;aspect-ratio:16/9;border:0;border-radius:var(--s-radius)"></iframe>`;
      }
    }
    if (parsed.hostname.includes("vimeo.com")) {
      const id = parsed.pathname.split("/").filter(Boolean).pop() ?? "";
      if (/^\d{4,16}$/.test(id)) {
        return `<iframe src="https://player.vimeo.com/video/${id}" title="${escapeHtml(title)}" allowfullscreen style="width:100%;aspect-ratio:16/9;border:0;border-radius:var(--s-radius)"></iframe>`;
      }
    }
    if (/\.(mp4|m4v|webm|mov|ogg)(\?.*)?$/i.test(parsed.pathname)) {
      return `<video src="${escapeHtml(parsed.toString())}" controls playsinline style="width:100%;border-radius:var(--s-radius)"></video>`;
    }
  } catch {
    return "";
  }
  return "";
}

type RenderHtmlContext = {
  settings: SiteSettings;
  images: Map<string, PublishedImage>;
  pageHrefById: Map<string, string>;
  contactEnabled: boolean;
  subscribeEnabled: boolean;
  showcaseEnabled: boolean;
  pagePath: string;
  collectedForms: ContactFormConfig[];
  thirdPartyPluginById: Map<string, NormalizedSandboxPlugin>;
  mountedThirdPartyPlugins: Set<string>;
  pluginInstanceSeq: number;
  contactAnchorAdded: boolean;
};

function sanitizeHref(rawHref: unknown, pageHrefById?: Map<string, string>): string {
  if (typeof rawHref === "string") {
    return sanitizeSafeHrefValue(rawHref, "");
  }
  if (rawHref && typeof rawHref === "object") {
    const resolved = resolveLinkHref(rawHref, pageHrefById);
    return resolved === "#" ? "" : resolved;
  }
  return "";
}

function renderRichInlineNodesHtml(
  nodes: Array<RichNode> | undefined,
  pageHrefById?: Map<string, string>,
): string {
  if (!Array.isArray(nodes) || nodes.length === 0) return "";
  return nodes
    .map((child) => {
      if (!child || typeof child !== "object") return "";
      if (child.type === "hardBreak") return "<br>";
      if (child.type === "text") {
        let html = escapeHtml(typeof child.text === "string" ? child.text : "");
        const marks = Array.isArray(child.marks) ? child.marks : [];
        for (const mark of marks) {
          if (!mark || typeof mark !== "object") continue;
          switch (mark.type) {
            case "bold":
              html = `<strong>${html}</strong>`;
              break;
            case "italic":
              html = `<em>${html}</em>`;
              break;
            case "underline":
              html = `<u>${html}</u>`;
              break;
            case "strike":
              html = `<s>${html}</s>`;
              break;
            case "code":
              html = `<code>${html}</code>`;
              break;
            case "link": {
              const href = sanitizeHref(mark.attrs?.href, pageHrefById);
              if (href) {
                const isExternal = /^https?:/i.test(href);
                html = `<a href="${escapeHtml(href)}"${isExternal ? ' rel="noopener noreferrer"' : ""}>${html}</a>`;
              }
              break;
            }
            default:
              break;
          }
        }
        return html;
      }
      if (Array.isArray(child.content)) {
        return renderRichInlineNodesHtml(child.content, pageHrefById);
      }
      return typeof child.text === "string" ? escapeHtml(child.text) : "";
    })
    .join("");
}

function renderRichInlineHtml(
  doc: RichNode | undefined,
  pageHrefById?: Map<string, string>,
): string {
  if (!doc || typeof doc !== "object") return "";
  if (doc.type === "text") return renderRichInlineNodesHtml([doc], pageHrefById);
  if (doc.type === "paragraph" || doc.type === "heading") {
    return renderRichInlineNodesHtml(doc.content, pageHrefById);
  }
  if (doc.type === "doc" && Array.isArray(doc.content)) {
    const parts = doc.content
      .map((block) => renderRichInlineHtml(block, pageHrefById))
      .filter(Boolean);
    return parts.join("<br>");
  }
  return Array.isArray(doc.content)
    ? renderRichInlineNodesHtml(doc.content, pageHrefById)
    : "";
}

function renderRichNodeHtml(
  doc: RichNode | undefined,
  pageHrefById?: Map<string, string>,
): string {
  if (!doc || typeof doc !== "object") return "";
  switch (doc.type) {
    case "doc": {
      const inner = Array.isArray(doc.content)
        ? doc.content.map((child) => renderRichNodeHtml(child, pageHrefById)).join("")
        : "";
      return inner;
    }
    case "paragraph":
      return `<p>${renderRichInlineNodesHtml(doc.content, pageHrefById)}</p>`;
    case "heading": {
      const rawLevel = Number(doc.attrs?.level ?? 2);
      const level = Number.isFinite(rawLevel) ? Math.max(1, Math.min(6, Math.round(rawLevel))) : 2;
      return `<h${level}>${renderRichInlineNodesHtml(doc.content, pageHrefById)}</h${level}>`;
    }
    case "bulletList": {
      const inner = Array.isArray(doc.content)
        ? doc.content.map((child) => renderRichNodeHtml(child, pageHrefById)).join("")
        : "";
      return `<ul>${inner}</ul>`;
    }
    case "orderedList": {
      const inner = Array.isArray(doc.content)
        ? doc.content.map((child) => renderRichNodeHtml(child, pageHrefById)).join("")
        : "";
      return `<ol>${inner}</ol>`;
    }
    case "listItem": {
      const inner = Array.isArray(doc.content)
        ? doc.content.map((child) => renderRichNodeHtml(child, pageHrefById)).join("")
        : "";
      return `<li>${inner}</li>`;
    }
    case "blockquote": {
      const inner = Array.isArray(doc.content)
        ? doc.content.map((child) => renderRichNodeHtml(child, pageHrefById)).join("")
        : "";
      return `<blockquote>${inner}</blockquote>`;
    }
    case "codeBlock":
      return `<pre><code>${renderRichInlineNodesHtml(doc.content, pageHrefById)}</code></pre>`;
    case "text":
    case "hardBreak":
      return renderRichInlineNodesHtml([doc], pageHrefById);
    default: {
      if (Array.isArray(doc.content)) {
        return doc.content.map((child) => renderRichNodeHtml(child, pageHrefById)).join("");
      }
      return typeof doc.text === "string" ? `<p>${escapeHtml(doc.text)}</p>` : "";
    }
  }
}

function renderPluginIframeHtml(
  plugin: NormalizedSandboxPlugin,
  ctx: RenderHtmlContext,
  overrideProps?: Record<string, unknown>,
): string {
  ctx.pluginInstanceSeq += 1;
  ctx.mountedThirdPartyPlugins.add(plugin.id);

  const instanceId = `plg_${plugin.id}_${fnv1aHex(`${ctx.pagePath}:${plugin.id}:${ctx.pluginInstanceSeq}`)}`;
  const blockConfig = overrideProps?.config
    ? sanitizePluginConfig(overrideProps.config)
    : {};
  const mergedConfig = { ...plugin.config, ...blockConfig };
  const placement =
    overrideProps?.placement === "floating" ||
    overrideProps?.placement === "headless" ||
    overrideProps?.placement === "inline"
      ? overrideProps.placement
      : plugin.placement;
  const rawHeight = Number(overrideProps?.height ?? plugin.defaultHeight);
  const height =
    placement === "headless"
      ? 0
      : Number.isFinite(rawHeight)
        ? Math.max(48, Math.min(2400, Math.round(rawHeight)))
        : plugin.defaultHeight;
  const title =
    typeof overrideProps?.title === "string" && overrideProps.title.trim()
      ? overrideProps.title.trim().slice(0, 80)
      : plugin.name;

  const style =
    placement === "headless"
      ? "width:0;height:0;border:0;visibility:hidden;position:absolute"
      : placement === "floating"
        ? `width:360px;max-width:100%;height:${height}px;border:0;display:block;background:transparent`
        : `width:100%;height:${height}px;border:0;display:block;background:transparent`;

  const tabindexAttr = placement === "headless" ? ' tabindex="-1" aria-hidden="true"' : "";
  const loadingAttr = placement === "headless" ? "eager" : "lazy";

  return `<iframe src="/${escapeHtml(plugin.docPath)}#${escapeHtml(instanceId)}" title="${escapeHtml(
    title,
  )}" sandbox="${escapeHtml(
    plugin.sandboxAttr,
  )}" referrerpolicy="no-referrer" loading="${loadingAttr}"${tabindexAttr} data-gs-plugin-frame="1" data-gs-plugin-id="${escapeHtml(
    plugin.id,
  )}" data-gs-plugin-instance="${escapeHtml(instanceId)}" data-gs-plugin-config="${escapeHtml(
    JSON.stringify(mergedConfig),
  )}" data-gs-plugin-resize="${plugin.permissions.allowResize ? "1" : "0"}" data-gs-plugin-navigate="${
    plugin.permissions.allowNavigate ? "1" : "0"
  }" style="${style}"></iframe>`;
}

function renderPluginBlockHtml(
  rawId: string,
  props: Record<string, unknown>,
  ctx: RenderHtmlContext,
  extraClasses = "",
  anchorId?: string,
): string {
  const rawPluginId = typeof props.pluginId === "string" ? props.pluginId : "";
  if (!rawPluginId) return "";
  const plugin = ctx.thirdPartyPluginById.get(normalizePluginId(rawPluginId));
  if (!plugin) return "";

  const attrs = [
    anchorId ? `id="${escapeHtml(anchorId)}"` : "",
    rawId ? `data-gs-node="${escapeHtml(rawId)}"` : "",
    `data-gs-block="plugin"`,
    `data-gs-plugin-section="1"`,
    `data-gs-plugin-id="${escapeHtml(plugin.id)}"`,
  ]
    .filter(Boolean)
    .join(" ");

  const iframeHtml = renderPluginIframeHtml(plugin, ctx, props);
  const placement =
    props.placement === "floating" || props.placement === "headless" ? props.placement : "inline";
  if (placement === "headless") {
    return `<div class="gs-plugin-headless" ${attrs} style="position:absolute;width:0;height:0;overflow:hidden;border:0;pointer-events:none" aria-hidden="true">${iframeHtml}</div>`;
  }
  if (placement === "floating") {
    return `<div class="gs-plugin-floating" ${attrs} style="position:fixed;right:16px;bottom:16px;z-index:50;max-width:calc(100vw - 32px)">${iframeHtml}</div>`;
  }
  const sectionClass = ["gs-section gs-plugin-section", extraClasses].filter(Boolean).join(" ");
  return `<section class="${escapeHtml(sectionClass)}" ${attrs}><div class="gs-container">${iframeHtml}</div></section>`;
}

function renderContactFormHtml(
  rawId: string,
  props: Record<string, unknown>,
  ctx: RenderHtmlContext,
  nodeAttrs: string,
): string {
  const formId = normalizeFormId(rawId, `contact_${ctx.pagePath}`);
  const eyebrow = typeof props.eyebrow === "string" ? props.eyebrow : "";
  const heading = typeof props.heading === "string" ? props.heading : "Send us a message";
  const subheading = typeof props.subheading === "string" ? props.subheading : "";
  const text = typeof props.text === "string" ? props.text : "";
  const showName = props.showName !== false;
  const showPhone = Boolean(props.showPhone);
  const phoneRequired = Boolean(props.phoneRequired) && showPhone;
  const submitLabel =
    typeof props.submitLabel === "string" && props.submitLabel.trim()
      ? props.submitLabel.trim()
      : typeof props.buttonLabel === "string" && props.buttonLabel.trim()
        ? props.buttonLabel.trim()
        : "Send message";

  if (!ctx.contactEnabled) {
    const email = ctx.settings.email?.trim();
    return `<section class="gs-section gs-section--soft" ${nodeAttrs}><div class="gs-container">${
      eyebrow ? `<p class="gs-badge">${escapeHtml(eyebrow)}</p>` : ""
    }${heading ? `<h2>${escapeHtml(heading)}</h2>` : ""}${
      subheading ? `<p>${escapeHtml(subheading)}</p>` : ""
    }${text ? `<p>${escapeHtml(text)}</p>` : ""}${
      email
        ? `<p><a class="gs-btn" href="mailto:${escapeHtml(email)}">Write to ${escapeHtml(email)}</a></p>`
        : ""
    }</div></section>`;
  }

  if (!ctx.collectedForms.some((item) => item.id === formId)) {
    ctx.collectedForms.push({
      id: formId,
      pagePath: ctx.pagePath,
      showName,
      showPhone,
      phoneRequired,
    });
  }

  const parts: string[] = [];
  parts.push(`<section class="gs-section gs-section--soft" ${nodeAttrs}><div class="gs-container">`);
  if (eyebrow) parts.push(`<p class="gs-badge">${escapeHtml(eyebrow)}</p>`);
  if (heading) parts.push(`<h2>${escapeHtml(heading)}</h2>`);
  if (subheading) parts.push(`<p>${escapeHtml(subheading)}</p>`);
  if (text) parts.push(`<p>${escapeHtml(text)}</p>`);
  parts.push(
    `<form class="gs-form" data-gs-form="${escapeHtml(formId)}" action="/_forms/${escapeHtml(formId)}" method="post">`,
  );
  parts.push(`<input type="hidden" name="_b" value="${escapeHtml(ctx.pagePath)}">`);
  parts.push(`<input type="hidden" name="_t" value="">`);
  parts.push(
    `<div class="gs-hp" aria-hidden="true"><label>Company website <input type="text" name="company_website" tabindex="-1" autocomplete="off"></label></div>`,
  );
  if (showName) {
    parts.push(
      `<div class="gs-field"><label for="gs-name-${escapeHtml(formId)}">Name</label><input id="gs-name-${escapeHtml(formId)}" class="gs-input" type="text" name="name" maxlength="80" autocomplete="name" required></div>`,
    );
  }
  parts.push(
    `<div class="gs-field"><label for="gs-email-${escapeHtml(formId)}">Email</label><input id="gs-email-${escapeHtml(formId)}" class="gs-input" type="email" name="email" maxlength="254" autocomplete="email" required></div>`,
  );
  if (showPhone) {
    parts.push(
      `<div class="gs-field"><label for="gs-phone-${escapeHtml(formId)}">Phone</label><input id="gs-phone-${escapeHtml(formId)}" class="gs-input" type="tel" name="phone" maxlength="30" autocomplete="tel"${
        phoneRequired ? " required" : ""
      }></div>`,
    );
  }
  parts.push(
    `<div class="gs-field"><label for="gs-msg-${escapeHtml(formId)}">Message</label><textarea id="gs-msg-${escapeHtml(formId)}" class="gs-textarea" name="message" minlength="5" maxlength="5000" required></textarea></div>`,
  );
  parts.push(`<div><button type="submit" class="gs-btn">${escapeHtml(submitLabel)}</button></div>`);
  parts.push(`<p class="gs-form-status" role="status" aria-live="polite"></p>`);
  parts.push(`</form></div></section>`);
  return parts.join("");
}

function renderSubscribeFormHtml(
  rawId: string,
  props: Record<string, unknown>,
  ctx: RenderHtmlContext,
  nodeAttrs: string,
): string {
  if (!ctx.subscribeEnabled) {
    return "";
  }
  const formId = normalizeFormId(rawId, `subscribe_${ctx.pagePath}`);
  const eyebrow = typeof props.eyebrow === "string" ? props.eyebrow : "";
  const heading = typeof props.heading === "string" ? props.heading : "Join our subscriber list";
  const subheading = typeof props.subheading === "string" ? props.subheading : "";
  const text = typeof props.text === "string" ? props.text : "";
  const showName = Boolean(props.showName);
  const showPhone = Boolean(props.showPhone);
  const showEmail =
    typeof props.showEmail === "boolean" ? props.showEmail || (!showName && !showPhone) : true;
  const subLayout = typeof props.layout === "string" && props.layout ? props.layout : "inline-bar";
  const subDesign = typeof props.design === "string" && props.design ? props.design : "soft";
  const submitLabel =
    typeof props.submitLabel === "string" && props.submitLabel.trim()
      ? props.submitLabel.trim()
      : typeof props.buttonLabel === "string" && props.buttonLabel.trim()
        ? props.buttonLabel.trim()
        : "Subscribe";
  const successMessage =
    typeof props.successMessage === "string" && props.successMessage.trim()
      ? props.successMessage.trim()
      : "You're subscribed! Thanks for joining.";
  const namePlaceholder =
    typeof props.namePlaceholder === "string" && props.namePlaceholder.trim()
      ? props.namePlaceholder.trim()
      : "Your name";
  const emailPlaceholder =
    typeof props.emailPlaceholder === "string" && props.emailPlaceholder.trim()
      ? props.emailPlaceholder.trim()
      : "you@example.com";
  const phonePlaceholder =
    typeof props.phonePlaceholder === "string" && props.phonePlaceholder.trim()
      ? props.phonePlaceholder.trim()
      : "+1 555 000 0000";

  if (!ctx.collectedForms.some((item) => item.id === formId)) {
    ctx.collectedForms.push({
      id: formId,
      kind: "subscribe",
      pagePath: ctx.pagePath,
      showName,
      showEmail,
      showPhone,
      phoneRequired: showPhone,
      successMessage,
    });
  }

  const parts: string[] = [];
  parts.push(
    `<section class="gs-section gs-subscribe-section" data-gs-layout="${escapeHtml(subLayout)}" data-gs-design="${escapeHtml(subDesign)}" ${nodeAttrs}><div class="gs-container"><div class="gs-subscribe-shell" data-gs-layout="${escapeHtml(subLayout)}" data-gs-design="${escapeHtml(subDesign)}">`,
  );
  parts.push(`<div class="gs-subscribe-copy">`);
  if (eyebrow) parts.push(`<p class="gs-badge">${escapeHtml(eyebrow)}</p>`);
  if (heading) parts.push(`<h2 style="font-size:clamp(1.4rem,2.4vw,2.1rem)">${escapeHtml(heading)}</h2>`);
  if (subheading) parts.push(`<p style="font-size:1.05rem;opacity:.88;max-width:56ch">${escapeHtml(subheading)}</p>`);
  if (text) parts.push(`<p style="margin-top:8px;max-width:60ch;opacity:.85">${escapeHtml(text)}</p>`);
  parts.push(`</div>`);

  parts.push(
    `<form class="gs-subscribe-form" data-gs-form="${escapeHtml(formId)}" data-gs-kind="subscribe" data-gs-success="${escapeHtml(successMessage)}" data-gs-layout="${escapeHtml(subLayout)}" data-gs-design="${escapeHtml(subDesign)}" action="/_forms/${escapeHtml(formId)}" method="post">`,
  );
  parts.push(`<input type="hidden" name="_b" value="${escapeHtml(ctx.pagePath)}">`);
  parts.push(`<input type="hidden" name="_t" value="">`);
  parts.push(
    `<div class="gs-hp" aria-hidden="true"><label>Company website <input type="text" name="company_website" tabindex="-1" autocomplete="off"></label></div>`,
  );
  parts.push(`<div class="gs-subscribe-fields">`);
  if (showName) {
    parts.push(
      `<div class="gs-field"><label for="gs-sub-name-${escapeHtml(formId)}">Name</label><input id="gs-sub-name-${escapeHtml(formId)}" class="gs-input" type="text" name="name" placeholder="${escapeHtml(namePlaceholder)}" maxlength="80" autocomplete="name" required></div>`,
    );
  }
  if (showEmail) {
    parts.push(
      `<div class="gs-field"><label for="gs-sub-email-${escapeHtml(formId)}">Email</label><input id="gs-sub-email-${escapeHtml(formId)}" class="gs-input" type="email" name="email" placeholder="${escapeHtml(emailPlaceholder)}" maxlength="254" autocomplete="email" required></div>`,
    );
  }
  if (showPhone) {
    parts.push(
      `<div class="gs-field"><label for="gs-sub-phone-${escapeHtml(formId)}">Phone</label><input id="gs-sub-phone-${escapeHtml(formId)}" class="gs-input" type="tel" name="phone" placeholder="${escapeHtml(phonePlaceholder)}" maxlength="32" autocomplete="tel" required></div>`,
    );
  }
  parts.push(`<div class="gs-subscribe-submit"><button type="submit" class="gs-btn">${escapeHtml(submitLabel)}</button></div>`);
  parts.push(`</div>`);
  parts.push(`<p class="gs-form-status" role="status" aria-live="polite"></p>`);
  parts.push(`</form></div></div></section>`);
  return parts.join("");
}

function renderShowcaseVisualHtml(
  item: Record<string, unknown>,
  idx: number,
  ctx: RenderHtmlContext,
  className = "gs-sc-media",
  contain = false,
): string {
  const title = String(item.title ?? item.name ?? `Item ${idx + 1}`);
  const category = typeof item.category === "string" ? item.category.trim() : "";
  const badge = typeof item.badge === "string" ? item.badge.trim() : "";
  const indexLabel = String(idx + 1).padStart(2, "0");
  const imgId =
    typeof item.imageId === "string"
      ? item.imageId
      : typeof item.photoId === "string"
        ? item.photoId
        : "";
  const img = imgId ? ctx.images.get(imgId) : undefined;
  const mediaInner = img
    ? `<img src="${escapeHtml(img.src)}"${imageHints(img)} alt="${escapeHtml(String(item.alt ?? title ?? img.alt ?? ""))}" class="${
        contain ? "gs-sc-img gs-sc-img--contain" : "gs-sc-img"
      }">`
    : `<div class="gs-sc-art" data-gs-tone-idx="${idx % 4}"><span class="gs-sc-art-label">${escapeHtml(
        badge || category || indexLabel,
      )}</span><span class="gs-sc-art-mark" aria-hidden="true">${escapeHtml(showcaseInitials(title))}</span></div>`;
  return `<div class="${escapeHtml(className)}"${contain ? ' data-gs-contain="true"' : ""}>${mediaInner}</div>`;
}

function renderShowcaseDetailsHtml(item: Record<string, unknown>, showDetails: boolean): string {
  if (!showDetails) return "";
  const details = typeof item.details === "string" ? item.details.trim() : "";
  if (!details) return "";
  return `<div class="gs-sc-details-wrap"><button type="button" class="gs-sc-details-btn" data-gs-sc-expand="" aria-expanded="false">Details</button><p class="gs-sc-details-panel" data-gs-sc-details="" hidden>${escapeHtml(
    details,
  )}</p></div>`;
}

function renderShowcaseLinkHtml(
  item: Record<string, unknown>,
  ctx: RenderHtmlContext,
  buttonStyle = false,
): string {
  const label = typeof item.buttonLabel === "string" ? item.buttonLabel.trim() : "";
  if (!label) return "";
  const href = item.buttonLink ? resolveLinkHref(item.buttonLink, ctx.pageHrefById) : "#contact";
  const cls = buttonStyle ? (item.highlighted ? "gs-btn" : "gs-btn gs-btn--secondary") : "gs-sc-link";
  return `<a href="${escapeHtml(href)}" class="${cls}">${escapeHtml(label)}</a>`;
}

function renderShowcaseHtml(
  _rawId: string,
  props: Record<string, unknown>,
  ctx: RenderHtmlContext,
  nodeAttrs: string,
  extraClasses = "",
): string {
  if (!ctx.showcaseEnabled) {
    return "";
  }
  const normalizedLayout = normalizeShowcaseLayout(props.layout);
  const showFilters = props.showFilters !== false;
  const showDetails = props.showDetails !== false;
  const columns = typeof props.columns === "string" && props.columns ? props.columns : "auto";
  const aspect = typeof props.aspect === "string" && props.aspect ? props.aspect : "landscape";
  const eyebrow = typeof props.eyebrow === "string" ? props.eyebrow : "";
  const heading = typeof props.heading === "string" ? props.heading : "";
  const subheading = typeof props.subheading === "string" ? props.subheading : "";
  const text = typeof props.text === "string" ? props.text : "";
  const items = Array.isArray(props.items)
    ? (props.items as Array<Record<string, unknown>>)
    : [];

  const categories: string[] = [];
  const seenCats = new Set<string>();
  for (const item of items) {
    const cat = typeof item.category === "string" ? item.category.trim() : "";
    if (cat && !seenCats.has(cat)) {
      seenCats.add(cat);
      categories.push(cat);
    }
  }

  const sectionClass = ["gs-section", extraClasses].filter(Boolean).join(" ");
  const parts: string[] = [];
  parts.push(
    `<section class="${escapeHtml(sectionClass)}" ${nodeAttrs} data-gs-layout="${escapeHtml(
      normalizedLayout,
    )}"><div class="gs-container">`,
  );
  if (eyebrow) parts.push(`<p class="gs-badge">${escapeHtml(eyebrow)}</p>`);
  if (heading) parts.push(`<h2 style="font-size:clamp(1.5rem,2.5vw,2.25rem)">${escapeHtml(heading)}</h2>`);
  if (subheading) parts.push(`<p style="font-size:1.125rem;opacity:.85;max-width:60ch">${escapeHtml(subheading)}</p>`);
  if (text) parts.push(`<p style="max-width:65ch">${escapeHtml(text)}</p>`);

  const btn1 = typeof props.buttonLabel === "string" ? props.buttonLabel : "";
  const btn2 = typeof props.button2Label === "string" ? props.button2Label : "";
  if (btn1 || btn2) {
    parts.push(`<div class="gs-hero-actions" style="margin-top:20px;display:flex;gap:12px;flex-wrap:wrap">`);
    if (btn1) {
      parts.push(`<a class="gs-btn" href="${escapeHtml(resolveLinkHref(props.buttonLink, ctx.pageHrefById))}">${escapeHtml(btn1)}</a>`);
    }
    if (btn2) {
      parts.push(
        `<a class="gs-btn gs-btn--secondary" href="${escapeHtml(resolveLinkHref(props.button2Link, ctx.pageHrefById))}">${escapeHtml(btn2)}</a>`,
      );
    }
    parts.push(`</div>`);
  }

  if (items.length > 0) {
    parts.push(
      `<div class="gs-sc-wrap" data-gs-showcase="" data-gs-sc-layout="${escapeHtml(
        normalizedLayout,
      )}" data-gs-cols="${escapeHtml(columns)}" data-gs-aspect="${escapeHtml(aspect)}">`,
    );

    if (showFilters && categories.length >= 2) {
      parts.push(`<div class="gs-sc-filters" role="tablist" aria-label="Filter items">`);
      ["All", ...categories].forEach((cat, cIdx) => {
        parts.push(
          `<button type="button" role="tab" aria-selected="${cIdx === 0 ? "true" : "false"}" data-gs-sc-filter="${escapeHtml(
            cat,
          )}" class="gs-sc-filter-btn${cIdx === 0 ? " is-active" : ""}">${escapeHtml(cat)}</button>`,
        );
      });
      parts.push(`</div>`);
    }

    const renderCard = (item: Record<string, unknown>, idx: number, variant: string): string => {
      const title = String(item.title ?? item.name ?? `Item ${idx + 1}`);
      const role = typeof item.role === "string" ? item.role.trim() : "";
      const category = typeof item.category === "string" ? item.category.trim() : "";
      const badge = typeof item.badge === "string" ? item.badge.trim() : "";
      const year = typeof item.year === "string" ? item.year.trim() : "";
      const price = typeof item.price === "string" ? item.price.trim() : "";
      const copy =
        typeof item.text === "string" && item.text.trim()
          ? item.text.trim()
          : typeof item.description === "string"
            ? item.description.trim()
            : "";
      const features = Array.isArray(item.features)
        ? item.features.map((f) => String(f).trim()).filter(Boolean)
        : [];
      const metaHeader = [badge, category, year].filter(Boolean).join(" · ");
      const catAttr = category ? ` data-gs-category="${escapeHtml(category)}"` : "";
      const hlAttr = item.highlighted ? ' data-gs-highlighted="true"' : "";
      const commonItemAttrs = `data-gs-part="item-${idx}"${catAttr}${hlAttr}`;

      if (variant === "overlay-gallery") {
        return `<article class="gs-sc-overlay-card" ${commonItemAttrs}>${renderShowcaseVisualHtml(
          item,
          idx,
          ctx,
          "gs-sc-overlay-bg",
        )}<div class="gs-sc-overlay-scrim">${
          metaHeader ? `<p class="gs-sc-overlay-meta">${escapeHtml(metaHeader)}</p>` : ""
        }<div class="gs-sc-overlay-head"><h3>${escapeHtml(title)}</h3>${
          price ? `<span class="gs-sc-overlay-price">${escapeHtml(price)}</span>` : ""
        }</div>${copy ? `<p class="gs-sc-overlay-copy">${escapeHtml(copy)}</p>` : ""}${
          item.buttonLabel ? `<div class="gs-sc-overlay-action">${renderShowcaseLinkHtml(item, ctx)}</div>` : ""
        }</div></article>`;
      }

      if (variant === "editorial-list") {
        return `<article class="gs-sc-list-row" ${commonItemAttrs}><span class="gs-sc-index">${String(idx + 1).padStart(
          2,
          "0",
        )}</span>${renderShowcaseVisualHtml(item, idx, ctx, "gs-sc-list-thumb")}<div class="gs-sc-list-main">${
          metaHeader ? `<p class="gs-sc-meta">${escapeHtml(metaHeader)}</p>` : ""
        }<div class="gs-sc-head"><div><h3>${escapeHtml(title)}</h3>${
          role ? `<p class="gs-sc-role">${escapeHtml(role)}</p>` : ""
        }</div>${price ? `<span class="gs-sc-price">${escapeHtml(price)}</span>` : ""}</div>${
          copy ? `<p class="gs-sc-copy">${escapeHtml(copy)}</p>` : ""
        }${features.length > 0 ? `<p class="gs-sc-inline-specs">${escapeHtml(features.join(" · "))}</p>` : ""}<div class="gs-sc-actions">${renderShowcaseLinkHtml(
          item,
          ctx,
        )}${renderShowcaseDetailsHtml(item, showDetails)}</div></div></article>`;
      }

      if (variant === "directory-table") {
        return `<article class="gs-sc-dir-row" ${commonItemAttrs}><div class="gs-sc-dir-primary">${renderShowcaseVisualHtml(
          item,
          idx,
          ctx,
          "gs-sc-dir-thumb",
          true,
        )}<div class="gs-sc-dir-title-wrap"><h3>${escapeHtml(title)}</h3>${
          copy ? `<p class="gs-sc-dir-copy">${escapeHtml(copy)}</p>` : ""
        }</div></div><div class="gs-sc-dir-cell" data-label="Category">${escapeHtml(
          category || "—",
        )}</div><div class="gs-sc-dir-cell" data-label="Stage / Role">${escapeHtml(
          [role, badge, year].filter(Boolean).join(" · ") || "—",
        )}</div><div class="gs-sc-dir-cell gs-sc-price" data-label="Metric / Rate">${escapeHtml(
          price || "—",
        )}</div><div class="gs-sc-dir-action">${renderShowcaseLinkHtml(item, ctx)}</div></article>`;
      }

      if (variant === "logo-wall") {
        return `<article class="gs-sc-logo-card" ${commonItemAttrs}>${renderShowcaseVisualHtml(
          item,
          idx,
          ctx,
          "gs-sc-logo-frame",
          true,
        )}<div class="gs-sc-logo-body">${metaHeader ? `<p class="gs-sc-meta">${escapeHtml(metaHeader)}</p>` : ""}<div class="gs-sc-head"><h3>${escapeHtml(
          title,
        )}</h3>${price ? `<span class="gs-sc-price">${escapeHtml(price)}</span>` : ""}</div>${
          role ? `<p class="gs-sc-role">${escapeHtml(role)}</p>` : ""
        }${copy ? `<p class="gs-sc-copy">${escapeHtml(copy)}</p>` : ""}<div class="gs-sc-actions">${renderShowcaseLinkHtml(
          item,
          ctx,
        )}${renderShowcaseDetailsHtml(item, showDetails)}</div></div></article>`;
      }

      if (variant === "alternating-rows") {
        const rev = idx % 2 === 1 ? ' data-gs-reverse="true"' : "";
        return `<article class="gs-sc-alt-row" ${commonItemAttrs}${rev}>${renderShowcaseVisualHtml(
          item,
          idx,
          ctx,
          "gs-sc-alt-media",
        )}<div class="gs-sc-alt-body">${metaHeader ? `<p class="gs-sc-meta">${escapeHtml(metaHeader)}</p>` : ""}<div class="gs-sc-head"><div><h3>${escapeHtml(
          title,
        )}</h3>${role ? `<p class="gs-sc-role">${escapeHtml(role)}</p>` : ""}</div>${
          price ? `<span class="gs-sc-price">${escapeHtml(price)}</span>` : ""
        }</div>${copy ? `<p class="gs-sc-copy">${escapeHtml(copy)}</p>` : ""}${
          features.length > 0
            ? `<ul class="gs-sc-features">${features.map((f) => `<li>${escapeHtml(f)}</li>`).join("")}</ul>`
            : ""
        }<div class="gs-sc-actions">${renderShowcaseLinkHtml(item, ctx, true)}${renderShowcaseDetailsHtml(
          item,
          showDetails,
        )}</div></div></article>`;
      }

      if (variant === "timeline-milestones") {
        return `<article class="gs-sc-timeline-item" ${commonItemAttrs}><div class="gs-sc-timeline-marker" aria-hidden="true"><span>${escapeHtml(
          year || String(idx + 1).padStart(2, "0"),
        )}</span></div><div class="gs-sc-timeline-card">${
          metaHeader ? `<p class="gs-sc-meta">${escapeHtml(metaHeader)}</p>` : ""
        }<div class="gs-sc-head"><div><h3>${escapeHtml(title)}</h3>${
          role ? `<p class="gs-sc-role">${escapeHtml(role)}</p>` : ""
        }</div>${price ? `<span class="gs-sc-price">${escapeHtml(price)}</span>` : ""}</div>${
          copy ? `<p class="gs-sc-copy">${escapeHtml(copy)}</p>` : ""
        }${
          features.length > 0
            ? `<ul class="gs-sc-features">${features.map((f) => `<li>${escapeHtml(f)}</li>`).join("")}</ul>`
            : ""
        }<div class="gs-sc-actions">${renderShowcaseLinkHtml(item, ctx)}${renderShowcaseDetailsHtml(
          item,
          showDetails,
        )}</div></div></article>`;
      }

      if (variant === "comparison-tiers") {
        return `<article class="gs-sc-tier-card" ${commonItemAttrs}><div class="gs-sc-tier-top">${
          metaHeader ? `<p class="gs-sc-meta">${escapeHtml(metaHeader)}</p>` : ""
        }<h3>${escapeHtml(title)}</h3>${role ? `<p class="gs-sc-role">${escapeHtml(role)}</p>` : ""}${
          price ? `<p class="gs-sc-tier-price">${escapeHtml(price)}</p>` : ""
        }${copy ? `<p class="gs-sc-copy">${escapeHtml(copy)}</p>` : ""}</div>${
          features.length > 0
            ? `<ul class="gs-sc-features gs-sc-features--check">${features
                .map((f) => `<li>${escapeHtml(f)}</li>`)
                .join("")}</ul>`
            : ""
        }<div class="gs-sc-tier-foot">${renderShowcaseDetailsHtml(item, showDetails)}${renderShowcaseLinkHtml(
          item,
          ctx,
          true,
        )}</div></article>`;
      }

      const cardClass =
        variant === "bento" && idx === 0
          ? "gs-sc-card gs-sc-bento-lead"
          : variant === "masonry"
            ? `gs-sc-card gs-sc-masonry-card gs-sc-masonry-card--${idx % 3}`
            : "gs-sc-card";

      return `<article class="${cardClass}" ${commonItemAttrs}>${renderShowcaseVisualHtml(
        item,
        idx,
        ctx,
      )}<div class="gs-sc-card-body">${
        metaHeader ? `<p class="gs-sc-meta">${escapeHtml(metaHeader)}</p>` : ""
      }<div class="gs-sc-head"><div><h3>${escapeHtml(title)}</h3>${
        role ? `<p class="gs-sc-role">${escapeHtml(role)}</p>` : ""
      }</div>${price ? `<span class="gs-sc-price">${escapeHtml(price)}</span>` : ""}</div>${
        copy ? `<p class="gs-sc-copy">${escapeHtml(copy)}</p>` : ""
      }${
        features.length > 0
          ? `<ul class="gs-sc-features">${features.map((f) => `<li>${escapeHtml(f)}</li>`).join("")}</ul>`
          : ""
      }<div class="gs-sc-actions">${renderShowcaseLinkHtml(item, ctx)}${renderShowcaseDetailsHtml(
        item,
        showDetails,
      )}</div></div></article>`;
    };

    if (normalizedLayout === "carousel-strip") {
      parts.push(`<div class="gs-sc-carousel-wrap"><div class="gs-sc-carousel-controls"><span class="gs-sc-carousel-count">${
        items.length
      } ${items.length === 1 ? "item" : "items"}</span><div class="gs-sc-carousel-btns"><button type="button" class="gs-sc-arrow-btn" data-gs-sc-prev="" aria-label="Scroll previous">←</button><button type="button" class="gs-sc-arrow-btn" data-gs-sc-next="" aria-label="Scroll next">→</button></div></div><div class="gs-sc-carousel-track" data-gs-sc-track="">`);
      items.forEach((item, idx) => parts.push(renderCard(item, idx, "carousel-strip")));
      parts.push(`</div></div>`);
    } else if (normalizedLayout === "split-spotlight") {
      parts.push(`<div class="gs-sc-spotlight"><div class="gs-sc-spot-nav" role="tablist" aria-label="Select item to inspect">`);
      items.forEach((item, idx) => {
        const title = String(item.title ?? item.name ?? `Item ${idx + 1}`);
        const sub = [item.category, item.year, item.price]
          .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
          .join(" · ");
        const category = typeof item.category === "string" ? item.category.trim() : "";
        parts.push(
          `<button type="button" role="tab" aria-selected="${idx === 0 ? "true" : "false"}" data-gs-sc-spot-btn="${idx}"${
            category ? ` data-gs-category="${escapeHtml(category)}"` : ""
          } class="gs-sc-spot-btn${idx === 0 ? " is-active" : ""}"><span class="gs-sc-index">${String(
            idx + 1,
          ).padStart(2, "0")}</span><span class="gs-sc-spot-btn-text"><strong>${escapeHtml(title)}</strong>${
            sub ? `<small>${escapeHtml(sub)}</small>` : ""
          }</span></button>`,
        );
      });
      parts.push(`</div><div class="gs-sc-spot-stages">`);
      items.forEach((item, idx) => {
        const title = String(item.title ?? item.name ?? `Item ${idx + 1}`);
        const role = typeof item.role === "string" ? item.role.trim() : "";
        const price = typeof item.price === "string" ? item.price.trim() : "";
        const copy = typeof item.text === "string" ? item.text.trim() : "";
        const details = typeof item.details === "string" ? item.details.trim() : "";
        const features = Array.isArray(item.features)
          ? item.features.map((f) => String(f).trim()).filter(Boolean)
          : [];
        const meta = [item.badge, item.category, item.year]
          .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
          .join(" · ");
        parts.push(
          `<div class="gs-sc-spot-stage" data-gs-sc-spot-panel="${idx}"${idx === 0 ? "" : " hidden"}>${renderShowcaseVisualHtml(
            item,
            idx,
            ctx,
            "gs-sc-spot-media",
          )}<div class="gs-sc-spot-body">${meta ? `<p class="gs-sc-meta">${escapeHtml(meta)}</p>` : ""}<div class="gs-sc-head"><div><h3>${escapeHtml(
            title,
          )}</h3>${role ? `<p class="gs-sc-role">${escapeHtml(role)}</p>` : ""}</div>${
            price ? `<span class="gs-sc-price">${escapeHtml(price)}</span>` : ""
          }</div>${copy ? `<p class="gs-sc-copy">${escapeHtml(copy)}</p>` : ""}${
            details ? `<p class="gs-sc-spot-details">${escapeHtml(details)}</p>` : ""
          }${
            features.length > 0
              ? `<ul class="gs-sc-features gs-sc-features--check">${features
                  .map((f) => `<li>${escapeHtml(f)}</li>`)
                  .join("")}</ul>`
              : ""
          }${
            item.buttonLabel ? `<div class="gs-sc-actions">${renderShowcaseLinkHtml(item, ctx, true)}</div>` : ""
          }</div></div>`,
        );
      });
      parts.push(`</div></div>`);
    } else if (normalizedLayout === "directory-table") {
      parts.push(`<div class="gs-sc-directory"><div class="gs-sc-dir-header" aria-hidden="true"><span>Name</span><span>Category</span><span>Stage / Role</span><span>Metric / Rate</span><span>Link</span></div>`);
      items.forEach((item, idx) => parts.push(renderCard(item, idx, "directory-table")));
      parts.push(`</div>`);
    } else {
      parts.push(`<div class="gs-sc-container gs-sc-container--${escapeHtml(normalizedLayout)}">`);
      items.forEach((item, idx) => parts.push(renderCard(item, idx, normalizedLayout)));
      parts.push(`</div>`);
    }

    parts.push(`</div>`);
  }

  parts.push(`</div></section>`);
  return parts.join("");
}

function renderCardItemHtml(
  item: Record<string, unknown>,
  idx: number,
  ctx: RenderHtmlContext,
  options: { numbered?: boolean; expandable?: boolean } = {},
): string {
  const itemImgId =
    typeof item.imageId === "string"
      ? item.imageId
      : typeof item.photoId === "string"
        ? item.photoId
        : "";
  const itemImg = itemImgId ? ctx.images.get(itemImgId) : undefined;
  const indexLabel =
    typeof item.number === "string"
      ? item.number
      : options.numbered
        ? String(idx + 1).padStart(2, "0")
        : "";
  const metaParts = [item.time, item.duration, item.level, item.year, item.coordinates]
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0);
  const features = Array.isArray(item.features)
    ? item.features.map((f) => String(f)).filter(Boolean)
    : [];
  const priceMonthly = typeof item.price === "string" ? item.price : "";
  const priceAnnual = typeof item.annualPrice === "string" ? item.annualPrice : "";
  const highlightedAttr = item.highlighted ? ' data-gs-highlighted="true"' : "";

  const parts: string[] = [`<div class="gs-card"${highlightedAttr}>`];
  if (indexLabel) parts.push(`<span class="gs-index-num">${escapeHtml(indexLabel)}</span>`);
  if (itemImg) {
    parts.push(
      `<img src="${escapeHtml(itemImg.src)}"${imageHints(itemImg)} alt="${escapeHtml(String(item.alt ?? item.name ?? item.title ?? itemImg.alt ?? ""))}" class="gs-card-img">`,
    );
  }
  parts.push(`<div class="gs-card-body"><div class="gs-card-head"><div>`);
  if (typeof item.category === "string" && item.category) {
    parts.push(`<p class="gs-meta-tag">${escapeHtml(item.category)}</p>`);
  }
  if (typeof item.value === "string") parts.push(`<p class="gs-stat-val">${escapeHtml(item.value)}</p>`);
  if (typeof item.title === "string") parts.push(`<h3>${escapeHtml(item.title)}</h3>`);
  if (typeof item.name === "string") parts.push(`<h3>${escapeHtml(item.name)}</h3>`);
  if (typeof item.role === "string") parts.push(`<p class="gs-card-sub">${escapeHtml(item.role)}</p>`);
  parts.push(`</div>`);
  if (priceMonthly) {
    parts.push(
      `<span class="gs-price"${priceAnnual ? ` data-gs-price-monthly="${escapeHtml(priceMonthly)}" data-gs-price-annual="${escapeHtml(priceAnnual)}"` : ""}>${escapeHtml(priceMonthly)}</span>`,
    );
  }
  parts.push(`</div>`);
  if (metaParts.length > 0) {
    parts.push(`<p class="gs-meta-row">${escapeHtml(metaParts.join(" · "))}</p>`);
  }
  if (typeof item.text === "string" && item.text) parts.push(`<p class="gs-card-copy">${escapeHtml(item.text)}</p>`);
  if (typeof item.description === "string" && item.description) {
    parts.push(`<p class="gs-card-copy">${escapeHtml(item.description)}</p>`);
  }
  if (typeof item.quote === "string" && item.quote) {
    parts.push(`<p class="gs-card-copy gs-quote">${escapeHtml(item.quote)}</p>`);
  }
  if (features.length > 0) {
    parts.push(`<ul class="gs-card-list">${features.map((f) => `<li>${escapeHtml(f)}</li>`).join("")}</ul>`);
  }
  if (typeof item.author === "string" && item.author) {
    parts.push(`<p class="gs-card-author">${escapeHtml(item.author)}</p>`);
  }
  if (typeof item.buttonLabel === "string" && item.buttonLabel && item.buttonLink) {
    parts.push(
      `<p style="margin:12px 0 0"><a href="${escapeHtml(resolveLinkHref(item.buttonLink, ctx.pageHrefById))}" class="gs-inline-link">${escapeHtml(item.buttonLabel)}</a></p>`,
    );
  }
  if (options.expandable && typeof item.details === "string" && item.details) {
    const expanded = idx === 0;
    parts.push(
      `<div style="margin-top:12px"><button type="button" class="gs-expand-btn" data-gs-expand-trigger="" aria-expanded="${
        expanded ? "true" : "false"
      }">${expanded ? "Hide details" : "Treatment details"}</button><p class="gs-expand-panel" data-gs-expand-panel=""${
        expanded ? "" : " hidden"
      }>${escapeHtml(item.details)}</p></div>`,
    );
  }
  parts.push(`</div></div>`);
  return parts.join("");
}

function renderSmartBlockHtml(
  rawId: string,
  type: string,
  props: Record<string, unknown>,
  ctx: RenderHtmlContext,
  extraClasses = "",
  anchorId?: string,
): string {
  const resolvedAnchorId =
    anchorId || (type === "contact-form" && !ctx.contactAnchorAdded ? "contact" : undefined);
  if (resolvedAnchorId === "contact") {
    ctx.contactAnchorAdded = true;
  }
  const tone = typeof props.tone === "string" ? props.tone : "";
  const attrs = [
    resolvedAnchorId ? `id="${escapeHtml(resolvedAnchorId)}"` : "",
    rawId ? `data-gs-node="${escapeHtml(rawId)}"` : "",
    `data-gs-block="${escapeHtml(type)}"`,
    tone ? `data-gs-tone="${escapeHtml(tone)}"` : "",
  ]
    .filter(Boolean)
    .join(" ");

  if (type === "contact-form") {
    return renderContactFormHtml(rawId, props, ctx, attrs);
  }
  if (type === "subscribe-form") {
    return renderSubscribeFormHtml(rawId, props, ctx, attrs);
  }
  if (type === "showcase") {
    return renderShowcaseHtml(rawId, props, ctx, attrs, extraClasses);
  }
  if (type === "plugin" || (type === "custom-code" && typeof props.pluginId === "string")) {
    return renderPluginBlockHtml(rawId, props, ctx, extraClasses, resolvedAnchorId);
  }
  if (type === "video") {
    const heading = typeof props.heading === "string" ? props.heading : "";
    const videoId = typeof props.videoId === "string" ? props.videoId : "";
    const uploaded = videoId ? ctx.images.get(videoId) : undefined;
    const mediaHtml = uploaded
      ? `<video src="${escapeHtml(uploaded.src)}" controls playsinline style="width:100%;border-radius:var(--s-radius);max-height:520px${heading ? ";margin-top:16px" : ""}"></video>`
      : typeof props.url === "string"
        ? renderVideoEmbedHtml(props.url, heading || String(props.title ?? "Embedded video"))
        : "";
    return `<section class="${["gs-section", extraClasses].filter(Boolean).join(" ")}" ${attrs}><div class="gs-container">${
      heading ? `<h2>${escapeHtml(heading)}</h2>` : ""
    }${mediaHtml}</div></section>`;
  }

  const eyebrow = typeof props.eyebrow === "string" ? props.eyebrow : "";
  const heading = typeof props.heading === "string" ? props.heading : "";
  const subheading = typeof props.subheading === "string" ? props.subheading : "";
  const text = typeof props.text === "string" ? props.text : "";
  const imageId = typeof props.imageId === "string" ? props.imageId : "";
  const layout = typeof props.layout === "string" ? props.layout : "";
  const img = imageId ? ctx.images.get(imageId) : undefined;
  const items = Array.isArray(props.items)
    ? (props.items as Array<Record<string, unknown>>)
    : [];
  const rawTabs = Array.isArray(props.tabs)
    ? (props.tabs as Array<Record<string, unknown>>)
    : [];

  const soft = type === "features" || type === "faq" || type === "testimonials" || type === "newsletter";
  const sectionClass = ["gs-section", soft ? "gs-section--soft" : "", extraClasses]
    .filter(Boolean)
    .join(" ");
  const layoutAttr = layout ? ` data-gs-layout="${escapeHtml(layout)}"` : "";
  const noMediaAttr = (type === "hero" || type === "image-text") && !img ? ' data-gs-no-media="true"' : "";

  const btn1 = typeof props.buttonLabel === "string" ? props.buttonLabel : "";
  const btn2 = typeof props.button2Label === "string" ? props.button2Label : "";
  const actionsParts: string[] = [];
  if (btn1 || btn2) {
    actionsParts.push(`<div class="gs-hero-actions" style="margin-top:20px;display:flex;gap:12px;flex-wrap:wrap">`);
    if (btn1) {
      actionsParts.push(
        `<a class="gs-btn" href="${escapeHtml(resolveLinkHref(props.buttonLink, ctx.pageHrefById))}">${escapeHtml(btn1)}</a>`,
      );
    }
    if (btn2) {
      actionsParts.push(
        `<a class="gs-btn gs-btn--secondary" href="${escapeHtml(resolveLinkHref(props.button2Link, ctx.pageHrefById))}">${escapeHtml(btn2)}</a>`,
      );
    }
    actionsParts.push(`</div>`);
  }

  if (type === "image-text") {
    const reverseAttr = layout === "split-reverse" ? ' data-gs-reverse="true"' : "";
    const mediaHtml = img
      ? `<div class="gs-split-media"><img src="${escapeHtml(img.src)}"${imageHints(img)} alt="${escapeHtml(img.alt ?? heading)}"></div>`
      : "";
    const textHtml = `<div>${eyebrow ? `<p class="gs-badge">${escapeHtml(eyebrow)}</p>` : ""}${
      heading ? `<h2>${escapeHtml(heading)}</h2>` : ""
    }${subheading ? `<p style="font-size:1.125rem;opacity:.85">${escapeHtml(subheading)}</p>` : ""}${
      text ? `<p style="max-width:60ch">${escapeHtml(text)}</p>` : ""
    }${actionsParts.join("")}</div>`;
    return `<section class="${escapeHtml(sectionClass)}" ${attrs}${layoutAttr}${noMediaAttr}><div class="gs-container"><div class="gs-split-feature"${reverseAttr}${noMediaAttr}>${mediaHtml}${textHtml}</div></div></section>`;
  }

  if (type === "newsletter") {
    if (ctx.subscribeEnabled) {
      return renderSubscribeFormHtml(
        rawId,
        {
          ...props,
          showEmail: true,
          submitLabel:
            typeof props.submitLabel === "string" && props.submitLabel.trim()
              ? props.submitLabel
              : btn1 || "Subscribe",
          emailPlaceholder:
            typeof props.emailPlaceholder === "string" && props.emailPlaceholder.trim()
              ? props.emailPlaceholder
              : typeof props.placeholder === "string" && props.placeholder.trim()
                ? props.placeholder
                : "you@example.com",
        },
        ctx,
        attrs,
      );
    }
    const label = btn1 || "Subscribe";
    const placeholder = typeof props.placeholder === "string" ? props.placeholder : "you@example.com";
    return `<section class="${escapeHtml(sectionClass)}" ${attrs}${layoutAttr}><div class="gs-container"><div class="gs-card" style="max-width:680px;margin-inline:auto;padding:28px">${
      eyebrow ? `<p class="gs-badge">${escapeHtml(eyebrow)}</p>` : ""
    }${heading ? `<h2>${escapeHtml(heading)}</h2>` : ""}${
      subheading ? `<p style="opacity:.85;margin:0 0 8px">${escapeHtml(subheading)}</p>` : ""
    }${text ? `<p style="margin:0">${escapeHtml(text)}</p>` : ""}<form class="gs-newsletter-form" data-gs-newsletter=""><input type="email" required placeholder="${escapeHtml(
      placeholder,
    )}" class="gs-input" aria-label="Email address"><button type="submit" class="gs-btn">${escapeHtml(
      label,
    )}</button><p class="gs-form-status" role="status" aria-live="polite"></p></form></div></div></section>`;
  }

  const inner: string[] = [];
  const copyParts: string[] = [];
  if (eyebrow) copyParts.push(`<p class="gs-badge">${escapeHtml(eyebrow)}</p>`);
  if (heading) {
    copyParts.push(
      type === "hero"
        ? `<h1>${escapeHtml(heading)}</h1>`
        : `<h2>${escapeHtml(heading)}</h2>`,
    );
  }
  if (subheading) copyParts.push(`<p>${escapeHtml(subheading)}</p>`);
  if (text) copyParts.push(`<p>${escapeHtml(text)}</p>`);

  const isSplitHero =
    type === "hero" &&
    Boolean(img) &&
    layout !== "centered" &&
    layout !== "minimal" &&
    layout !== "fullbleed" &&
    layout !== "statement";

  if (isSplitHero && img) {
    const mediaHtml = `<div class="gs-hero-media"><img src="${escapeHtml(img.src)}"${imageHints(img,true)} alt="${escapeHtml(img.alt ?? heading)}"></div>`;
    const copyHtml = `<div class="gs-hero-copy">${copyParts.join("")}${actionsParts.join("")}</div>`;
    inner.push(
      `<div class="gs-hero-grid">${
        layout === "card-over-image" ? `${mediaHtml}${copyHtml}` : `${copyHtml}${mediaHtml}`
      }</div>`,
    );
  } else {
    if (type === "hero") inner.push(`<div class="gs-hero-copy">`);
    inner.push(...copyParts);
    if (img) {
      inner.push(
        `<img src="${escapeHtml(img.src)}"${imageHints(img,type==="hero")} alt="${escapeHtml(img.alt ?? heading)}" style="width:100%;max-height:420px;object-fit:cover;border-radius:var(--s-radius);margin-top:16px">`,
      );
    }
    inner.push(...actionsParts);
    if (type === "hero") inner.push(`</div>`);
  }

  const numbered = type === "steps" || layout === "index-list";
  const expandable = (type === "services" || type === "features") && Boolean(props.expandable);

  if (rawTabs.length > 0) {
    inner.push(`<div class="gs-tabs-wrap" data-gs-tabs=""><div class="gs-tablist" role="tablist" aria-label="Categories">`);
    rawTabs.forEach((tab, tIdx) => {
      const tabId = String(tab.id ?? `tab-${tIdx + 1}`);
      const label = String(tab.label ?? `Category ${tIdx + 1}`);
      inner.push(
        `<button type="button" role="tab" aria-selected="${tIdx === 0 ? "true" : "false"}" data-gs-tab="${escapeHtml(
          tabId,
        )}" class="gs-tab-btn${tIdx === 0 ? " is-active" : ""}">${escapeHtml(label)}</button>`,
      );
    });
    inner.push(`</div>`);
    rawTabs.forEach((tab, tIdx) => {
      const tabId = String(tab.id ?? `tab-${tIdx + 1}`);
      const tabImgId =
        typeof tab.featuredImageId === "string"
          ? tab.featuredImageId
          : typeof tab.imageId === "string"
            ? tab.imageId
            : "";
      const tabImg = tabImgId ? ctx.images.get(tabImgId) : undefined;
      const tabIntro = typeof tab.intro === "string" ? tab.intro : "";
      const tabItems = Array.isArray(tab.items) ? (tab.items as Array<Record<string, unknown>>) : [];
      inner.push(`<div data-gs-tab-panel="${escapeHtml(tabId)}"${tIdx === 0 ? "" : " hidden"}>`);
      if (tabImg || tabIntro) {
        inner.push(`<div class="gs-tab-feature">`);
        if (tabImg) {
          inner.push(
            `<img src="${escapeHtml(tabImg.src)}"${imageHints(tabImg)} alt="${escapeHtml(tabImg.alt ?? String(tab.label ?? ""))}" class="gs-tab-feature-img">`,
          );
        }
        if (tabIntro) inner.push(`<p class="gs-tab-intro">${escapeHtml(tabIntro)}</p>`);
        inner.push(`</div>`);
      }
      inner.push(`<div class="gs-grid"${layoutAttr} style="margin-top:18px">`);
      tabItems.forEach((item, idx) => {
        inner.push(renderCardItemHtml(item, idx, ctx, { numbered, expandable }));
      });
      inner.push(`</div></div>`);
    });
    inner.push(`</div>`);
  } else if (type === "faq" && items.length > 0) {
    inner.push(`<div class="gs-accordion">`);
    items.forEach((item, idx) => {
      const q = String(item.question ?? item.title ?? item.name ?? `Question ${idx + 1}`);
      const a = String(item.answer ?? item.text ?? "");
      const panelId = `gs-faq-${fnv1aHex(`${rawId}:${idx}`)}`;
      inner.push(
        `<div class="gs-accordion-item"><button type="button" class="gs-accordion-trigger" data-gs-accordion-trigger="" aria-controls="${panelId}" aria-expanded="${
          idx === 0 ? "true" : "false"
        }"><span>${escapeHtml(q)}</span><span aria-hidden style="opacity:.65">${
          idx === 0 ? "−" : "+"
        }</span></button><div id="${panelId}" class="gs-accordion-panel" data-gs-accordion-panel=""${
          idx === 0 ? "" : " hidden"
        }><p style="margin:0">${escapeHtml(a)}</p></div></div>`,
      );
    });
    inner.push(`</div>`);
  } else if (type === "before-after" && items.length > 0) {
    const first = items[0];
    inner.push(`<div style="margin-top:24px;display:grid;gap:20px">`);
    if (first && (typeof first.beforeText === "string" || typeof first.afterText === "string")) {
      inner.push(
        `<div class="gs-ba-compare"><div class="gs-ba-split"><div class="gs-ba-pane"><span class="gs-meta-tag">Before</span><p style="margin:6px 0 0">${escapeHtml(
          String(first.beforeText ?? first.text ?? ""),
        )}</p></div><div class="gs-ba-pane gs-ba-pane--after" data-gs-ba-after=""><span class="gs-meta-tag">After</span><p style="margin:6px 0 0">${escapeHtml(
          String(first.afterText ?? first.text ?? ""),
        )}</p></div></div><label class="gs-ba-range-label"><span>Compare stage</span><input type="range" min="15" max="100" value="52" class="gs-ba-range" data-gs-ba-range="" aria-label="Compare before and after"></label></div>`,
      );
    }
    inner.push(`<div class="gs-grid"${layoutAttr}>`);
    items.forEach((item, idx) => {
      inner.push(renderCardItemHtml(item, idx, ctx, { numbered, expandable }));
    });
    inner.push(`</div></div>`);
  } else if (type === "pricing" && items.some((i) => typeof i.annualPrice === "string")) {
    inner.push(
      `<div class="gs-billing-wrap" data-gs-billing=""><div class="gs-billing-toggle" role="group" aria-label="Billing interval"><button type="button" class="gs-tab-btn is-active" aria-pressed="true" data-gs-billing-btn="monthly">Monthly</button><button type="button" class="gs-tab-btn" aria-pressed="false" data-gs-billing-btn="annual">Annual (Save 20%)</button></div><div class="gs-grid"${layoutAttr} style="margin-top:22px">`,
    );
    items.forEach((item, idx) => {
      inner.push(renderCardItemHtml(item, idx, ctx, { numbered, expandable }));
    });
    inner.push(`</div></div>`);
  } else if (items.length > 0) {
    inner.push(`<div class="gs-grid"${layoutAttr} style="margin-top:24px">`);
    items.forEach((item, idx) => {
      inner.push(renderCardItemHtml(item, idx, ctx, { numbered, expandable }));
    });
    inner.push(`</div>`);
  }

  return `<section class="${escapeHtml(sectionClass)}" ${attrs}${layoutAttr}${noMediaAttr}><div class="gs-container">${inner.join("")}</div></section>`;
}

function renderV5NodeHtml(
  node: ContentNode,
  ctx: RenderHtmlContext,
  classMap: Map<string, string[]>,
): string {
  if (
    node.hidden === true ||
    (typeof node.hidden === "object" && node.hidden !== null && node.hidden.all === true)
  ) {
    return "";
  }
  const props = node.props ?? {};
  const extraClasses = [...(node.classes ?? []), ...(classMap.get(node.id) ?? [])]
    .filter(Boolean)
    .join(" ");
  const idAttr = node.attrs?.id ? ` id="${escapeHtml(node.attrs.id)}"` : "";
  const dataAttr = ` data-gs-node="${escapeHtml(node.id)}"`;
  const renderChildren = () =>
    (node.children ?? []).map((child) => renderV5NodeHtml(child, ctx, classMap)).join("");

  switch (node.type) {
    case "page":
      return `<div${idAttr}${dataAttr}${extraClasses ? ` class="${escapeHtml(extraClasses)}"` : ""}>${renderChildren()}</div>`;
    case "section":
    case "container":
    case "columns":
    case "column":
    case "stack":
    case "grid": {
      const base =
        node.type === "section"
          ? "gs-section"
          : node.type === "container"
            ? "gs-container"
            : node.type === "columns"
              ? "gs-columns"
              : node.type === "grid"
                ? "gs-grid"
                : "";
      const cls = [base, extraClasses].filter(Boolean).join(" ");
      return `<div${idAttr}${dataAttr}${cls ? ` class="${escapeHtml(cls)}"` : ""}>${renderChildren()}</div>`;
    }
    case "heading": {
      const rawLevel = Number(props.level ?? 2);
      const level = Number.isFinite(rawLevel) ? Math.max(1, Math.min(6, Math.round(rawLevel))) : 2;
      const clsAttr = extraClasses ? ` class="${escapeHtml(extraClasses)}"` : "";
      const richHtml =
        props.rich && typeof props.rich === "object"
          ? renderRichInlineHtml(props.rich as RichNode, ctx.pageHrefById)
          : "";
      return `<h${level}${idAttr}${dataAttr}${clsAttr}>${richHtml || escapeHtml(String(props.text ?? ""))}</h${level}>`;
    }
    case "text": {
      const clsAttr = extraClasses ? ` class="${escapeHtml(extraClasses)}"` : "";
      const richHtml =
        props.rich && typeof props.rich === "object"
          ? renderRichInlineHtml(props.rich as RichNode, ctx.pageHrefById)
          : "";
      return `<p${idAttr}${dataAttr}${clsAttr}>${richHtml || escapeHtml(String(props.text ?? ""))}</p>`;
    }
    case "richtext": {
      const clsAttr = extraClasses ? ` class="${escapeHtml(extraClasses)}"` : "";
      const doc = props.doc as RichNode | undefined;
      const body = renderRichNodeHtml(doc, ctx.pageHrefById);
      if (body) {
        return `<div${idAttr}${dataAttr}${clsAttr}>${body}</div>`;
      }
      return `<p${idAttr}${dataAttr}${clsAttr}>${escapeHtml(richTextToPlain(doc))}</p>`;
    }
    case "button": {
      const cls = ["gs-btn", extraClasses].filter(Boolean).join(" ");
      return `<a${idAttr}${dataAttr} class="${escapeHtml(cls)}" href="${escapeHtml(
        resolveLinkHref(props.link, ctx.pageHrefById),
      )}">${escapeHtml(String(props.label ?? "Button"))}</a>`;
    }
    case "list": {
      const items = Array.isArray(props.items) ? props.items.map((x) => String(x)) : [];
      const tag = props.ordered ? "ol" : "ul";
      const clsAttr = extraClasses ? ` class="${escapeHtml(extraClasses)}"` : "";
      return `<${tag}${idAttr}${dataAttr}${clsAttr}>${items
        .map((item) => `<li>${escapeHtml(item)}</li>`)
        .join("")}</${tag}>`;
    }
    case "accordion": {
      const cls = ["gs-accordion", extraClasses].filter(Boolean).join(" ");
      return `<div${idAttr}${dataAttr} class="${escapeHtml(cls)}">${renderChildren()}</div>`;
    }
    case "accordion-item": {
      const cls = ["gs-accordion-item", extraClasses].filter(Boolean).join(" ");
      const panelId = `gs-acc-${fnv1aHex(node.id)}`;
      return `<div${idAttr}${dataAttr} class="${escapeHtml(cls)}"><button type="button" class="gs-accordion-trigger" data-gs-accordion-trigger="" aria-controls="${panelId}" aria-expanded="false"><span>${escapeHtml(
        String(props.title ?? "Item"),
      )}</span></button><div id="${panelId}" class="gs-accordion-panel" data-gs-accordion-panel="" hidden><p style="margin:0">${escapeHtml(
        String(props.text ?? ""),
      )}</p>${renderChildren()}</div></div>`;
    }
    case "video": {
      const videoId = typeof props.videoId === "string" ? props.videoId : "";
      const uploaded = videoId ? ctx.images.get(videoId) : undefined;
      if (uploaded) {
        const clsAttr = extraClasses ? ` class="${escapeHtml(extraClasses)}"` : "";
        return `<video${idAttr}${dataAttr}${clsAttr} src="${escapeHtml(uploaded.src)}" controls playsinline style="width:100%;border-radius:var(--s-radius);max-height:520px"></video>`;
      }
      return typeof props.url === "string"
        ? renderVideoEmbedHtml(props.url, String(props.title ?? "Video"))
        : "";
    }
    case "html": {
      const cleaned = sanitizeHtml(String(props.html ?? ""));
      const clsAttr = extraClasses ? ` class="${escapeHtml(extraClasses)}"` : "";
      return `<div${idAttr}${dataAttr}${clsAttr}>${cleaned.html}</div>`;
    }
    case "divider":
      return `<hr${idAttr}${dataAttr}${extraClasses ? ` class="${escapeHtml(extraClasses)}"` : ""}>`;
    case "spacer":
      return `<div${idAttr}${dataAttr}${extraClasses ? ` class="${escapeHtml(extraClasses)}"` : ""} style="height:${Math.max(
        0,
        Math.min(400, Number(props.height ?? 32) || 32),
      )}px"></div>`;
    case "image": {
      const id = typeof props.imageId === "string" ? props.imageId : "";
      const img = id ? ctx.images.get(id) : undefined;
      if (!img) return "";
      const clsAttr = extraClasses ? ` class="${escapeHtml(extraClasses)}"` : "";
      return `<img${idAttr}${dataAttr}${clsAttr} src="${escapeHtml(img.src)}"${imageHints(img)} alt="${escapeHtml(
        String(props.alt ?? img.alt ?? ""),
      )}">`;
    }
    case "smart":
      return renderSmartBlockHtml(
        node.id,
        String(props.kind ?? "text"),
        props,
        ctx,
        extraClasses,
        node.attrs?.id,
      );
    default:
      return renderChildren();
  }
}

export function buildSiteRuntimeScript(): string {
  return `(function(){
"use strict";
var registry=Object.create(null);
var root=document.querySelector(".gs-root");
var rawPlugins=root&&root.getAttribute("data-gs-plugins")?root.getAttribute("data-gs-plugins"):"";
var active=rawPlugins?rawPlugins.split(",").map(function(s){return s.trim();}).filter(Boolean):[];
var pagePath=(root&&root.getAttribute("data-gs-page"))||window.location.pathname||"/";
function hasPlugin(id){return active.indexOf(id)!==-1;}
function initPlugin(id,handler){
if(!handler||typeof handler.init!=="function")return;
try{handler.init({root:root,active:active,pagePath:pagePath,has:hasPlugin});}catch(_e){}
}
var api={
version:1,
active:active,
pagePath:pagePath,
registry:registry,
has:hasPlugin,
register:function(id,handler){
registry[id]=handler;
if(document.readyState!=="loading"){initPlugin(id,handler);}
}
};
window.GetOnPlugins=api;
api.register("contact",{
init:function(ctx){
var forms=document.querySelectorAll("form[data-gs-form]");
for(var i=0;i<forms.length;i+=1){
(function(form){
var kind=form.getAttribute("data-gs-kind")||"contact";
if(kind==="subscribe"){if(!ctx.has("subscribe"))return;}else{if(!ctx.has("contact"))return;}
var formId=form.getAttribute("data-gs-form")||"";
if(!formId)return;
var tokenInput=form.querySelector('input[name="_t"]');
var statusEl=form.querySelector(".gs-form-status");
var btn=form.querySelector('button[type="submit"]');
var okMsg=form.getAttribute("data-gs-success")||(kind==="subscribe"?"You're subscribed! Thanks for joining.":"Thank you! Your message has been sent.");
function setStatus(msg,isErr){
if(!statusEl)return;
statusEl.textContent=msg||"";
statusEl.setAttribute("data-state",isErr?"error":"ok");
}
function fetchToken(){
return fetch("/_forms/"+encodeURIComponent(formId)+"/token",{credentials:"same-origin",cache:"no-store"})
.then(function(r){return r.ok?r.json():null;})
.then(function(d){
if(d&&d.ok&&typeof d.token==="string"&&tokenInput){tokenInput.value=d.token;return d.token;}
return "";
})
.catch(function(){return "";});
}
fetchToken();
form.addEventListener("submit",function(ev){
ev.preventDefault();
if(btn&&btn.disabled)return;
setStatus("Sending...",false);
if(btn){btn.disabled=true;btn.setAttribute("aria-busy","true");}
var ready=tokenInput&&tokenInput.value?Promise.resolve(tokenInput.value):fetchToken();
ready.then(function(){
var body=new URLSearchParams(new FormData(form));
return fetch(form.getAttribute("action")||"/_forms/"+encodeURIComponent(formId),{
method:"POST",
credentials:"same-origin",
headers:{"Content-Type":"application/x-www-form-urlencoded"},
body:body.toString()
});
}).then(function(res){
if(res.ok){
form.reset();
fetchToken();
setStatus(okMsg,false);
return;
}
if(res.status===429){
setStatus("Too many submissions right now. Please try again in a few minutes.",true);
return;
}
if(res.status===400){
setStatus("Please check all required fields and try again.",true);
return;
}
if(res.status===503||res.status===404){
setStatus("Form is temporarily unavailable. Please try again soon.",true);
return;
}
setStatus("Could not submit right now. Please try again shortly.",true);
}).catch(function(){
setStatus("Network error while submitting. Please try again.",true);
}).finally(function(){
if(btn){btn.disabled=false;btn.removeAttribute("aria-busy");}
});
});
})(forms[i]);
}
}
});
api.register("ui",{
init:function(){
var toggles=document.querySelectorAll(".gs-nav-toggle");
for(var i=0;i<toggles.length;i+=1){
(function(btn){
btn.addEventListener("click",function(){
var header=btn.closest(".gs-header");
var nav=header?header.querySelector(".gs-nav"):null;
if(!nav)return;
var open=nav.getAttribute("data-open")==="true";
nav.setAttribute("data-open",open?"false":"true");
btn.setAttribute("aria-expanded",open?"false":"true");
});
})(toggles[i]);
}
var accButtons=document.querySelectorAll("[data-gs-accordion-trigger]");
for(var j=0;j<accButtons.length;j+=1){
(function(btn){
btn.addEventListener("click",function(){
var item=btn.closest(".gs-accordion-item");
var panel=item?item.querySelector("[data-gs-accordion-panel]"):null;
if(!panel)return;
var expanded=btn.getAttribute("aria-expanded")==="true";
btn.setAttribute("aria-expanded",expanded?"false":"true");
if(expanded){panel.setAttribute("hidden","");}else{panel.removeAttribute("hidden");}
});
})(accButtons[j]);
}
var tabRoots=document.querySelectorAll("[data-gs-tabs]");
for(var t=0;t<tabRoots.length;t+=1){
(function(wrap){
var btns=wrap.querySelectorAll("[data-gs-tab]");
var panels=wrap.querySelectorAll("[data-gs-tab-panel]");
for(var k=0;k<btns.length;k+=1){
(function(btn){
btn.addEventListener("click",function(){
var target=btn.getAttribute("data-gs-tab");
for(var b=0;b<btns.length;b+=1){
var isSel=btns[b].getAttribute("data-gs-tab")===target;
btns[b].setAttribute("aria-selected",isSel?"true":"false");
if(isSel){btns[b].classList.add("is-active");}else{btns[b].classList.remove("is-active");}
}
for(var p=0;p<panels.length;p+=1){
if(panels[p].getAttribute("data-gs-tab-panel")===target){panels[p].removeAttribute("hidden");}else{panels[p].setAttribute("hidden","");}
}
});
})(btns[k]);
}
})(tabRoots[t]);
}
var billRoots=document.querySelectorAll("[data-gs-billing]");
for(var b=0;b<billRoots.length;b+=1){
(function(wrap){
var btns=wrap.querySelectorAll("[data-gs-billing-btn]");
var prices=wrap.querySelectorAll("[data-gs-price-monthly]");
for(var k=0;k<btns.length;k+=1){
(function(btn){
btn.addEventListener("click",function(){
var mode=btn.getAttribute("data-gs-billing-btn");
for(var x=0;x<btns.length;x+=1){
var on=btns[x]===btn;
btns[x].setAttribute("aria-pressed",on?"true":"false");
if(on){btns[x].classList.add("is-active");}else{btns[x].classList.remove("is-active");}
}
for(var y=0;y<prices.length;y+=1){
var val=mode==="annual"?prices[y].getAttribute("data-gs-price-annual"):prices[y].getAttribute("data-gs-price-monthly");
if(val)prices[y].textContent=val;
}
});
})(btns[k]);
}
})(billRoots[b]);
}
var expBtns=document.querySelectorAll("[data-gs-expand-trigger]");
for(var e=0;e<expBtns.length;e+=1){
(function(btn){
btn.addEventListener("click",function(){
var card=btn.closest(".gs-card");
var panel=card?card.querySelector("[data-gs-expand-panel]"):null;
if(!panel)return;
var expanded=btn.getAttribute("aria-expanded")==="true";
btn.setAttribute("aria-expanded",expanded?"false":"true");
btn.textContent=expanded?"Treatment details":"Hide details";
if(expanded){panel.setAttribute("hidden","");}else{panel.removeAttribute("hidden");}
});
})(expBtns[e]);
}
var ranges=document.querySelectorAll("[data-gs-ba-range]");
for(var r=0;r<ranges.length;r+=1){
(function(inp){
inp.addEventListener("input",function(){
var box=inp.closest(".gs-ba-compare");
var after=box?box.querySelector("[data-gs-ba-after]"):null;
if(after)after.style.opacity=String(Math.max(0.35,Math.min(1,Number(inp.value)/100)));
});
})(ranges[r]);
}
var nls=document.querySelectorAll("[data-gs-newsletter]");
for(var n=0;n<nls.length;n+=1){
(function(form){
form.addEventListener("submit",function(ev){
ev.preventDefault();
var statusEl=form.querySelector(".gs-form-status");
if(statusEl){
statusEl.textContent="Subscriptions are not enabled for this site yet.";
statusEl.setAttribute("data-state","error");
}
});
})(nls[n]);
}
}
});
api.register("showcase",{
init:function(){
var wraps=document.querySelectorAll("[data-gs-showcase]");
for(var i=0;i<wraps.length;i+=1){
(function(wrap){
var filterBtns=wrap.querySelectorAll("[data-gs-sc-filter]");
var itemEls=wrap.querySelectorAll("[data-gs-part^='item-'],[data-gs-sc-spot-btn]");
var spotBtns=wrap.querySelectorAll("[data-gs-sc-spot-btn]");
var spotPanels=wrap.querySelectorAll("[data-gs-sc-spot-panel]");
function activateSpot(idxStr){
for(var sb=0;sb<spotBtns.length;sb+=1){
var isMatch=spotBtns[sb].getAttribute("data-gs-sc-spot-btn")===idxStr;
spotBtns[sb].setAttribute("aria-selected",isMatch?"true":"false");
if(isMatch){spotBtns[sb].classList.add("is-active");}else{spotBtns[sb].classList.remove("is-active");}
}
for(var sp=0;sp<spotPanels.length;sp+=1){
if(spotPanels[sp].getAttribute("data-gs-sc-spot-panel")===idxStr){spotPanels[sp].removeAttribute("hidden");}else{spotPanels[sp].setAttribute("hidden","");}
}
}
for(var f=0;f<filterBtns.length;f+=1){
(function(btn){
btn.addEventListener("click",function(){
var cat=btn.getAttribute("data-gs-sc-filter")||"All";
for(var x=0;x<filterBtns.length;x+=1){
var on=filterBtns[x]===btn;
filterBtns[x].setAttribute("aria-selected",on?"true":"false");
if(on){filterBtns[x].classList.add("is-active");}else{filterBtns[x].classList.remove("is-active");}
}
var firstVisibleSpot=null;
for(var k=0;k<itemEls.length;k+=1){
var itemCat=itemEls[k].getAttribute("data-gs-category")||"";
var show=cat==="All"||itemCat===cat;
if(show){
itemEls[k].removeAttribute("hidden");
if(firstVisibleSpot===null&&itemEls[k].hasAttribute("data-gs-sc-spot-btn")){
firstVisibleSpot=itemEls[k].getAttribute("data-gs-sc-spot-btn");
}
}else{
itemEls[k].setAttribute("hidden","");
}
}
if(firstVisibleSpot!==null){activateSpot(firstVisibleSpot);}
});
})(filterBtns[f]);
}
for(var b=0;b<spotBtns.length;b+=1){
(function(btn){
btn.addEventListener("click",function(){
var idxStr=btn.getAttribute("data-gs-sc-spot-btn");
if(idxStr!==null)activateSpot(idxStr);
});
})(spotBtns[b]);
}
var prevBtn=wrap.querySelector("[data-gs-sc-prev]");
var nextBtn=wrap.querySelector("[data-gs-sc-next]");
var track=wrap.querySelector("[data-gs-sc-track]");
function stepTrack(dir){
if(!track)return;
var dist=Math.max(280,Math.round(track.clientWidth*0.78))*dir;
if(typeof track.scrollBy==="function"){track.scrollBy({left:dist,behavior:"smooth"});}else{track.scrollLeft+=dist;}
}
if(prevBtn)prevBtn.addEventListener("click",function(){stepTrack(-1);});
if(nextBtn)nextBtn.addEventListener("click",function(){stepTrack(1);});
var expandBtns=wrap.querySelectorAll("[data-gs-sc-expand]");
for(var e=0;e<expandBtns.length;e+=1){
(function(btn){
btn.addEventListener("click",function(){
var box=btn.closest(".gs-sc-details-wrap");
var panel=box?box.querySelector("[data-gs-sc-details]"):null;
if(!panel)return;
var open=btn.getAttribute("aria-expanded")==="true";
btn.setAttribute("aria-expanded",open?"false":"true");
btn.textContent=open?"Details":"Hide details";
if(open){panel.setAttribute("hidden","");}else{panel.removeAttribute("hidden");}
});
})(expandBtns[e]);
}
})(wraps[i]);
}
}
});
api.register("analytics",{
init:function(ctx){
if(!ctx.has("analytics"))return;
if(navigator.doNotTrack==="1")return;
var referrerHost="";
try{
if(document.referrer){
var refUrl=new URL(document.referrer);
if(refUrl.hostname&&refUrl.hostname!==window.location.hostname){referrerHost=refUrl.hostname.slice(0,120);}
}
}catch(_e){}
var utmSource="";
try{
if(window.location.search&&typeof URLSearchParams==="function"){
var sp=new URLSearchParams(window.location.search);
var us=sp.get("utm_source");
if(us){utmSource=us.trim().slice(0,80);}
}
}catch(_e){}
var bodyObj={path:ctx.pagePath};
if(referrerHost)bodyObj.referrerHost=referrerHost;
if(utmSource)bodyObj.utmSource=utmSource;
var payload=JSON.stringify(bodyObj);
var sent=false;
try{
if(typeof navigator.sendBeacon==="function"){
sent=navigator.sendBeacon("/_gs/stats",new Blob([payload],{type:"application/json"}));
}
}catch(_e){}
if(!sent&&typeof fetch==="function"){
fetch("/_gs/stats",{method:"POST",keepalive:true,credentials:"same-origin",headers:{"Content-Type":"application/json"},body:payload}).catch(function(){});
}
}
});
api.register("ga",{
init:function(ctx){
var el=ctx&&ctx.root?ctx.root:document.querySelector(".gs-root");
var gaId=el?(el.getAttribute("data-gs-ga")||"").trim().toUpperCase():"";
if(!/^G-[A-Z0-9]{4,20}$/.test(gaId))return;
var consent=el&&el.getAttribute("data-gs-ga-consent")==="all"?"all":"ask";
var booted=false;
function start(){
if(booted)return;
booted=true;
window.dataLayer=window.dataLayer||[];
if(typeof window.gtag!=="function"){
window.gtag=function(){window.dataLayer.push(arguments);};
}
window.gtag("js",new Date());
window.gtag("config",gaId);
var expected="https://www.googletagmanager.com/gtag/js?id="+encodeURIComponent(gaId);
if(!document.querySelector('script[src="'+expected+'"]')){
var s=document.createElement("script");
s.async=true;
s.src=expected;
(document.head||document.documentElement).appendChild(s);
}
}
if(consent==="all"){start();return;}
var saved="";
try{saved=window.localStorage?window.localStorage.getItem("gs_ga_consent")||"":"";}catch(_e){}
if(saved==="yes"){start();return;}
if(saved==="no")return;
if(document.querySelector(".gs-ga-banner"))return;
var banner=document.createElement("aside");
banner.className="gs-ga-banner";
banner.setAttribute("role","dialog");
banner.setAttribute("aria-label","Analytics cookies");
var msg=document.createElement("p");
msg.textContent="We use analytics cookies to measure traffic and improve this site.";
var actions=document.createElement("div");
actions.className="gs-ga-actions";
var acceptBtn=document.createElement("button");
acceptBtn.type="button";
acceptBtn.className="gs-ga-btn gs-ga-btn--primary";
acceptBtn.textContent="Accept analytics";
var declineBtn=document.createElement("button");
declineBtn.type="button";
declineBtn.className="gs-ga-btn";
declineBtn.textContent="Decline";
acceptBtn.addEventListener("click",function(){
try{if(window.localStorage)window.localStorage.setItem("gs_ga_consent","yes");}catch(_e){}
if(banner.parentNode)banner.parentNode.removeChild(banner);
start();
});
declineBtn.addEventListener("click",function(){
try{if(window.localStorage)window.localStorage.setItem("gs_ga_consent","no");}catch(_e){}
if(banner.parentNode)banner.parentNode.removeChild(banner);
});
actions.appendChild(acceptBtn);
actions.appendChild(declineBtn);
banner.appendChild(msg);
banner.appendChild(actions);
(document.body||el).appendChild(banner);
}
});
function bootAll(){
var keys=Object.keys(registry);
for(var i=0;i<keys.length;i+=1){initPlugin(keys[i],registry[keys[i]]);}
}
api.register("sandbox",{
init:function(ctx){
var frames=document.querySelectorAll("iframe[data-gs-plugin-frame]");
if(!frames||!frames.length)return;
var instances=Object.create(null);
function makeToken(){
if(window.crypto&&typeof window.crypto.getRandomValues==="function"){
var arr=new Uint32Array(4);
window.crypto.getRandomValues(arr);
return arr[0].toString(16)+arr[1].toString(16)+arr[2].toString(16)+arr[3].toString(16);
}
return Math.random().toString(36).slice(2)+Date.now().toString(36);
}
function parseConfig(raw){
if(!raw)return Object.create(null);
try{
var parsed=JSON.parse(raw);
return parsed&&typeof parsed==="object"?parsed:Object.create(null);
}catch(_e){return Object.create(null);}
}
function sendInit(rec){
try{
if(rec.frame&&rec.frame.contentWindow){
rec.frame.contentWindow.postMessage({
type:"gs:plugin:init",
token:rec.token,
pluginId:rec.pluginId,
instanceId:rec.instanceId,
pagePath:ctx.pagePath,
config:rec.config
},"*");
}
}catch(_e){}
}
for(var i=0;i<frames.length;i+=1){
(function(frame){
var pluginId=frame.getAttribute("data-gs-plugin-id")||"";
var instanceId=frame.getAttribute("data-gs-plugin-instance")||"";
if(!pluginId||!instanceId)return;
var rec={
frame:frame,
pluginId:pluginId,
instanceId:instanceId,
token:makeToken(),
allowResize:frame.getAttribute("data-gs-plugin-resize")==="1",
allowNavigate:frame.getAttribute("data-gs-plugin-navigate")==="1",
config:parseConfig(frame.getAttribute("data-gs-plugin-config"))
};
instances[instanceId]=rec;
frame.addEventListener("load",function(){sendInit(rec);});
sendInit(rec);
})(frames[i]);
}
window.addEventListener("message",function(ev){
if(ev.origin!=="null")return;
var d=ev.data;
if(!d||typeof d!=="object")return;
var instanceId=typeof d.instanceId==="string"?d.instanceId:"";
var rec=instanceId?instances[instanceId]:null;
if(!rec||!rec.frame||ev.source!==rec.frame.contentWindow)return;
if(d.type==="gs:plugin:ready"){
if(d.pluginId!==rec.pluginId)return;
sendInit(rec);
return;
}
if(typeof d.token!=="string"||d.token!==rec.token)return;
if(d.type==="gs:plugin:resize"){
if(!rec.allowResize||typeof d.height!=="number"||!isFinite(d.height))return;
var clamped=Math.max(48,Math.min(2400,Math.round(d.height)));
rec.frame.style.height=clamped+"px";
return;
}
if(d.type==="gs:plugin:navigate"){
if(!rec.allowNavigate||typeof d.url!=="string")return;
try{
var parsed=new URL(d.url,window.location.origin);
if(parsed.protocol!=="https:"&&parsed.protocol!=="http:")return;
window.location.assign(parsed.toString());
}catch(_e){}
return;
}
if(d.type==="gs:plugin:event"){
try{
var target=rec.frame.parentElement||document;
target.dispatchEvent(new CustomEvent("geton:plugin",{
bubbles:true,
detail:{
pluginId:rec.pluginId,
instanceId:rec.instanceId,
name:typeof d.name==="string"?d.name.slice(0,64):"",
detail:d.detail===undefined?null:d.detail
}
}));
}catch(_e){}
}
});
}
});
if(document.readyState==="loading"){
document.addEventListener("DOMContentLoaded",bootAll,{once:true});
}else{
bootAll();
}
})();`;
}

function extractVerificationContent(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const metaMatch = /content\s*=\s*["']([^"']+)["']/i.exec(trimmed);
  const token = (metaMatch ? metaMatch[1] : trimmed) ?? "";
  return token.replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 128);
}

function titleContainsSiteName(title: string, siteName: string): boolean {
  const cleanTitle = title.trim();
  const cleanSite = siteName.trim();
  if (!cleanTitle || !cleanSite) return false;
  const escaped = cleanSite.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?:$|[^\\p{L}\\p{N}])`, "iu");
  return pattern.test(cleanTitle);
}

function formatDocumentTitle(
  page: PublishPage,
  settings: SiteSettings,
  pagePath: string,
): string {
  const siteName = (settings.seo?.title || settings.businessName).trim();
  const explicitSeoTitle = (page.seoTitle ?? "").trim();
  const rawPage = (
    explicitSeoTitle ||
    (pagePath === "/" && settings.seo?.title ? settings.seo.title : page.title) ||
    siteName
  ).trim();
  if (
    pagePath === "/" &&
    !explicitSeoTitle &&
    (rawPage === siteName ||
      rawPage.toLowerCase() === "home" ||
      rawPage.toLowerCase() === "homepage")
  ) {
    return siteName;
  }
  const fmt = settings.seo?.titleFormat?.trim();
  if (!fmt) {
    if (pagePath === "/" && (rawPage.toLowerCase() === "home" || rawPage === siteName)) {
      return siteName;
    }
    return rawPage;
  }
  if (siteName && titleContainsSiteName(rawPage, siteName)) {
    return rawPage;
  }
  const replaced = fmt
    .replaceAll("{page}", rawPage)
    .replaceAll("{site}", siteName)
    .trim();
  return replaced || rawPage;
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function collectFaqItemsFromPage(page: PublishPage): Array<{ question: string; answer: string }> {
  const out: Array<{ question: string; answer: string }> = [];
  const pushItems = (items: unknown) => {
    if (!Array.isArray(items)) return;
    for (const item of items) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const q = String(rec.question ?? rec.title ?? rec.name ?? "").trim();
      const a = String(rec.answer ?? rec.text ?? "").trim();
      if (q && a) out.push({ question: q, answer: a });
    }
  };
  if (isPageContentV5(page.blocks)) {
    const walk = (node: ContentNode) => {
      if (node.type === "smart" && node.props?.kind === "faq") {
        pushItems(node.props.items);
      } else if (node.type === "accordion" && Array.isArray(node.children)) {
        for (const child of node.children) {
          if (child.type === "accordion-item") {
            const q = String(child.props?.title ?? "").trim();
            const a = String(child.props?.text ?? "").trim();
            if (q && a) out.push({ question: q, answer: a });
          }
        }
      }
      if (Array.isArray(node.children)) {
        for (const child of node.children) walk(child);
      }
    };
    walk(page.blocks.root);
  } else {
    for (const blk of collectContentBlocks(page.blocks)) {
      if (blk.type === "faq") {
        pushItems(blk.props?.items);
      }
    }
  }
  return out.slice(0, 20);
}

function collectPageImageIds(page: PublishPage): string[] {
  const seen = new Set<string>();
  const addId = (val: unknown) => {
    if (typeof val === "string" && val.trim()) seen.add(val.trim());
  };
  const walkObj = (val: unknown): void => {
    if (Array.isArray(val)) {
      for (const item of val) walkObj(item);
      return;
    }
    if (!val || typeof val !== "object") return;
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (k === "imageId" || k === "photoId" || k === "beforeId" || k === "afterId") {
        addId(v);
      } else if (k === "imageIds" && Array.isArray(v)) {
        for (const id of v) addId(id);
      } else {
        walkObj(v);
      }
    }
  };
  walkObj(page.blocks);
  return Array.from(seen);
}

function schemaOrgTypeForBusiness(
  businessType: string | null | undefined,
  hasLocalDetails: boolean,
): string {
  const norm = (businessType ?? "").trim().toLowerCase().replace(/[\s_-]+/g, " ");
  if (norm) {
    if (norm.includes("bakery") || norm.includes("pastry")) return "Bakery";
    if (norm.includes("cafe") || norm.includes("coffee")) return "CafeOrCoffeeShop";
    if (norm.includes("restaurant") || norm.includes("bistro") || norm.includes("diner") || norm.includes("food")) return "Restaurant";
    if (/\b(bar|pub|brewery)\b/.test(norm)) return "BarOrPub";
    if (/\b(personal portfolio|freelancer)\b/.test(norm)) return "Person";
    if (norm.includes("salon") || norm.includes("beauty")) return "BeautySalon";
    if (norm.includes("hair") || norm.includes("barber")) return "HairSalon";
    if (norm.includes("spa")) return "DaySpa";
    if (norm.includes("law") || norm.includes("legal") || norm.includes("attorney")) return "LegalService";
    if (norm.includes("account") || norm.includes("tax") || norm.includes("bookkeep")) return "AccountingService";
    if (norm.includes("dent")) return "Dentist";
    if (norm.includes("clinic") || norm.includes("medical") || norm.includes("health")) return "MedicalClinic";
    if (norm.includes("vet")) return "VeterinaryCare";
    if (norm.includes("gym") || norm.includes("fitness") || norm.includes("yoga")) return "ExerciseGym";
    if (norm.includes("real estate") || norm.includes("realtor") || norm.includes("property")) return "RealEstateAgent";
    if (norm.includes("auto") || norm.includes("mechanic") || norm.includes("garage")) return "AutoRepair";
    if (norm.includes("hotel") || norm.includes("inn") || norm.includes("lodg")) return "Hotel";
    if (norm.includes("shop") || norm.includes("store") || norm.includes("retail") || norm.includes("boutique")) return "Store";
    if (norm.includes("consult") || norm.includes("agency") || norm.includes("studio") || norm.includes("design")) return "ProfessionalService";
  }
  return hasLocalDetails ? "LocalBusiness" : "Organization";
}

function buildJsonLd(input: {
  settings: SiteSettings;
  page: PublishPage;
  pagePath: string;
  canonical: string;
  siteOrigin: string;
  logoAbsoluteUrl: string | null;
  ogImageUrl: string | null;
}): string | null {
  const graph: Array<Record<string, unknown>> = [];
  const siteName = (input.settings.seo?.title || input.settings.businessName).trim();
  const desc = (
    input.page.seoDescription ||
    input.page.description ||
    input.settings.seo?.description ||
    input.settings.tagline ||
    ""
  ).trim();

  if (input.pagePath === "/") {
    const website: Record<string, unknown> = {
      "@type": "WebSite",
      name: siteName,
      url: input.siteOrigin,
    };
    if (desc) website.description = desc;
    graph.push(website);

    const addr = input.settings.addressParts;
    const postalAddress: Record<string, string> = { "@type": "PostalAddress" };
    if (addr?.street?.trim()) postalAddress.streetAddress = addr.street.trim();
    if (addr?.city?.trim()) postalAddress.addressLocality = addr.city.trim();
    if (addr?.region?.trim()) postalAddress.addressRegion = addr.region.trim();
    if (addr?.postal?.trim()) postalAddress.postalCode = addr.postal.trim();
    if (addr?.country?.trim()) postalAddress.addressCountry = addr.country.trim();
    const hasAddressParts = Object.keys(postalAddress).length > 1;

    const orgType = schemaOrgTypeForBusiness(
      input.settings.businessType,
      Boolean(input.settings.address || hasAddressParts || input.settings.phone),
    );
    const org: Record<string, unknown> = {
      "@type": orgType,
      name: input.settings.businessName,
      url: input.siteOrigin,
    };
    if (desc) org.description = desc;
    if (input.logoAbsoluteUrl) org.logo = input.logoAbsoluteUrl;
    if (input.ogImageUrl) org.image = input.ogImageUrl;
    if (input.settings.phone) org.telephone = input.settings.phone;
    if (input.settings.email) org.email = input.settings.email;
    if (hasAddressParts) {
      org.address = postalAddress;
    } else if (input.settings.address) {
      org.address = input.settings.address;
    }
    const sameAs = (input.settings.socialLinks ?? [])
      .map((s) => s.url?.trim())
      .filter((u): u is string => Boolean(u && /^https?:\/\//i.test(u)));
    if (sameAs.length > 0) org.sameAs = sameAs;
    graph.push(org);
  }

  if(input.pagePath!=="/" && !input.page.noindex){
    graph.push({"@type":"BreadcrumbList",itemListElement:[
      {"@type":"ListItem",position:1,name:siteName,item:`${input.siteOrigin}/`},
      {"@type":"ListItem",position:2,name:input.page.title,item:input.canonical}
    ]});
  }
  const faqItems = collectFaqItemsFromPage(input.page);
  if (faqItems.length > 0) {
    graph.push({
      "@type": "FAQPage",
      url: input.canonical,
      mainEntity: faqItems.map((item) => ({
        "@type": "Question",
        name: item.question,
        acceptedAnswer: {
          "@type": "Answer",
          text: item.answer,
        },
      })),
    });
  }

  if (graph.length === 0) return null;
  const payload = JSON.stringify({
    "@context": "https://schema.org",
    "@graph": graph,
  })
    .replaceAll("</", "<\\/")
    .replaceAll("<", "\\u003c");
  return `<script type="application/ld+json">${payload}</script>`;
}

export function renderHtml(input: {
  settings: SiteSettings;
  page: PublishPage;
  canonical: string;
  css?: string;
  scriptSrc?: string | null;
  activePlugins?: string[];
  thirdPartyPlugins?: NormalizedSandboxPlugin[];
  nav: Array<{ label: string; href: string; pageId?: string }>;
  images: Map<string, PublishedImage>;
  logoUrl: string | null;
  ogImageUrl: string | null;
  contactEnabled?: boolean;
  pagePath: string;
  collectedForms?: ContactFormConfig[];
}): string {
  let css = input.css ?? readRendererCss();
  const rawTitle = formatDocumentTitle(input.page, input.settings, input.pagePath);
  const title = escapeHtml(rawTitle);
  const rawDesc =
    input.page.seoDescription ||
    input.page.description ||
    input.settings.seo?.description ||
    input.settings.tagline ||
    input.settings.businessName;
  const desc = escapeHtml(rawDesc);
  const navHtml = input.nav
    .map((item) => `<a href="${escapeHtml(item.href)}">${escapeHtml(item.label)}</a>`)
    .join("");
  const pageHrefById = new Map<string, string>();
  for (const item of input.nav) {
    if (item.pageId) pageHrefById.set(item.pageId, item.href);
  }

  const activePlugins = [
    ...(input.activePlugins ?? []),
    ...(input.contactEnabled && !(input.activePlugins ?? []).includes("contact") ? ["contact"] : []),
  ];
  const thirdPartyPluginById = new Map<string, NormalizedSandboxPlugin>();
  for (const plugin of input.thirdPartyPlugins ?? []) {
    thirdPartyPluginById.set(plugin.id, plugin);
  }
  const ctx: RenderHtmlContext = {
    settings: input.settings,
    images: input.images,
    pageHrefById,
    contactEnabled: Boolean(input.contactEnabled || activePlugins.includes("contact")),
    subscribeEnabled: activePlugins.includes("subscribe"),
    showcaseEnabled: activePlugins.includes("showcase"),
    pagePath: input.pagePath,
    collectedForms: input.collectedForms ?? [],
    thirdPartyPluginById,
    mountedThirdPartyPlugins: new Set<string>(),
    pluginInstanceSeq: 0,
    contactAnchorAdded: false,
  };

  let blocksHtml = "";
  if (isPageContentV5(input.page.blocks)) {
    const compiled = compileStyles(input.page.blocks.root, { customCss: input.page.blocks.css });
    if (compiled.css) {
      css = `${css}\n${compiled.css}`;
    }
    blocksHtml = renderV5NodeHtml(input.page.blocks.root, ctx, compiled.classes);
  } else {
    const flatBlocks = collectContentBlocks(input.page.blocks);
    blocksHtml = flatBlocks
      .map((blk) => renderSmartBlockHtml(blk.id, blk.type, blk.props, ctx))
      .join("\n");
  }

  const autoInlinePluginsHtml: string[] = [];
  const overlayPluginsHtml: string[] = [];
  for (const plugin of input.thirdPartyPlugins ?? []) {
    if (ctx.mountedThirdPartyPlugins.has(plugin.id)) continue;
    const html = renderPluginBlockHtml(`auto_${plugin.id}`, { pluginId: plugin.id, placement: plugin.placement }, ctx);
    if (!html) continue;
    if (plugin.placement === "floating" || plugin.placement === "headless") {
      overlayPluginsHtml.push(html);
    } else {
      autoInlinePluginsHtml.push(html);
    }
  }

  const footerMetaParts: string[] = [];
  if (input.settings.tagline) {
    footerMetaParts.push(`<p style="margin:0 0 8px;opacity:.8">${escapeHtml(input.settings.tagline)}</p>`);
  }
  if (input.settings.phone) footerMetaParts.push(`<p style="margin:0 0 4px">${escapeHtml(input.settings.phone)}</p>`);
  if (input.settings.email) footerMetaParts.push(`<p style="margin:0 0 4px">${escapeHtml(input.settings.email)}</p>`);
  if (input.settings.address) footerMetaParts.push(`<p style="margin:0 0 4px">${escapeHtml(input.settings.address)}</p>`);
  if (input.settings.hours) footerMetaParts.push(`<p style="margin:0 0 4px">${escapeHtml(input.settings.hours)}</p>`);
  const validSocials = (input.settings.socialLinks ?? [])
    .map((s) => ({ ...s, href: sanitizeHref(s.url) }))
    .filter((s) => Boolean(s.href));
  const footerSocialsHtml =
    validSocials.length > 0
      ? `<div style="display:flex;gap:12px;margin-top:8px;flex-wrap:wrap">${validSocials
          .map(
            (s) =>
              `<a href="${escapeHtml(s.href)}" rel="noopener noreferrer">${escapeHtml(s.network || "Website")}</a>`,
          )
          .join("")}</div>`
      : "";

  const scriptTag = input.scriptSrc
    ? `\n<script src="${escapeHtml(input.scriptSrc)}" defer></script>`
    : "";

  const rawGaId = input.settings.ga?.enabled ? (input.settings.ga.measurementId ?? "").trim().toUpperCase() : "";
  const validGaId = /^G-[A-Z0-9]{4,20}$/.test(rawGaId) ? rawGaId : "";
  const gaConsent = input.settings.ga?.consent === "all" ? "all" : "ask";
  const gaHeadTag =
    validGaId && gaConsent === "all"
      ? `\n<script async src="https://www.googletagmanager.com/gtag/js?id=${escapeHtml(validGaId)}"></script>`
      : "";
  const gaAttrs = validGaId
    ? ` data-gs-ga="${escapeHtml(validGaId)}" data-gs-ga-consent="${gaConsent}"`
    : "";

  const gscToken = extractVerificationContent(input.settings.verification?.gscTag);
  const bingToken = extractVerificationContent(input.settings.verification?.bing);
  const verificationMeta = [
    gscToken ? `<meta name="google-site-verification" content="${escapeHtml(gscToken)}">` : "",
    bingToken ? `<meta name="msvalidate.01" content="${escapeHtml(bingToken)}">` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const twitterRaw = input.settings.seo?.twitterHandle?.trim() ?? "";
  const twitterHandle = twitterRaw ? (twitterRaw.startsWith("@") ? twitterRaw : `@${twitterRaw}`) : "";
  const canonicalOrigin = (() => {
    try {
      return new URL(input.canonical).origin;
    } catch {
      return "";
    }
  })();
  const logoAbsUrl =
    input.logoUrl && canonicalOrigin ? `${canonicalOrigin}${input.logoUrl}` : input.logoUrl;
  const ogImage = input.ogImageUrl?.trim() || "";
  const ogMeta = [
    `<meta property="og:type" content="website">`,
    `<meta property="og:title" content="${title}">`,
    `<meta property="og:description" content="${desc}">`,
    `<meta property="og:url" content="${escapeHtml(input.canonical)}">`,
    `<meta property="og:site_name" content="${escapeHtml(input.settings.seo?.title || input.settings.businessName)}">`,
    ogImage ? `<meta property="og:image" content="${escapeHtml(ogImage)}">` : "",
    `<meta name="twitter:card" content="${ogImage ? "summary_large_image" : "summary"}">`,
    `<meta name="twitter:title" content="${title}">`,
    `<meta name="twitter:description" content="${desc}">`,
    ogImage ? `<meta name="twitter:image" content="${escapeHtml(ogImage)}">` : "",
    twitterHandle ? `<meta name="twitter:site" content="${escapeHtml(twitterHandle)}">` : "",
    input.settings.themeColor
      ? `<meta name="theme-color" content="${escapeHtml(input.settings.themeColor)}">`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
  const jsonLdTag = buildJsonLd({
    settings: input.settings,
    page: input.page,
    pagePath: input.pagePath,
    canonical: input.canonical,
    siteOrigin: canonicalOrigin || input.canonical,
    logoAbsoluteUrl: logoAbsUrl,
    ogImageUrl: ogImage || null,
  });

  const rhythm = input.settings.theme?.design?.rhythm ?? "even";
  const headerStyle = input.settings.theme?.header?.style ?? "classic";
  const presetId = input.settings.theme?.presetId;
  const fontsUrl = themeGoogleFontsUrl(input.settings.theme);
  const templateAttr = presetId ? ` data-gs-template="${escapeHtml(String(presetId))}"` : "";
  const headerPhoneHtml =
    input.settings.phone && headerStyle === "centered"
      ? `<a class="gs-header-utility" href="tel:${escapeHtml(input.settings.phone.replace(/[^+\d]/g, ""))}">${escapeHtml(input.settings.phone)}</a>`
      : "";

  return `<!doctype html>
<html lang="${escapeHtml(input.settings.locale || "en")}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<meta name="description" content="${desc}">
<link rel="canonical" href="${escapeHtml(input.canonical)}">
${ogMeta}
${verificationMeta}
${jsonLdTag ? `${jsonLdTag}\n` : ""}${fontsUrl ? `<link rel="stylesheet" href="${escapeHtml(fontsUrl)}">` : ""}
${input.page.noindex ? '<meta name="robots" content="noindex">' : ""}
<style data-gs="1">${css.replaceAll("</", "\\3c /")}</style>${gaHeadTag}${scriptTag}
</head>
<body>
<div class="gs-root" data-gs-rhythm="${escapeHtml(String(rhythm))}"${templateAttr} data-gs-plugins="${escapeHtml(activePlugins.join(","))}" data-gs-page="${escapeHtml(
    input.pagePath,
  )}"${gaAttrs} style="${cssVarsInline(input.settings.theme)}">
<header class="gs-header" data-gs-header="${escapeHtml(String(headerStyle))}"><div class="gs-container gs-header-inner"><a class="gs-brand" href="/">${
    input.logoUrl
      ? `<img src="${escapeHtml(input.logoUrl)}" alt="${escapeHtml(input.settings.businessName)}" style="height:32px;width:auto">`
      : escapeHtml(input.settings.businessName)
  }${
    input.settings.tagline
      ? `<span style="display:block;font-size:.75rem;font-weight:400;opacity:.75">${escapeHtml(
          input.settings.tagline,
        )}</span>`
      : ""
  }</a>${headerPhoneHtml}${
    navHtml
      ? `<button type="button" class="gs-nav-toggle" aria-expanded="false" aria-label="Toggle navigation">Menu</button><nav class="gs-nav" aria-label="Main navigation" data-open="false">${navHtml}</nav>`
      : ""
  }</div></header>
<main>${blocksHtml}${autoInlinePluginsHtml.join("")}</main>${overlayPluginsHtml.join("")}
<footer class="gs-footer"><div class="gs-container"><div class="gs-grid"><div><p style="font-weight:700;margin:0 0 6px">${escapeHtml(
    input.settings.businessName,
  )}</p>${footerMetaParts.join("")}${footerSocialsHtml}</div>${
    navHtml ? `<div style="display:flex;flex-direction:column;gap:6px">${navHtml}</div>` : ""
  }</div>${
    input.settings.showWatermark
      ? '<p class="gs-watermark" data-gs-protect="1">Built with Get-On</p>'
      : ""
  }</div></footer>
</div>
</body>
</html>`;
}

export function buildSite(input: BuildSiteInput): {
  files: Record<string, BuiltFile>;
  shared: Record<string, BuiltFile>;
  warnings: string[];
  totalBytes: number;
  forms: ContactFormConfig[];
  rendererVersion: number;
  cssHash: string;
  cssBytes: number;
} {
  const encoder = new TextEncoder();
  const files: Record<string, BuiltFile> = {};
  const shared: Record<string, BuiltFile> = {};
  const css = readRendererCss();
  const runtimeScript = buildSiteRuntimeScript();
  const jsHash = fnv1aHex(runtimeScript);
  const scriptPath = `assets/site-${jsHash}.js`;
  const scriptBytes = encoder.encode(runtimeScript);
  files[scriptPath] = {
    body: scriptBytes,
    contentType: "text/javascript; charset=utf-8",
    size: scriptBytes.byteLength,
  };

  const extForMime = (mime: string): string => {
    const m = mime.toLowerCase();
    if (m.includes("video/mp4") || m.includes("mp4")) return "mp4";
    if (m.includes("video/webm") || m.includes("webm")) return "webm";
    if (m.includes("video/quicktime") || m.includes("quicktime")) return "mov";
    if (m.includes("video/ogg")) return "ogv";
    if (m.includes("svg")) return "svg";
    if (m.includes("png")) return "png";
    if (m.includes("jpeg") || m.includes("jpg")) return "jpg";
    return "webp";
  };

  const imageMap = new Map<string, PublishedImage>();
  const imageByPath = new Map<string, { src: string; alt?: string }>();
  const firstRasterImageIds: string[] = [];
  for (const img of input.images ?? []) {
    const mime = img.mime || img.contentType || "image/webp";
    const ext = extForMime(mime);
    const filePath = `media/${img.id}.${ext}`;
    files[filePath] = {
      body: img.bytes,
      contentType: mime,
      size: img.bytes.byteLength,
    };
    const sources:string[]=[];
    for(const variant of img.variants??[]){
      const path=`media/${img.id}-${variant.width}w.webp`;
      files[path]={body:variant.bytes,size:variant.bytes.byteLength,contentType:"image/webp"};
      sources.push(`/${path} ${variant.width}w`);
    }
    if(sources.length && img.width)sources.push(`/${filePath} ${img.width}w`);
    const entry = { src: `/${filePath}`, alt: img.alt ?? "",width:img.width,height:img.height,srcset:sources.join(", ") };
    imageMap.set(img.id, entry);
    if (img.path) {
      const cleanPath = img.path.trim().replace(/^\/+/, "");
      if (cleanPath) {
        imageByPath.set(cleanPath, entry);
        imageByPath.set(`media/${cleanPath}`, entry);
        imageByPath.set(`api/media/${cleanPath}`, entry);
      }
    }
    if (!mime.toLowerCase().startsWith("video/")) {
      firstRasterImageIds.push(img.id);
    }
  }

  let logoUrl: string | null = null;
  if (input.settings.logo) {
    const ext = input.settings.logo.contentType.includes("png") ? "png" : "webp";
    const logoPath = `assets/logo.${ext}`;
    files[logoPath] = {
      body: input.settings.logo.bytes,
      contentType: input.settings.logo.contentType,
      size: input.settings.logo.bytes.byteLength,
    };
    logoUrl = `/${logoPath}`;
  }

  const nav = input.pages
    .filter((p) => !p.hidden && p.showInMenu !== false)
    .map((p) => ({
      label: p.title,
      href: p.slug ? `/${p.slug}` : "/",
      pageId: p.id,
    }));

  const host = input.primaryHost || `${input.subdomain || input.siteId}.${input.rootDomain || "get-on.tech"}`;
  const resolveConfiguredMedia = (configured: string) => {
    if (imageMap.has(configured)) return imageMap.get(configured);
    const noLead = configured.replace(/^\/+/, "");
    if (imageByPath.has(noLead)) return imageByPath.get(noLead);
    try {
      const parsed = new URL(configured);
      const pathname = parsed.pathname.replace(/^\/+/, "");
      if (imageByPath.has(pathname)) return imageByPath.get(pathname);
      const stripped = pathname.replace(/^(?:api\/)?media\//, "");
      if (imageByPath.has(stripped)) return imageByPath.get(stripped);
      if (imageMap.has(stripped)) return imageMap.get(stripped);
    } catch {
      // Not a URL
    }
    return undefined;
  };
  const resolveOgImageUrl = (page: PublishPage): string | null => {
    const configured = input.settings.seo?.socialImage?.trim() ?? "";
    if (configured) {
      const matched = resolveConfiguredMedia(configured);
      if (matched) return `https://${host}${matched.src}`;
      if (/^https?:\/\//i.test(configured)) return configured;
      if (configured.startsWith("/")) return `https://${host}${configured}`;
    }
    const pageImgId = collectPageImageIds(page).find((id) => firstRasterImageIds.includes(id));
    const chosenId = pageImgId ?? firstRasterImageIds[0];
    if (chosenId) {
      const entry = imageMap.get(chosenId);
      if (entry) return `https://${host}${entry.src}`;
    }
    return null;
  };

  const activePlugins = [
    ...(input.activePlugins ?? []),
    ...(input.forms?.enabled && !(input.activePlugins ?? []).includes("contact") ? ["contact"] : []),
  ];
  const contactEnabled = activePlugins.includes("contact");
  const forms: ContactFormConfig[] = [];
  const normalizedPlugins = normalizeThirdPartyPlugins(input.thirdPartyPlugins, encoder);
  Object.assign(files, normalizedPlugins.files);

  const allowIndexing = input.settings.seo?.allowIndexing !== false;
  const sitemapIncludeImages = input.settings.seo?.sitemapIncludeImages !== false;
  const sitemapUrls: string[] = [];

  for (const page of input.pages) {
    if (page.hidden) continue;
    const cleanSlug = page.slug.replace(/^\/+|\/+$/g, "");
    const outPath = cleanSlug ? `${cleanSlug}/index.html` : "index.html";
    const canonical = `https://${host}${cleanSlug ? `/${cleanSlug}` : "/"}`;
    const html = renderHtml({
      settings: input.settings,
      page,
      canonical,
      css,
      scriptSrc: `/${scriptPath}`,
      activePlugins,
      thirdPartyPlugins: normalizedPlugins.plugins,
      nav,
      images: imageMap,
      logoUrl,
      ogImageUrl: resolveOgImageUrl(page),
      contactEnabled,
      pagePath: cleanSlug ? `/${cleanSlug}` : "/",
      collectedForms: forms,
    });
    const bytes = encoder.encode(html);
    files[outPath] = {
      body: bytes,
      contentType: "text/html; charset=utf-8",
      size: bytes.byteLength,
    };

    if (allowIndexing && !page.hideFromSearch && !page.noindex) {
      const imageTags: string[] = [];
      if (sitemapIncludeImages) {
        for (const id of collectPageImageIds(page)) {
          if (!firstRasterImageIds.includes(id)) continue;
          const img = imageMap.get(id);
          if (!img) continue;
          const caption = img.alt?.trim();
          imageTags.push(
            `<image:image><image:loc>${escapeXml(`https://${host}${img.src}`)}</image:loc>${
              caption ? `<image:title>${escapeXml(caption)}</image:title>` : ""
            }</image:image>`,
          );
        }
      }
      sitemapUrls.push(
        `  <url><loc>${escapeXml(canonical)}</loc>${imageTags.join("")}</url>`,
      );
    }
  }

  const imageXmlns =
    sitemapIncludeImages && sitemapUrls.some((u) => u.includes("<image:image>"))
      ? ' xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"'
      : "";
  const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"${imageXmlns}>\n${sitemapUrls.join(
    "\n",
  )}\n</urlset>\n`;
  const sitemapBytes = encoder.encode(sitemapXml);
  files["sitemap.xml"] = {
    body: sitemapBytes,
    contentType: "application/xml; charset=utf-8",
    size: sitemapBytes.byteLength,
  };

  const robotsTxt = allowIndexing
    ? `User-agent: *\nAllow: /\n\nSitemap: https://${host}/sitemap.xml\n`
    : `User-agent: *\nDisallow: /\n`;
  const robotsBytes = encoder.encode(robotsTxt);
  files["robots.txt"] = {
    body: robotsBytes,
    contentType: "text/plain; charset=utf-8",
    size: robotsBytes.byteLength,
  };

  const rawGscFile =
    typeof input.settings.verification?.gscFile === "string"
      ? input.settings.verification.gscFile.trim()
      : "";
  if (/^google[a-z0-9_-]{4,48}\.html$/i.test(rawGscFile)) {
    const verifyBytes = encoder.encode(`google-site-verification: ${rawGscFile}`);
    files[rawGscFile] = {
      body: verifyBytes,
      contentType: "text/html; charset=utf-8",
      size: verifyBytes.byteLength,
    };
  }

  const notFoundTitle = input.settings.customNotFound?.title?.trim() || "Page not found";
  const notFoundText =
    input.settings.customNotFound?.text?.trim() ||
    "That page does not exist. It may have been moved or removed.";
  const notFoundButton = input.settings.customNotFound?.button?.trim() || "Go to the homepage";
  const notFoundPage: PublishPage = {
    id: "__404__",
    slug: "404",
    title: notFoundTitle,
    seoTitle: notFoundTitle,
    seoDescription: notFoundText,
    noindex: true,
    hideFromSearch: true,
    hidden: false,
    showInMenu: false,
    blocks: [
      {
        id: "gs_404_hero",
        type: "hero",
        props: {
          layout: "centered",
          eyebrow: "404",
          heading: notFoundTitle,
          subheading: notFoundText,
          buttonLabel: notFoundButton,
          buttonLink: { type: "url", url: "/" },
        },
      },
    ],
  };
  const notFoundHtml = renderHtml({
    settings: input.settings,
    page: notFoundPage,
    canonical: `https://${host}/404.html`,
    css,
    scriptSrc: `/${scriptPath}`,
    activePlugins,
    thirdPartyPlugins: normalizedPlugins.plugins,
    nav,
    images: imageMap,
    logoUrl,
    ogImageUrl: null,
    contactEnabled,
    pagePath: "/404",
    collectedForms: [],
  });
  const notFoundBytes = encoder.encode(notFoundHtml);
  files["404.html"] = {
    body: notFoundBytes,
    contentType: "text/html; charset=utf-8",
    size: notFoundBytes.byteLength,
  };

  const cssBytes = encoder.encode(css).byteLength;
  const cssHash = fnv1aHex(css);
  const totalBytes = Object.values(files).reduce((sum, f) => sum + f.size, 0);
  return {
    files,
    shared,
    warnings: [],
    totalBytes,
    forms,
    rendererVersion: RENDERER_CSS_VERSION,
    cssHash,
    cssBytes,
  };
}
