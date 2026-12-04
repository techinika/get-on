"use client";

import * as React from "react";
import { EditorContent, Node, mergeAttributes, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import LinkExtension from "@tiptap/extension-link";
import {
  Bold,
  Check,
  Eye,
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
  type CampaignRecord,
  type CampaignTemplate,
} from "@/lib/subscribe/types";
import {
  compileCampaignHtml,
  parseYouTubeVideoId,
  youtubeThumbnailUrl,
} from "@/lib/subscribe/validation";
import {
  listProjectMediaAction,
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
  senderName,
  activeEmailSubscribersCount,
  phoneOnlyCount,
  campaigns,
  onCampaignSent,
}: {
  projectId: string;
  projectName: string;
  senderName: string;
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
        class:
          "gs-campaign-prose min-h-[280px] rounded-b-input border border-t-0 border-border-strong bg-surface px-4 py-3 text-[15px] leading-relaxed text-text outline-none focus:border-primary",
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

  async function handleAssetUpload(file: File, kind: "image" | "video") {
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

      if (kind === "image") {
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

  async function sendTest() {
    if (!testEmail.trim()) {
      toast("Enter an email address for the test.", "error");
      return;
    }
    setSendingTest(true);
    const res = await sendSubscribeCampaignAction(projectId, {
      templateId: selectedTemplateId,
      subject,
      preheader,
      html: bodyHtml,
      testEmail,
    });
    setSendingTest(false);
    if (!res.ok) {
      toast(res.error, "error");
      return;
    }
    toast(`Test email sent to ${testEmail.trim()}.`, "success");
  }

  async function sendBroadcast() {
    setSendingCampaign(true);
    const res = await sendSubscribeCampaignAction(projectId, {
      templateId: selectedTemplateId,
      subject,
      preheader,
      html: bodyHtml,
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

  const resolvedSenderName = senderName.trim() || projectName;

  const previewDocument = React.useMemo(() => {
    const safeSubject = subject
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
    const safeBusiness = resolvedSenderName
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
      body{margin:0;padding:24px 16px;background:#F4F1EA;color:#1F1A17;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;}
      .card{max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #E8DFD0;border-radius:12px;padding:28px;}
      .brand{margin:0 0 18px;font-size:15px;font-weight:700;letter-spacing:-0.01em;color:#1F1A17;}
      h1{margin:0 0 16px;font-size:20px;line-height:28px;color:#1F1A17;}
      h2{margin:20px 0 10px;font-size:18px;color:#1F1A17;}
      h3{margin:16px 0 8px;font-size:16px;color:#1F1A17;}
      p{margin:0 0 12px;font-size:15px;line-height:1.6;}
      ul,ol{margin:0 0 14px;padding-left:20px;font-size:15px;line-height:1.6;}
      .footer{margin-top:24px;padding-top:16px;border-top:1px solid #E8DFD0;font-size:12px;color:#6B6056;}
    </style></head><body><div class="card"><div class="brand">${safeBusiness}</div><h1>${safeSubject}</h1><div>${compiledPreview.html}</div><div class="footer">Sent by ${safeBusiness}. <span style="color:#0B6B4F;text-decoration:underline;">Unsubscribe</span></div></div></body></html>`;
  }, [compiledPreview.html, resolvedSenderName, subject]);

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
              Sending as <strong className="font-semibold text-text">{resolvedSenderName}</strong> · change in Form defaults.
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
              className="h-[460px] w-full rounded-input border border-border-strong bg-white"
            />
            <p className="mt-2 text-xs text-text-muted">
              Note: Uploaded custom videos include an interactive player in the composer and a clean watch button inside email clients.
            </p>
          </div>
        ) : (
          <div className="mt-5">
            <Label>Message content</Label>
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

              {editor ? (
                <EditorContent editor={editor} />
              ) : (
                <div className="min-h-[280px] rounded-b-input border border-t-0 border-border-strong bg-surface-muted" />
              )}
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
                  <p className="truncate text-sm font-semibold text-text">{item.subject}</p>
                  <p className="mt-0.5 text-xs text-text-muted tabular-nums">
                    Sent {new Date(item.sentAt).toLocaleString()} · {item.sentCount} delivered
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
