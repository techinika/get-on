"use client";

import * as React from "react";
import { EditorContent, Node, mergeAttributes, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import LinkExtension from "@tiptap/extension-link";
import {
  Bold,
  Check,
  Eye,
  EyeOff,
  Film,
  Heading2,
  Heading3,
  Image as ImageIcon,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Pencil,
  Quote,
  Send,
  Sparkles,
  Type,
  Upload,
  Youtube,
} from "lucide-react";
import { AppCard } from "@/components/app/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import {
  SUBSCRIBE_CAMPAIGN_TEMPLATES,
  type CampaignBrandingMode,
  type CampaignRecord,
  type CampaignTemplate,
} from "@/lib/subscribe/types";
import {
  compileCampaignHtml,
  parseYouTubeVideoId,
  safeCampaignMediaUrl,
  youtubeThumbnailUrl,
} from "@/lib/subscribe/validation";
import {
  listProjectMediaAction,
  saveCampaignBrandingAction,
  sendSubscribeCampaignAction,
  type ProjectMediaAsset,
} from "@/app/dashboard/(shell)/projects/[projectId]/subscribers/actions";

const YouTubeEmbed = Node.create({
  name: "youtubeEmbed",
  group: "block",
  atom: true,
  draggable: true,
  parseHTML() {
    return [{ tag: 'div[data-type="youtube-embed"]' }];
  },
  addAttributes() {
    return {
      videoId: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-video-id") ?? "",
      },
      title: {
        default: "YouTube video",
        parseHTML: (el) => el.getAttribute("data-title") ?? "YouTube video",
      },
    };
  },
  renderHTML({ HTMLAttributes }) {
    const videoId = String(HTMLAttributes.videoId ?? "");
    const title = String(HTMLAttributes.title ?? "YouTube video");
    return [
      "div",
      mergeAttributes({
        "data-type": "youtube-embed",
        "data-video-id": videoId,
        "data-title": title,
        class: "my-3 overflow-hidden rounded-input border border-border bg-surface-muted",
      }),
      [
        "img",
        {
          src: youtubeThumbnailUrl(videoId),
          alt: title,
          class: "block max-h-56 w-full object-cover",
        },
      ],
      [
        "p",
        { class: "px-3 py-2 text-xs font-semibold text-text" },
        `YouTube video: ${title}`,
      ],
    ];
  },
});

const UploadedVideo = Node.create({
  name: "uploadedVideo",
  group: "block",
  atom: true,
  draggable: true,
  parseHTML() {
    return [{ tag: 'div[data-type="uploaded-video"]' }];
  },
  addAttributes() {
    return {
      src: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-src") ?? "",
      },
      title: {
        default: "Custom video",
        parseHTML: (el) => el.getAttribute("data-title") ?? "Custom video",
      },
    };
  },
  renderHTML({ HTMLAttributes }) {
    const src = String(HTMLAttributes.src ?? "");
    const title = String(HTMLAttributes.title ?? "Custom video");
    return [
      "div",
      mergeAttributes({
        "data-type": "uploaded-video",
        "data-src": src,
        "data-title": title,
        class: "my-3 overflow-hidden rounded-input border border-border bg-surface-muted p-3",
      }),
      [
        "video",
        {
          src,
          controls: "true",
          preload: "metadata",
          class: "max-h-64 w-full rounded-md bg-black",
        },
      ],
      ["p", { class: "mt-2 text-xs font-semibold text-text" }, `Uploaded video: ${title}`],
    ];
  },
});

const EmailImage = Node.create({
  name: "emailImage",
  group: "block",
  atom: true,
  draggable: true,
  parseHTML() {
    return [
      {
        tag: "img[src]",
        getAttrs: (el) => {
          if (typeof el === "string") return false;
          if (el.closest('[data-type="youtube-embed"]')) return false;
          return {};
        },
      },
    ];
  },
  addAttributes() {
    return {
      src: {
        default: "",
        parseHTML: (el) => el.getAttribute("src") ?? "",
      },
      alt: {
        default: "",
        parseHTML: (el) => el.getAttribute("alt") ?? "",
      },
    };
  },
  renderHTML({ HTMLAttributes }) {
    return [
      "img",
      mergeAttributes(HTMLAttributes, {
        class: "my-3 block max-h-80 max-w-full rounded-input border border-border object-contain",
      }),
    ];
  },
});

function isSafeLinkHref(href: string): boolean {
  const value = href.trim();
  if (!value) return true;
  if (value.startsWith("/") || value.startsWith("#")) return true;
  return /^(https?:\/\/|mailto:|tel:)/i.test(value);
}

