"use client";

import { useState } from "react";
import { AppCard } from "@/components/app/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/components/ui/toast";
import { saveSearchSettings } from "../actions";

type Initial = {
  title?: string;
  description?: string;
  titleFormat?: string;
  twitterHandle?: string;
  socialImageUrl?: string;
  indexing?: boolean;
};

type MediaOption = {
  id: string;
  url: string;
  label: string;
};

export function SearchForm({
  projectId,
  initial = {},
  siteName,
  siteUrl,
  mediaOptions = [],
}: {
  projectId: string;
  initial?: Initial;
  siteName: string;
  siteUrl: string;
  mediaOptions?: MediaOption[];
}) {
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [indexing, setIndexing] = useState(initial.indexing !== false);
  const [title, setTitle] = useState(initial.title || "");
  const [description, setDescription] = useState(initial.description || "");
  const [socialImageUrl, setSocialImageUrl] = useState(initial.socialImageUrl || "");

  async function onSubmit(formData: FormData) {
    formData.set("indexing", indexing ? "true" : "false");
    formData.set("social-image-url", socialImageUrl);
    setSaving(true);
    setMessage(null);
    const res = await saveSearchSettings(projectId, formData);
    setSaving(false);
    if (res.ok) {
      setMessage("Saved. Publish your website to show these changes.");
      toast("Saved");
    } else {
      setMessage(res.error);
    }
  }

  const previewTitle = title || siteName || "Your website";
  const previewDescription =
    description || "A short description of your business will appear here.";
  const selectedMedia = mediaOptions.find((m) => m.id === socialImageUrl);
  const previewImgSrc = selectedMedia?.url ?? (/^(https?:\/\/|\/)/.test(socialImageUrl) ? socialImageUrl : "");

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void onSubmit(new FormData(event.currentTarget));
      }}
      className="flex flex-col gap-6"
    >
      <AppCard className="max-w-[760px] p-6">
        <div className="flex flex-col gap-4">
          <div>
            <h2 className="text-[17px] font-semibold text-text">Website title and description</h2>
            <p className="mt-1 text-[14px] text-text-muted">How your site appears in search results.</p>
          </div>
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="site-title">Website title</Label>
              <span className="text-xs text-text-muted">{title.length}/60</span>
            </div>
            <Input
              id="site-title"
              name="site-title"
              maxLength={60}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="site-desc">Website description</Label>
              <span className="text-xs text-text-muted">{description.length}/160</span>
            </div>
            <Textarea
              id="site-desc"
              name="site-desc"
              maxLength={160}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="title-format">Title format</Label>
            <select
              id="title-format"
              name="title-format"
              defaultValue={initial.titleFormat || "{page} | {site}"}
              className="h-11 rounded-input border-[1.5px] border-border-strong bg-surface px-3 text-[15px] text-text"
            >
              <option value="{page} | {site}" className="bg-surface text-text">Page | Site</option>
              <option value="{page} - {site}" className="bg-surface text-text">Page - Site</option>
              <option value="{site}: {page}" className="bg-surface text-text">Site: Page</option>
              <option value="{page}" className="bg-surface text-text">Page only</option>
            </select>
          </div>
          <div className="rounded-xl border border-border bg-surface-muted p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">Preview</p>
            <p className="mt-2 truncate text-[12px] text-success">{siteUrl || "your-site.get-on.tech"}</p>
            <p className="truncate text-[17px] font-medium text-primary">{previewTitle}</p>
            <p className="mt-0.5 line-clamp-2 text-[13px] text-text-muted">{previewDescription}</p>
          </div>
        </div>
      </AppCard>
      <AppCard className="max-w-[760px] p-6">
        <div className="flex flex-col gap-4">
          <div>
            <h2 className="text-[17px] font-semibold text-text">Sharing</h2>
            <p className="mt-1 text-[14px] text-text-muted">
              Default image (og:image) and X handle used when links to your website are shared.
            </p>
          </div>
          {mediaOptions.length > 0 ? (
            <div className="flex flex-col gap-2">
              <Label htmlFor="social-media-select">Choose from uploaded pictures</Label>
              <select
                id="social-media-select"
                value={selectedMedia ? selectedMedia.id : ""}
                onChange={(event) => setSocialImageUrl(event.target.value)}
                className="h-11 rounded-input border-[1.5px] border-border-strong bg-surface px-3 text-[15px] text-text"
              >
                <option value="">Automatic (first page picture)</option>
                {mediaOptions.map((item) => (
                  <option key={item.id} value={item.id} className="bg-surface text-text">
                    {item.label}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <div className="flex flex-col gap-2">
            <Label htmlFor="social-image-url">Or paste sharing image URL (optional)</Label>
            <Input
              id="social-image-url"
              name="social-image-url"
              placeholder="https://example.com/share-cover.jpg"
              value={selectedMedia ? selectedMedia.id : socialImageUrl}
              onChange={(event) => setSocialImageUrl(event.target.value)}
              maxLength={500}
            />
            {previewImgSrc ? (
              <div className="mt-1 flex items-center gap-3 rounded-xl border border-border bg-surface-muted p-2">
                <img
                  src={previewImgSrc}
                  alt="Social sharing preview"
                  className="h-14 w-24 rounded-md object-cover"
                />
                <button
                  type="button"
                  onClick={() => setSocialImageUrl("")}
                  className="text-xs font-medium text-text-muted underline hover:text-text"
                >
                  Clear custom picture
                </button>
              </div>
            ) : null}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="twitter">Your X (Twitter) name (optional)</Label>
            <Input id="twitter" name="twitter" placeholder="@yourbusiness" defaultValue={initial.twitterHandle || ""} maxLength={40} />
          </div>
        </div>
      </AppCard>
      <AppCard className="max-w-[760px] p-6">
        <Switch
          checked={indexing}
          onCheckedChange={setIndexing}
          label="Let search engines list my website"
          description="Turn this off if you do not want your website to appear in Google."
        />
      </AppCard>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" loading={saving} loadingLabel="Saving...">Save</Button>
        {message ? <p className="text-sm text-text-muted" role="status">{message}</p> : null}
      </div>
    </form>
  );
}
