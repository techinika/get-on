"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, EyeOff, Image as ImageIcon, MailPlus, Trash2, Type, Upload } from "lucide-react";
import { AppPage } from "@/components/app/app-page";
import { PageHeader } from "@/components/app/page-header";
import { AppCard } from "@/components/app/card";
import { InfoBox } from "@/components/app/info-box";
import { SettingsSection } from "@/components/app/settings-section";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import {
  SUBSCRIBE_DESIGN_OPTIONS,
  SUBSCRIBE_LAYOUT_OPTIONS,
  type CampaignBrandingMode,
  type SubscribeDesign,
  type SubscribeLayout,
  type SubscribeSettings as SubscribeSettingsType,
} from "@/lib/subscribe/types";
import { safeCampaignMediaUrl } from "@/lib/subscribe/validation";
import {
  listProjectMediaAction,
  saveSubscribeSettingsAction,
  type ProjectMediaAsset,
} from "@/app/dashboard/(shell)/projects/[projectId]/subscribers/actions";

export type SubscribeFormPage = {
  pageId: string;
  pageTitle: string;
  path: string;
  blockId: string;
};

export function SubscribeSettings({
  projectId,
  projectName,
  teamName,
  initialSettings,
  formPages,
  active,
}: {
  projectId: string;
  projectName: string;
  teamName: string;
  initialSettings: SubscribeSettingsType;
  formPages: SubscribeFormPage[];
  active: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [settings, setSettings] = React.useState(initialSettings);
  const [dirty, setDirty] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [logoModalOpen, setLogoModalOpen] = React.useState(false);
  const [assets, setAssets] = React.useState<ProjectMediaAsset[]>([]);
  const [assetsLoaded, setAssetsLoaded] = React.useState(false);
  const [loadingAssets, setLoadingAssets] = React.useState(false);
  const [uploadingLogo, setUploadingLogo] = React.useState(false);

  const enabledCount =
    Number(settings.showName) + Number(settings.showEmail) + Number(settings.showPhone);

  function update(patch: Partial<SubscribeSettingsType>) {
    setSettings((current) => ({ ...current, ...patch }));
    setDirty(true);
  }

  function toggleField(field: "showName" | "showEmail" | "showPhone", nextValue: boolean) {
    if (!nextValue && enabledCount <= 1) {
      toast("Keep at least one field selected (Name, Email, or Phone).", "error");
      return;
    }
    update({ [field]: nextValue } as Partial<SubscribeSettingsType>);
  }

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

  async function handleLogoUpload(file: File) {
    setUploadingLogo(true);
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
            ? "Please choose a JPG, PNG, or WebP logo image."
            : payload?.error === "FILE_TOO_LARGE"
              ? "Please choose a logo image under 5 MB."
              : payload?.error === "STORAGE_LIMIT_REACHED"
                ? "Your plan storage limit has been reached."
                : "Could not upload logo.";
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
      update({ brandingMode: "logo", brandLogoUrl: uploaded.url });
      setLogoModalOpen(false);
      toast("Logo uploaded to Assets.", "success");
    } catch {
      toast("Upload failed. Please try again.", "error");
    } finally {
      setUploadingLogo(false);
    }
  }

  async function save() {
    if (settings.brandingMode === "logo" && !safeCampaignMediaUrl(settings.brandLogoUrl)) {
      toast("Upload or choose a logo image, or select another branding option.", "error");
      return;
    }
    setSaving(true);
    const res = await saveSubscribeSettingsAction(projectId, settings);
    setSaving(false);
    if (!res.ok) {
      toast(res.error, "error");
      return;
    }
    setSettings(res.settings);
    setDirty(false);
    toast("Subscription defaults saved.", "success");
    router.refresh();
  }

  const imageAssets = assets.filter((a) => a.mime.startsWith("image/"));
  const safeLogoPreviewUrl = safeCampaignMediaUrl(settings.brandLogoUrl);

  return (
    <AppPage>
      <PageHeader
        breadcrumbs={[
          { label: teamName, href: "/dashboard" },
          { label: projectName, href: `/dashboard/projects/${projectId}` },
          { label: "Plugins", href: `/dashboard/projects/${projectId}/plugins` },
          { label: "Subscriptions" },
        ]}
        title="Subscriptions"
        description="Choose default form fields, layout, and style for subscribe sections added to your pages."
        actions={
          active ? (
            <Link
              href={`/dashboard/projects/${projectId}/subscribers`}
              className={buttonVariants({ variant: "secondary", size: "md" })}
            >
              <MailPlus size={18} strokeWidth={1.75} aria-hidden />
              Open subscribers
            </Link>
          ) : null
        }
      />

      {!active ? (
        <InfoBox variant="info">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>The Subscriptions plugin is off.</span>
            <Link
              href={`/dashboard/projects/${projectId}/plugins?enable=subscribe`}
              className={buttonVariants({ variant: "primary", size: "sm" })}
            >
              Turn on
            </Link>
          </div>
        </InfoBox>
      ) : (
        <>
          <AppCard className="p-6">
            <SettingsSection
              title="Default form fields"
              description="Ask visitors for Name, Email, Phone, or any combination. You can also customize fields on individual forms inside the page editor."
            >
              <div className="flex flex-col gap-3">
                <Switch
                  checked={settings.showName}
                  onCheckedChange={(checked) => toggleField("showName", checked)}
                  label="Ask for Name"
                  description="Include a full name field on subscribe forms."
                />
                <Switch
                  checked={settings.showEmail}
                  onCheckedChange={(checked) => toggleField("showEmail", checked)}
                  label="Ask for Email"
                  description="Recommended if you plan to send email campaigns."
                />
                <Switch
                  checked={settings.showPhone}
                  onCheckedChange={(checked) => toggleField("showPhone", checked)}
                  label="Ask for Phone"
                  description="Capture phone numbers alongside or instead of email."
                />
              </div>
            </SettingsSection>

            <SettingsSection
              title="Default layout & visual design"
              description="Pre-selected when adding new subscribe patterns in the editor or AI builder."
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="sub-default-layout">Layout pattern</Label>
                  <select
                    id="sub-default-layout"
                    value={settings.defaultLayout}
                    onChange={(e) =>
                      update({ defaultLayout: e.target.value as SubscribeLayout })
                    }
                    className="mt-1.5 h-11 w-full rounded-input border-[1.5px] border-border-strong bg-surface px-3 text-sm font-medium text-text outline-none focus:border-primary"
                  >
                    {SUBSCRIBE_LAYOUT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label htmlFor="sub-default-design">Visual design</Label>
                  <select
                    id="sub-default-design"
                    value={settings.defaultDesign}
                    onChange={(e) =>
                      update({ defaultDesign: e.target.value as SubscribeDesign })
                    }
                    className="mt-1.5 h-11 w-full rounded-input border-[1.5px] border-border-strong bg-surface px-3 text-sm font-medium text-text outline-none focus:border-primary"
                  >
                    {SUBSCRIBE_DESIGN_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </SettingsSection>

            <SettingsSection
              title="Button & confirmation copy"
              description="Default wording shown on subscribe buttons and after a visitor joins."
            >
              <Label htmlFor="sub-btn-label">Button label</Label>
              <Input
                id="sub-btn-label"
                className="mt-1.5"
                maxLength={40}
                value={settings.submitLabel}
                onChange={(e) => update({ submitLabel: e.target.value })}
              />

              <Label htmlFor="sub-success-msg" className="mt-4">
                Confirmation message
              </Label>
              <Textarea
                id="sub-success-msg"
                className="mt-1.5 min-h-[88px]"
                maxLength={200}
                value={settings.successMessage}
                onChange={(e) => update({ successMessage: e.target.value })}
              />
            </SettingsSection>

            <SettingsSection
              title="Email branding & sender"
              description="Control the sender name, header logo, or branding removal for email campaigns."
            >
              <Label htmlFor="sub-from-name" optional>
                From name
              </Label>
              <Input
                id="sub-from-name"
                className="mt-1.5"
                maxLength={80}
                value={settings.fromName}
                onChange={(e) => update({ fromName: e.target.value })}
                placeholder={projectName}
              />
              <p className="mt-1.5 text-xs text-text-muted">
                Leave blank to send campaigns using your website name ({projectName}).
              </p>

              <div className="mt-5">
                <Label>Email campaign header &amp; footer branding</Label>
                <div className="mt-2 grid gap-2.5 sm:grid-cols-3">
                  {(
                    [
                      {
                        mode: "text" as CampaignBrandingMode,
                        title: "Business name",
                        desc: "Shows your sender name at the top and footer.",
                        icon: <Type size={16} aria-hidden />,
                      },
                      {
                        mode: "logo" as CampaignBrandingMode,
                        title: "Custom logo",
                        desc: "Displays your company logo at the top of emails.",
                        icon: <ImageIcon size={16} aria-hidden />,
                      },
                      {
                        mode: "none" as CampaignBrandingMode,
                        title: "No branding",
                        desc: "Plain unbranded email with only an unsubscribe link.",
                        icon: <EyeOff size={16} aria-hidden />,
                      },
                    ]
                  ).map((item) => {
                    const selected = settings.brandingMode === item.mode;
                    return (
                      <button
                        key={item.mode}
                        type="button"
                        onClick={() => update({ brandingMode: item.mode })}
                        className={cn(
                          "flex flex-col items-start rounded-input border p-3 text-left transition-colors",
                          selected
                            ? "border-primary bg-primary-soft/50"
                            : "border-border bg-surface hover:bg-surface-muted",
                        )}
                      >
                        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-text">
                          {item.icon}
                          {item.title}
                        </span>
                        <span className="mt-1 text-xs leading-relaxed text-text-muted">
                          {item.desc}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {settings.brandingMode === "logo" ? (
                <div className="mt-4 space-y-3 rounded-input border border-border bg-surface-muted p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      {safeLogoPreviewUrl ? (
                        <div className="flex h-12 items-center rounded-input border border-border bg-white px-3">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={safeLogoPreviewUrl}
                            alt="Campaign logo preview"
                            className="max-h-9 w-auto max-w-[160px] object-contain"
                          />
                        </div>
                      ) : (
                        <div className="flex h-12 items-center rounded-input border border-dashed border-border-strong bg-surface px-3 text-xs text-text-muted">
                          No logo chosen
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          void ensureAssets();
                          setLogoModalOpen(true);
                        }}
                      >
                        <Upload size={14} aria-hidden />
                        {safeLogoPreviewUrl ? "Change logo" : "Upload or choose logo"}
                      </Button>
                      {settings.brandLogoUrl ? (
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => update({ brandLogoUrl: "" })}
                        >
                          <Trash2 size={14} aria-hidden />
                          Clear
                        </Button>
                      ) : null}
                    </div>
                  </div>
                  <div>
                    <Label htmlFor="sub-logo-url" optional>
                      Or paste logo image URL
                    </Label>
                    <Input
                      id="sub-logo-url"
                      type="url"
                      className="mt-1"
                      value={settings.brandLogoUrl}
                      onChange={(e) => update({ brandLogoUrl: e.target.value })}
                      placeholder="https://example.com/logo.png"
                    />
                  </div>
                </div>
              ) : null}
            </SettingsSection>

            <SettingsSection
              title="Subscribe forms on your website"
              description="Pages that currently contain a subscribe form section."
            >
              {formPages.length === 0 ? (
                <div className="rounded-app-card border border-dashed border-border-strong p-6 text-center">
                  <p className="text-base text-text-muted">
                    No subscribe forms added yet. Open the page editor to add one.
                  </p>
                  <Link
                    href={`/dashboard/projects/${projectId}/pages`}
                    className={cn(buttonVariants({ variant: "primary", size: "md" }), "mt-4")}
                  >
                    Go to pages
                  </Link>
                </div>
              ) : (
                <ul className="flex flex-col gap-2">
                  {formPages.map((page) => (
                    <li
                      key={`${page.pageId}-${page.blockId}`}
                      className="flex flex-wrap items-center gap-2 rounded-input border border-border px-3 py-2.5"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block text-[15px] font-semibold text-text">
                          {page.pageTitle}
                        </span>
                        <span className="block truncate text-[13px] text-text-muted">
                          {page.path}
                        </span>
                      </span>
                      <Link
                        href={`/dashboard/projects/${projectId}/pages/${page.pageId}?block=${page.blockId}`}
                        className={buttonVariants({ variant: "secondary", size: "sm" })}
                      >
                        Edit form
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </SettingsSection>
          </AppCard>

          <div className="sticky bottom-0 z-20 mt-6 flex flex-wrap items-center justify-end gap-3 border-t border-border bg-app-bg/95 py-3 backdrop-blur">
            {dirty ? <p className="mr-auto text-sm text-text-muted">You have unsaved changes.</p> : null}
            <Button
              variant="secondary"
              size="md"
              onClick={() => {
                setSettings(initialSettings);
                setDirty(false);
              }}
              disabled={!dirty}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="md"
              onClick={() => void save()}
              loading={saving}
              loadingLabel="Saving..."
              disabled={!dirty}
            >
              <Check size={18} strokeWidth={1.75} aria-hidden />
              Save changes
            </Button>
          </div>
        </>
      )}

      <Dialog
        open={logoModalOpen}
        onClose={() => (uploadingLogo ? undefined : setLogoModalOpen(false))}
        title="Choose campaign logo"
        width="form"
        dismissible={!uploadingLogo}
      >
        <div className="space-y-4">
          <div className="rounded-input border border-dashed border-border-strong bg-surface-muted p-4 text-center">
            <p className="text-sm font-medium text-text">
              Upload a new logo (PNG, JPG, or WebP — also saved to Assets)
            </p>
            <label className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-input bg-primary px-4 py-2 text-sm font-semibold text-on-primary hover:bg-primary-hover">
              <Upload size={16} aria-hidden />
              {uploadingLogo ? "Uploading..." : "Choose logo file"}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                disabled={uploadingLogo}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleLogoUpload(file);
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
                      update({ brandingMode: "logo", brandLogoUrl: img.url });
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
    </AppPage>
  );
}