export function CampaignDesigner({
  projectId,
  projectName,
  initialFromName,
  initialBrandingMode,
  initialBrandLogoUrl,
  activeEmailSubscribersCount,
  phoneOnlyCount,
  campaigns,
  onCampaignSent,
}: {
  projectId: string;
  projectName: string;
  initialFromName: string;
  initialBrandingMode: CampaignBrandingMode;
  initialBrandLogoUrl: string;
  activeEmailSubscribersCount: number;
  phoneOnlyCount: number;
  campaigns: CampaignRecord[];
  onCampaignSent: (campaign: CampaignRecord) => void;
}) {
  const { toast } = useToast();
  const initialTemplate = SUBSCRIBE_CAMPAIGN_TEMPLATES[0]!;
  const [selectedTemplateId, setSelectedTemplateId] = React.useState<string | null>(
    initialTemplate.id,
  );
  const [subject, setSubject] = React.useState(initialTemplate.subject);
  const [preheader, setPreheader] = React.useState(initialTemplate.preheader);
  const [bodyHtml, setBodyHtml] = React.useState(initialTemplate.html);
  const [previewMode, setPreviewMode] = React.useState(false);

  const [fromName, setFromName] = React.useState(initialFromName);
  const [brandingMode, setBrandingMode] = React.useState<CampaignBrandingMode>(initialBrandingMode);
  const [brandLogoUrl, setBrandLogoUrl] = React.useState(initialBrandLogoUrl);
  const [savingBranding, setSavingBranding] = React.useState(false);
  const [logoModalOpen, setLogoModalOpen] = React.useState(false);

  const [assets, setAssets] = React.useState<ProjectMediaAsset[]>([]);
  const [assetsLoaded, setAssetsLoaded] = React.useState(false);
  const [loadingAssets, setLoadingAssets] = React.useState(false);

  const [linkOpen, setLinkOpen] = React.useState(false);
  const [linkDraft, setLinkDraft] = React.useState("https://");

  const [imageModalOpen, setImageModalOpen] = React.useState(false);
  const [videoModalOpen, setVideoModalOpen] = React.useState(false);
  const [videoTab, setVideoTab] = React.useState<"upload" | "youtube">("upload");
  const [youtubeUrl, setYoutubeUrl] = React.useState("");
  const [youtubeTitle, setYoutubeTitle] = React.useState("");
  const [customVideoTitle, setCustomVideoTitle] = React.useState("");
  const [uploadingMedia, setUploadingMedia] = React.useState(false);

  const [testEmail, setTestEmail] = React.useState("");
  const [sendingTest, setSendingTest] = React.useState(false);
  const [sendingCampaign, setSendingCampaign] = React.useState(false);
  const [confirmOpen, setConfirmOpen] = React.useState(false);

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({ heading: { levels: [2, 3] } }),
      LinkExtension.configure({
        openOnClick: false,
        autolink: true,
        protocols: ["http", "https", "mailto", "tel"],
      }),
      YouTubeEmbed,
      UploadedVideo,
      EmailImage,
    ],
    content: initialTemplate.html,
    editorProps: {
      attributes: {
        class: "gs-email-editor-prose min-h-[240px] outline-none",
      },
    },
    onUpdate: ({ editor: current }) => {
      setBodyHtml(current.getHTML());
    },
  });

  async function ensureAssets() {
    if (assetsLoaded) return;
    setLoadingAssets(true);
    const res = await listProjectMediaAction(projectId);
    setLoadingAssets(false);
    if (res.ok) {
      setAssets(res.items);
      setAssetsLoaded(true);
    }
  }

  function applyTemplate(template: CampaignTemplate) {
    setSelectedTemplateId(template.id);
    setSubject(template.subject);
    setPreheader(template.preheader);
    setBodyHtml(template.html);
    if (editor) {
      editor.commands.setContent(template.html, false);
    }
    toast(`Loaded "${template.name}" template.`, "success");
  }

  function applyLink() {
    if (!editor) return;
    const trimmed = linkDraft.trim();
    if (!trimmed) {
      editor.chain().focus().unsetLink().run();
      setLinkOpen(false);
      return;
    }
    if (!isSafeLinkHref(trimmed)) {
      toast("Use https://, http://, mailto:, tel:, or /.", "error");
      return;
    }
    editor.chain().focus().setLink({ href: trimmed }).run();
    setLinkOpen(false);
  }

  async function handleAssetUpload(file: File, kind: "image" | "video" | "logo") {
    setUploadingMedia(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await fetch(`/api/projects/${projectId}/media`, {
        method: "POST",
        body: form,
      });
      const payload = (await response.json().catch(() => null)) as {
        media?: {
          id: string;
          url: string;
          filename: string;
          mime: string;
          alt?: string | null;
          size_bytes?: number;
        };
        error?: string;
      } | null;
      if (!response.ok || !payload?.media?.url) {
        const msg =
          payload?.error === "UNSUPPORTED_FILE"
            ? kind === "video"
              ? "Please choose an MP4, WebM, or MOV video."
              : "Please choose a JPG, PNG, or WebP image."
            : payload?.error === "FILE_TOO_LARGE"
              ? kind === "video"
                ? "Please choose a video under 25 MB."
                : "Please choose an image under 5 MB."
              : payload?.error === "STORAGE_LIMIT_REACHED"
                ? "Your plan storage limit has been reached."
                : "Could not upload media file.";
        toast(msg, "error");
        return;
      }

      const uploaded: ProjectMediaAsset = {
        id: payload.media.id,
        url: payload.media.url,
        filename: payload.media.filename,
        mime: payload.media.mime,
        alt: payload.media.alt ?? null,
        sizeBytes: Number(payload.media.size_bytes ?? 0),
      };
      setAssets((prev) => [uploaded, ...prev]);
      setAssetsLoaded(true);

      if (kind === "logo") {
        setBrandingMode("logo");
        setBrandLogoUrl(uploaded.url);
        setLogoModalOpen(false);
        toast("Logo uploaded to Assets.", "success");
      } else if (kind === "image") {
        editor
          ?.chain()
          .focus()
          .insertContent({
            type: "emailImage",
            attrs: { src: uploaded.url, alt: uploaded.alt || uploaded.filename },
          })
          .run();
        setImageModalOpen(false);
        toast("Image uploaded to Assets & inserted.", "success");
      } else {
        const label = customVideoTitle.trim() || uploaded.filename.replace(/\.[^.]+$/, "");
        editor
          ?.chain()
          .focus()
          .insertContent({
            type: "uploadedVideo",
            attrs: { src: uploaded.url, title: label },
          })
          .run();
        setCustomVideoTitle("");
        setVideoModalOpen(false);
        toast("Video uploaded to Assets & embedded in email.", "success");
      }
    } catch {
      toast("Upload failed. Please try again.", "error");
    } finally {
      setUploadingMedia(false);
    }
  }

  function insertYouTube() {
    const videoId = parseYouTubeVideoId(youtubeUrl);
    if (!videoId) {
      toast("Paste a valid YouTube link (youtube.com or youtu.be).", "error");
      return;
    }
    const title = youtubeTitle.trim() || "Watch video on YouTube";
    editor
      ?.chain()
      .focus()
      .insertContent({
        type: "youtubeEmbed",
        attrs: { videoId, title },
      })
      .run();
    setYoutubeUrl("");
    setYoutubeTitle("");
    setVideoModalOpen(false);
    toast("YouTube video embedded.", "success");
  }

  async function saveBrandingDefaults() {
    if (brandingMode === "logo" && !safeLogoUrl) {
      toast("Upload or choose a logo image first.", "error");
      return;
    }
    setSavingBranding(true);
    const res = await saveCampaignBrandingAction(projectId, {
      fromName,
      brandingMode,
      brandLogoUrl,
    });
    setSavingBranding(false);
    if (!res.ok) {
      toast(res.error, "error");
      return;
    }
    setFromName(res.settings.fromName);
    setBrandingMode(res.settings.brandingMode);
    setBrandLogoUrl(res.settings.brandLogoUrl);
    toast("Email branding saved as default.", "success");
  }

  async function sendTest() {
    if (!testEmail.trim()) {
      toast("Enter an email address for the test.", "error");
      return;
    }
    if (brandingMode === "logo" && !safeLogoUrl) {
      toast("Upload or choose a logo image, or select another branding option.", "error");
      return;
    }
    setSendingTest(true);
    const res = await sendSubscribeCampaignAction(projectId, {
      templateId: selectedTemplateId,
      subject,
      preheader,
      html: bodyHtml,
      testEmail,
      fromName,
      brandingMode,
      brandLogoUrl,
    });
    setSendingTest(false);
    if (!res.ok) {
      toast(res.error, "error");
      return;
    }
    toast(`Test email sent to ${testEmail.trim()}.`, "success");
  }

  async function sendBroadcast() {
    if (brandingMode === "logo" && !safeLogoUrl) {
      toast("Upload or choose a logo image, or select another branding option.", "error");
      return;
    }
    setSendingCampaign(true);
    const res = await sendSubscribeCampaignAction(projectId, {
      templateId: selectedTemplateId,
      subject,
      preheader,
      html: bodyHtml,
      fromName,
      brandingMode,
      brandLogoUrl,
    });
    setSendingCampaign(false);
    setConfirmOpen(false);
    if (!res.ok) {
      toast(res.error, "error");
      return;
    }
    if (res.campaign) {
      onCampaignSent(res.campaign);
    }
    toast(
      `Campaign sent to ${res.sentCount} subscriber${res.sentCount === 1 ? "" : "s"}.`,
      "success",
    );
  }

  const compiledPreview = React.useMemo(
    () => compileCampaignHtml(bodyHtml, { forEmail: true }),
    [bodyHtml],
  );

  const resolvedSenderName = fromName.trim() || projectName;
  const safeLogoUrl = safeCampaignMediaUrl(brandLogoUrl);

  const previewDocument = React.useMemo(() => {
    const safeSubject = (subject.trim() || "Email subject")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
    const safeBusiness = resolvedSenderName
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
    const safeAttrLogo = safeLogoUrl
      ? safeLogoUrl
          .replaceAll("&", "&amp;")
          .replaceAll('"', "&quot;")
          .replaceAll("<", "&lt;")
          .replaceAll(">", "&gt;")
      : "";
    const headerHtml =
      brandingMode === "none"
        ? ""
        : brandingMode === "logo" && safeAttrLogo
          ? `<div style="margin-bottom:20px;"><img src="${safeAttrLogo}" alt="${safeBusiness}" style="display:block;max-height:44px;width:auto;max-width:220px;border:0;" /></div>`
          : `<div class="brand">${safeBusiness}</div>`;
    const footerPrefix = brandingMode === "none" ? "" : `Sent by ${safeBusiness}. `;

    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
      body{margin:0;padding:24px 12px;background:#F4F1EA;color:#1F1A17;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;}
      .card{max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #E8DFD0;border-radius:12px;padding:32px;font-size:15px;line-height:24px;color:#1F1A17;}
      .brand{margin:0 0 20px;font-size:15px;font-weight:700;letter-spacing:-0.01em;color:#1F1A17;}
      h1{margin:0 0 16px;font-size:20px;line-height:28px;color:#1F1A17;}
      .footer{margin-top:24px;padding-top:16px;border-top:1px solid #E8DFD0;font-size:12px;line-height:18px;color:#6D635B;}
    </style></head><body><div class="card">${headerHtml}<h1>${safeSubject}</h1><div>${compiledPreview.html}</div><div class="footer">${footerPrefix}<span style="color:#0B6B4F;text-decoration:underline;">Unsubscribe</span></div></div></body></html>`;
  }, [brandingMode, compiledPreview.html, resolvedSenderName, safeLogoUrl, subject]);

  const parsedYouTubeId = parseYouTubeVideoId(youtubeUrl);
  const imageAssets = assets.filter((a) => a.mime.startsWith("image/"));
  const videoAssets = assets.filter((a) => a.mime.startsWith("video/"));

  return (
    <div className="space-y-6">
      {/* 5 Predefined Templates */}
      <AppCard className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-text">
              <Sparkles size={17} strokeWidth={1.75} aria-hidden className="text-primary" />
              Campaign templates
            </h2>
            <p className="mt-0.5 text-sm text-text-muted">
              Start from one of 5 ready-to-edit templates, then customize the message and media below.
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {SUBSCRIBE_CAMPAIGN_TEMPLATES.map((template) => {
            const active = selectedTemplateId === template.id;
            return (
              <button
                key={template.id}
                type="button"
                onClick={() => applyTemplate(template)}
                className={cn(
                  "flex flex-col items-start rounded-input border p-3.5 text-left transition-colors",
                  active
                    ? "border-primary bg-primary-soft/50"
                    : "border-border bg-surface hover:bg-surface-muted",
                )}
              >
                <Badge variant={active ? "live" : "neutral"}>{template.badge}</Badge>
                <span className="mt-2 text-sm font-semibold text-text">{template.name}</span>
                <span className="mt-1 line-clamp-2 text-xs leading-relaxed text-text-muted">
                  {template.description}
                </span>
              </button>
            );
          })}
        </div>
      </AppCard>

      {/* Main Composer */}
      <AppCard className="p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
          <div>
            <h2 className="text-h3">Email designer</h2>
            <p className="text-sm text-text-muted">
              Sending as <strong className="font-semibold text-text">{resolvedSenderName}</strong>
              {brandingMode === "none"
                ? " · unbranded layout"
                : brandingMode === "logo"
                  ? " · custom logo"
                  : " · business name header"}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant={!previewMode ? "primary" : "secondary"}
              size="sm"
              onClick={() => setPreviewMode(false)}
            >
              <Pencil size={15} strokeWidth={1.75} aria-hidden />
              Edit
            </Button>
            <Button
              type="button"
              variant={previewMode ? "primary" : "secondary"}
              size="sm"
              onClick={() => setPreviewMode(true)}
            >
              <Eye size={15} strokeWidth={1.75} aria-hidden />
              Preview email
            </Button>
          </div>
        </div>

        {/* Inline Email Branding Strip */}
        <div className="mt-4 rounded-input border border-border bg-surface-muted/70 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                Email branding:
              </span>
              {(
                [
                  { mode: "text" as CampaignBrandingMode, label: "Business name", icon: <Type size={13} aria-hidden /> },
                  { mode: "logo" as CampaignBrandingMode, label: "Custom logo", icon: <ImageIcon size={13} aria-hidden /> },
                  { mode: "none" as CampaignBrandingMode, label: "No branding", icon: <EyeOff size={13} aria-hidden /> },
                ]
              ).map((item) => {
                const active = brandingMode === item.mode;
                return (
                  <button
                    key={item.mode}
                    type="button"
                    onClick={() => setBrandingMode(item.mode)}
                    className={cn(
                      "inline-flex h-8 items-center gap-1.5 rounded-input border px-2.5 text-xs font-semibold transition-colors",
                      active
                        ? "border-primary bg-primary-soft text-primary"
                        : "border-border bg-surface text-text hover:bg-row-hover",
                    )}
                  >
                    {item.icon}
                    {item.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {brandingMode === "logo" ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="h-8 text-xs"
                  onClick={() => {
                    void ensureAssets();
                    setLogoModalOpen(true);
                  }}
                >
                  <Upload size={13} aria-hidden />
                  {safeLogoUrl ? "Change logo" : "Upload / choose logo"}
                </Button>
              ) : null}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="h-8 text-xs"
                loading={savingBranding}
                loadingLabel="Saving..."
                onClick={() => void saveBrandingDefaults()}
              >
                <Check size={13} aria-hidden />
                Save as default
              </Button>
            </div>
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="designer-from-name" className="text-xs" optional>
                Sender name
              </Label>
              <Input
                id="designer-from-name"
                className="mt-1 h-9 text-sm"
                maxLength={80}
                value={fromName}
                onChange={(e) => setFromName(e.target.value)}
                placeholder={projectName}
              />
            </div>
            {brandingMode === "logo" ? (
              <div>
                <Label htmlFor="designer-logo-url" className="text-xs" optional>
                  Logo image URL
                </Label>
                <Input
                  id="designer-logo-url"
                  type="url"
                  className="mt-1 h-9 text-sm"
                  value={brandLogoUrl}
                  onChange={(e) => setBrandLogoUrl(e.target.value)}
                  placeholder="https://example.com/logo.png"
                />
              </div>
            ) : null}
          </div>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="campaign-subject">Subject line</Label>
            <Input
              id="campaign-subject"
              className="mt-1.5"
              maxLength={180}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Write a clear email subject"
            />
          </div>
          <div>
            <Label htmlFor="campaign-preheader" optional>
              Preview text
            </Label>
            <Input
              id="campaign-preheader"
              className="mt-1.5"
              maxLength={200}
              value={preheader}
              onChange={(e) => setPreheader(e.target.value)}
              placeholder="Short summary shown in inbox previews"
            />
          </div>
        </div>

        {previewMode ? (
          <div className="mt-5">
            <iframe
              title="Campaign email preview"
              sandbox=""
              srcDoc={previewDocument}
              className="h-[520px] w-full rounded-input border border-border-strong bg-white"
            />
            <p className="mt-2 text-xs text-text-muted">
              Note: Uploaded custom videos include an interactive player in the composer and a clean watch button inside email clients.
            </p>
          </div>
        ) : (
          <div className="mt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label>Email canvas (live email typography)</Label>
              <span className="text-xs text-text-muted">
                Shown in the exact layout &amp; font size your subscribers see
              </span>
            </div>
            <div className="mt-1.5">
              {/* Rich Text + Media Toolbar */}
              <div className="flex flex-wrap items-center gap-1 rounded-t-input border border-border-strong bg-surface-muted p-2">
                <ToolbarBtn
                  label="Heading 2"
                  active={Boolean(editor?.isActive("heading", { level: 2 }))}
                  onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}
                >
                  <Heading2 size={15} />
                </ToolbarBtn>
                <ToolbarBtn
                  label="Heading 3"
                  active={Boolean(editor?.isActive("heading", { level: 3 }))}
                  onClick={() => editor?.chain().focus().toggleHeading({ level: 3 }).run()}
                >
                  <Heading3 size={15} />
                </ToolbarBtn>
                <span className="mx-1 h-5 w-px bg-border" aria-hidden />
                <ToolbarBtn
                  label="Bold"
                  active={Boolean(editor?.isActive("bold"))}
                  onClick={() => editor?.chain().focus().toggleBold().run()}
                >
                  <Bold size={15} />
                </ToolbarBtn>
                <ToolbarBtn
                  label="Italic"
                  active={Boolean(editor?.isActive("italic"))}
                  onClick={() => editor?.chain().focus().toggleItalic().run()}
                >
                  <Italic size={15} />
                </ToolbarBtn>
                <ToolbarBtn
                  label="Bullet list"
                  active={Boolean(editor?.isActive("bulletList"))}
                  onClick={() => editor?.chain().focus().toggleBulletList().run()}
                >
                  <List size={15} />
                </ToolbarBtn>
                <ToolbarBtn
                  label="Numbered list"
                  active={Boolean(editor?.isActive("orderedList"))}
                  onClick={() => editor?.chain().focus().toggleOrderedList().run()}
                >
                  <ListOrdered size={15} />
                </ToolbarBtn>
                <ToolbarBtn
                  label="Quote"
                  active={Boolean(editor?.isActive("blockquote"))}
                  onClick={() => editor?.chain().focus().toggleBlockquote().run()}
                >
                  <Quote size={15} />
                </ToolbarBtn>
                <ToolbarBtn
                  label="Link"
                  active={Boolean(editor?.isActive("link") || linkOpen)}
                  onClick={() => {
                    if (linkOpen) {
                      setLinkOpen(false);
                      return;
                    }
                    const prev = editor?.getAttributes("link").href as string | undefined;
                    setLinkDraft(prev ?? "https://");
                    setLinkOpen(true);
                  }}
                >
                  <LinkIcon size={15} />
                </ToolbarBtn>

                <span className="mx-1 h-5 w-px bg-border" aria-hidden />

                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="h-8 gap-1.5 px-2.5 text-xs"
                  onClick={() => {
                    void ensureAssets();
                    setImageModalOpen(true);
                  }}
                >
                  <ImageIcon size={14} aria-hidden />
                  Add image
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="h-8 gap-1.5 px-2.5 text-xs"
                  onClick={() => {
                    setVideoTab("youtube");
                    setVideoModalOpen(true);
                  }}
                >
                  <Youtube size={14} aria-hidden />
                  YouTube video
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="h-8 gap-1.5 px-2.5 text-xs"
                  onClick={() => {
                    void ensureAssets();
                    setVideoTab("upload");
                    setVideoModalOpen(true);
                  }}
                >
                  <Film size={14} aria-hidden />
                  Upload video
                </Button>
              </div>

              {linkOpen ? (
                <div className="flex flex-wrap items-center gap-2 border-x border-border-strong bg-surface-muted px-3 py-2">
                  <Input
                    type="url"
                    value={linkDraft}
                    onChange={(e) => setLinkDraft(e.target.value)}
                    placeholder="https://example.com"
                    className="h-9 flex-1 text-sm"
                  />
                  <Button type="button" variant="primary" size="sm" onClick={applyLink}>
                    Apply
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setLinkOpen(false)}
                  >
                    Cancel
                  </Button>
                </div>
              ) : null}

              <div
                onClick={() => {
                  if (editor && !editor.isFocused) {
                    editor.commands.focus();
                  }
                }}
                className="cursor-text rounded-b-input border border-t-0 border-border-strong bg-[#F4F1EA] p-4 sm:p-6"
              >
                <div
                  className="mx-auto w-full max-w-[600px] rounded-[12px] border border-[#E8DFD0] bg-white p-6 text-[#1F1A17] shadow-sm sm:p-8"
                  style={{ fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" }}
                >
                  {brandingMode === "none" ? null : brandingMode === "logo" ? (
                    <div className="mb-5">
                      {safeLogoUrl ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={safeLogoUrl}
                          alt={resolvedSenderName}
                          className="block max-h-[44px] w-auto max-w-[220px] border-0 object-contain"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void ensureAssets();
                            setLogoModalOpen(true);
                          }}
                          className="inline-flex items-center gap-2 rounded-input border border-dashed border-[#D9CDB8] bg-[#F9F6F0] px-3 py-2 text-xs font-medium text-[#6D635B] hover:border-[#0B6B4F] hover:text-[#1F1A17]"
                        >
                          <Upload size={14} aria-hidden />
                          Upload or pick your company logo
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="mb-5 text-[15px] font-bold tracking-[-0.01em] text-[#1F1A17]">
                      {resolvedSenderName}
                    </div>
                  )}

                  <h1 className="m-0 mb-4 font-[inherit] text-[20px] font-bold leading-[28px] text-[#1F1A17]">
                    {subject.trim() || "Email subject"}
                  </h1>

                  {editor ? (
                    <EditorContent editor={editor} />
                  ) : (
                    <div className="min-h-[240px]" />
                  )}

                  <div className="mt-6 border-t border-[#E8DFD0] pt-4 text-[12px] leading-[18px] text-[#6D635B]">
                    {brandingMode !== "none" ? `Sent by ${resolvedSenderName}. ` : null}
                    <span className="text-[#0B6B4F] underline">Unsubscribe</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Test + Send Bar */}
        <div className="mt-6 flex flex-col gap-4 border-t border-border pt-5 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex flex-1 flex-wrap items-end gap-2">
            <div className="min-w-[220px] flex-1 sm:max-w-xs">
              <Label htmlFor="campaign-test-email" optional>
                Send a test email first
              </Label>
              <Input
                id="campaign-test-email"
                type="email"
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
                placeholder="you@example.com"
                className="mt-1.5 h-11"
              />
            </div>
            <Button
              type="button"
              variant="secondary"
              size="md"
              loading={sendingTest}
              loadingLabel="Sending..."
              onClick={() => void sendTest()}
            >
              Send test
            </Button>
          </div>

          <div className="flex flex-col items-stretch gap-1.5 sm:items-end">
            <Button
              type="button"
              variant="primary"
              size="md"
              disabled={activeEmailSubscribersCount === 0}
              onClick={() => setConfirmOpen(true)}
            >
              <Send size={16} strokeWidth={1.75} aria-hidden />
              Send to {activeEmailSubscribersCount} subscriber
              {activeEmailSubscribersCount === 1 ? "" : "s"}
            </Button>
            {phoneOnlyCount > 0 ? (
              <p className="text-xs text-text-muted">
                {phoneOnlyCount} phone-only subscriber{phoneOnlyCount === 1 ? "" : "s"} (no email) will be skipped.
              </p>
            ) : null}
          </div>
        </div>
      </AppCard>

      {/* Sent Campaigns History */}
      <AppCard className="p-5 sm:p-6">
        <h3 className="text-base font-semibold text-text">Sent campaigns</h3>
        {campaigns.length === 0 ? (
          <p className="mt-2 text-sm text-text-muted">
            No campaigns sent yet. Send your first update using the email designer above.
          </p>
        ) : (
          <div className="mt-3 divide-y divide-border">
            {campaigns.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-0"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-sm font-semibold text-text">{item.subject}</p>
                    {item.status === "sending" ? (
                      <span className="text-xs font-medium text-primary">Sending…</span>
                    ) : item.status === "partial" ? (
                      <span className="text-xs font-medium text-warning">Partial delivery</span>
                    ) : null}
                  </div>
                  <p className="mt-0.5 text-xs text-text-muted tabular-nums">
                    {item.status === "sending"
                      ? `Started ${new Date(item.sentAt).toLocaleString()}`
                      : `Sent ${new Date(item.sentAt).toLocaleString()}`}{" "}
                    · {item.sentCount} of {item.recipientCount} delivered
                    {item.failedCount > 0 ? ` · ${item.failedCount} failed` : ""}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setSelectedTemplateId(item.templateId);
                    setSubject(item.subject);
                    setPreheader(item.preheader);
                    setBodyHtml(item.html);
                    editor?.commands.setContent(item.html, false);
                    setPreviewMode(false);
                    toast("Loaded campaign into designer.", "success");
                  }}
                >
                  Reuse in designer
                </Button>
              </div>
            ))}
          </div>
        )}
      </AppCard>

      {/* Image Picker + Upload Modal */}
      <Dialog
        open={imageModalOpen}
        onClose={() => (uploadingMedia ? undefined : setImageModalOpen(false))}
        title="Add image to email"
        width="form"
        dismissible={!uploadingMedia}
      >
        <div className="space-y-4">
          <div className="rounded-input border border-dashed border-border-strong bg-surface-muted p-4 text-center">
            <p className="text-sm font-medium text-text">
              Upload a new image (also saved to Assets)
            </p>
            <label className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-input bg-primary px-4 py-2 text-sm font-semibold text-on-primary hover:bg-primary-hover">
              <Upload size={16} aria-hidden />
              {uploadingMedia ? "Uploading..." : "Choose image file"}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                disabled={uploadingMedia}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleAssetUpload(file, "image");
                  e.target.value = "";
                }}
              />
            </label>
          </div>

          <div>
            <p className="text-sm font-semibold text-text">Or pick from project Assets</p>
            {loadingAssets ? (
              <p className="mt-2 text-sm text-text-muted">Loading Assets...</p>
            ) : imageAssets.length === 0 ? (
              <p className="mt-2 text-sm text-text-muted">
                No images in Assets yet. Upload one above.
              </p>
            ) : (
              <div className="mt-2 grid max-h-60 grid-cols-3 gap-2 overflow-y-auto pr-1">
                {imageAssets.map((img) => (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => {
                      editor
                        ?.chain()
                        .focus()
                        .insertContent({
                          type: "emailImage",
                          attrs: { src: img.url, alt: img.alt || img.filename },
                        })
                        .run();
                      setImageModalOpen(false);
                    }}
                    className="group overflow-hidden rounded-input border border-border bg-surface-muted text-left hover:border-primary"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={img.url}
                      alt={img.alt || img.filename}
                      className="h-20 w-full object-cover"
                    />
                    <span className="block truncate px-2 py-1 text-[11px] font-medium text-text">
                      {img.filename}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </Dialog>

      {/* Video Modal: Custom Upload (to Assets) + YouTube Embed */}
      <Dialog
        open={videoModalOpen}
        onClose={() => (uploadingMedia ? undefined : setVideoModalOpen(false))}
        title="Add video to email"
        width="form"
        dismissible={!uploadingMedia}
      >
        <div className="space-y-4">
          <div className="flex gap-2 border-b border-border pb-3">
            <Button
              type="button"
              size="sm"
              variant={videoTab === "upload" ? "primary" : "secondary"}
              onClick={() => setVideoTab("upload")}
            >
              <Film size={15} aria-hidden />
              Upload custom video
            </Button>
            <Button
              type="button"
              size="sm"
              variant={videoTab === "youtube" ? "primary" : "secondary"}
              onClick={() => setVideoTab("youtube")}
            >
              <Youtube size={15} aria-hidden />
              Embed YouTube
            </Button>
          </div>

          {videoTab === "upload" ? (
            <div className="space-y-4">
              <div>
                <Label htmlFor="custom-video-title" optional>
                  Video title
                </Label>
                <Input
                  id="custom-video-title"
                  className="mt-1.5"
                  value={customVideoTitle}
                  onChange={(e) => setCustomVideoTitle(e.target.value)}
                  placeholder="e.g. Behind the scenes walkthrough"
                />
              </div>

              <div className="rounded-input border border-dashed border-border-strong bg-surface-muted p-4 text-center">
                <p className="text-sm font-medium text-text">
                  Upload MP4, WebM, or MOV (up to 25 MB)
                </p>
                <p className="mt-1 text-xs text-text-muted">
                  Uploaded videos are also added automatically to your Assets library.
                </p>
                <label className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-input bg-primary px-4 py-2 text-sm font-semibold text-on-primary hover:bg-primary-hover">
                  <Upload size={16} aria-hidden />
                  {uploadingMedia ? "Uploading video..." : "Choose video file"}
                  <input
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime"
                    className="sr-only"
                    disabled={uploadingMedia}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handleAssetUpload(file, "video");
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>

              {videoAssets.length > 0 ? (
                <div>
                  <p className="text-sm font-semibold text-text">Or insert a video from Assets</p>
                  <div className="mt-2 max-h-40 space-y-1.5 overflow-y-auto pr-1">
                    {videoAssets.map((vid) => (
                      <button
                        key={vid.id}
                        type="button"
                        onClick={() => {
                          editor
                            ?.chain()
                            .focus()
                            .insertContent({
                              type: "uploadedVideo",
                              attrs: {
                                src: vid.url,
                                title: customVideoTitle.trim() || vid.filename.replace(/\.[^.]+$/, ""),
                              },
                            })
                            .run();
                          setCustomVideoTitle("");
                          setVideoModalOpen(false);
                        }}
                        className="flex w-full items-center gap-2 rounded-input border border-border px-3 py-2 text-left text-sm hover:bg-surface-muted"
                      >
                        <Film size={16} className="shrink-0 text-primary" aria-hidden />
                        <span className="min-w-0 flex-1 truncate font-medium text-text">
                          {vid.filename}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <Label htmlFor="yt-url">YouTube URL</Label>
                <Input
                  id="yt-url"
                  className="mt-1.5"
                  type="url"
                  value={youtubeUrl}
                  onChange={(e) => setYoutubeUrl(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=..."
                />
              </div>
              <div>
                <Label htmlFor="yt-title" optional>
                  Card caption
                </Label>
                <Input
                  id="yt-title"
                  className="mt-1.5"
                  value={youtubeTitle}
                  onChange={(e) => setYoutubeTitle(e.target.value)}
                  placeholder="Watch our short preview"
                />
              </div>
              {parsedYouTubeId ? (
                <div className="overflow-hidden rounded-input border border-border bg-surface-muted">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={youtubeThumbnailUrl(parsedYouTubeId)}
                    alt="YouTube thumbnail preview"
                    className="max-h-44 w-full object-cover"
                  />
                </div>
              ) : null}
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setVideoModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={!parsedYouTubeId}
                  onClick={insertYouTube}
                >
                  Embed YouTube video
                </Button>
              </div>
            </div>
          )}
        </div>
      </Dialog>

      {/* Logo Picker + Upload Modal */}
      <Dialog
        open={logoModalOpen}
        onClose={() => (uploadingMedia ? undefined : setLogoModalOpen(false))}
        title="Choose campaign logo"
        width="form"
        dismissible={!uploadingMedia}
      >
        <div className="space-y-4">
          <div className="rounded-input border border-dashed border-border-strong bg-surface-muted p-4 text-center">
            <p className="text-sm font-medium text-text">
              Upload a new logo (PNG, JPG, or WebP — also saved to Assets)
            </p>
            <label className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-input bg-primary px-4 py-2 text-sm font-semibold text-on-primary hover:bg-primary-hover">
              <Upload size={16} aria-hidden />
              {uploadingMedia ? "Uploading..." : "Choose logo file"}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                disabled={uploadingMedia}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleAssetUpload(file, "logo");
                  e.target.value = "";
                }}
              />
            </label>
          </div>

          <div>
            <p className="text-sm font-semibold text-text">Or pick from project Assets</p>
            {loadingAssets ? (
              <p className="mt-2 text-sm text-text-muted">Loading Assets...</p>
            ) : imageAssets.length === 0 ? (
              <p className="mt-2 text-sm text-text-muted">
                No images in Assets yet. Upload your logo above.
              </p>
            ) : (
              <div className="mt-2 grid max-h-60 grid-cols-3 gap-2 overflow-y-auto pr-1">
                {imageAssets.map((img) => (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => {
                      setBrandingMode("logo");
                      setBrandLogoUrl(img.url);
                      setLogoModalOpen(false);
                    }}
                    className="group overflow-hidden rounded-input border border-border bg-surface-muted text-left hover:border-primary"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={img.url}
                      alt={img.alt || img.filename}
                      className="h-20 w-full bg-white object-contain p-1"
                    />
                    <span className="block truncate px-2 py-1 text-[11px] font-medium text-text">
                      {img.filename}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </Dialog>

      {/* Confirm Send Campaign Dialog */}
      <Dialog
        open={confirmOpen}
        onClose={() => (sendingCampaign ? undefined : setConfirmOpen(false))}
        title="Send email campaign?"
        dismissible={!sendingCampaign}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              size="md"
              disabled={sendingCampaign}
              onClick={() => setConfirmOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="md"
              loading={sendingCampaign}
              loadingLabel="Sending campaign..."
              onClick={() => void sendBroadcast()}
            >
              <Check size={16} aria-hidden />
              Send now
            </Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-text">
          This will send <strong>{subject || "your campaign"}</strong> to{" "}
          <strong>
            {activeEmailSubscribersCount} active subscriber
            {activeEmailSubscribersCount === 1 ? "" : "s"}
          </strong>{" "}
          with an email address, including a one-click unsubscribe link in the footer.
        </p>
      </Dialog>
    </div>
  );
}

function ToolbarBtn({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      title={label}
      className={cn(
        "flex h-8 w-8 items-center justify-center rounded-input border text-text transition-colors",
        active ? "border-primary bg-primary-soft text-primary" : "border-border bg-surface hover:bg-row-hover",
      )}
    >
      {children}
    </button>
  );
}
