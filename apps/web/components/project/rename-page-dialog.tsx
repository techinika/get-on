"use client";

import * as React from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label, Textarea } from "@/components/ui/input";
import { friendlyError } from "@/lib/errors";
import { suggestPageSeoWithAi } from "@/lib/ai/actions";
import { PageNameFields } from "@/components/project/page-name-fields";
import type { PageRow } from "@/components/project/types";

export type RenamePageDialogProps = {
  open: boolean;
  page: PageRow | null;
  projectId: string;
  subdomain: string;
  onClose: () => void;
  /** Optimistic update; resolves with a friendly message on failure, null on success. */
  onRename: (
    page: PageRow,
    title: string,
    path?: string,
    showInMenu?: boolean,
    seoTitle?: string,
    seoDescription?: string,
  ) => Promise<string | null>;
};

export function RenamePageDialog({ open, page, ...rest }: RenamePageDialogProps) {
  if (!open || !page) return null;
  return <RenamePageForm key={page.id} page={page} {...rest} />;
}

function RenamePageForm({
  page,
  projectId,
  subdomain,
  onClose,
  onRename,
}: Omit<RenamePageDialogProps, "open" | "page"> & { page: PageRow }) {
  const [title, setTitle] = React.useState(page.title);
  const [pathEdited, setPathEdited] = React.useState<string | null>(null);
  const [editingPath, setEditingPath] = React.useState(false);
  const [showInMenu, setShowInMenu] = React.useState(page.show_in_menu !== false);
  const [seoTitle, setSeoTitle] = React.useState(page.seo_title ?? "");
  const [seoDescription, setSeoDescription] = React.useState(page.seo_description ?? "");
  const [suggesting, setSuggesting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const path = pathEdited ?? page.path;

  async function suggestSeo() {
    if (suggesting) return;
    setSuggesting(true);
    setError(null);
    try {
      const res = await suggestPageSeoWithAi({
        projectId,
        pageId: page.id,
        pageTitle: title.trim() || page.title,
        pagePath: path,
      });
      if (!res.ok) {
        setError(res.message);
        return;
      }
      setSeoTitle(res.seoTitle);
      setSeoDescription(res.seoDescription);
    } catch {
      setError("Could not suggest search copy right now. Try again.");
    } finally {
      setSuggesting(false);
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const trimmed = title.trim();
    if (!trimmed) return;
    if (pathEdited && pathEdited.length < 2) {
      setError("Please use letters, numbers and dashes.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const result = await onRename(
        page,
        trimmed,
        pathEdited ?? undefined,
        showInMenu,
        seoTitle,
        seoDescription,
      );
      if (result) {
        setError(result);
        return;
      }
      onClose();
    } catch {
      setError(friendlyError(undefined));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="Page settings"
      width="form"
      footer={
        <>
          <Button variant="secondary" size="md" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="md"
            type="submit"
            form="rename-page-form"
            loading={busy}
            loadingLabel="Saving..."
            disabled={!title.trim()}
          >
            Save
          </Button>
        </>
      }
    >
      <form id="rename-page-form" onSubmit={submit} className="space-y-4">
        <PageNameFields
          idPrefix="rename-page"
          subdomain={subdomain}
          title={title}
          onTitleChange={setTitle}
          path={path}
          editingPath={editingPath}
          onEditPath={() => setEditingPath(true)}
          onPathChange={setPathEdited}
          pathError={error ?? undefined}
        />
        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-input border border-border bg-surface-muted/40 px-3 py-2.5 text-sm">
          <div>
            <span className="block font-semibold text-text">Show in top navigation menu</span>
            <span className="block text-xs text-text-muted">
              Include a link to this page in your website&apos;s header and footer menu.
            </span>
          </div>
          <input
            type="checkbox"
            checked={showInMenu}
            onChange={(event) => setShowInMenu(event.target.checked)}
            className="h-4 w-4 shrink-0"
          />
        </label>
        <div className="space-y-3 rounded-input border border-border bg-surface-muted/30 p-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-text">Search appearance (SEO)</p>
              <p className="text-xs text-text-muted">Custom Google title and description for this page.</p>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={suggesting}
              loadingLabel="Writing..."
              onClick={() => void suggestSeo()}
            >
              <Sparkles size={14} strokeWidth={1.75} aria-hidden />
              Suggest with AI
            </Button>
          </div>
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <Label htmlFor="rename-page-seo-title">Search title</Label>
              <span className="text-xs text-text-muted">{seoTitle.length}/60</span>
            </div>
            <Input
              id="rename-page-seo-title"
              value={seoTitle}
              maxLength={60}
              placeholder={title || "Use default page title"}
              onChange={(event) => setSeoTitle(event.target.value)}
            />
          </div>
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <Label htmlFor="rename-page-seo-desc">Search description</Label>
              <span className="text-xs text-text-muted">{seoDescription.length}/160</span>
            </div>
            <Textarea
              id="rename-page-seo-desc"
              value={seoDescription}
              maxLength={160}
              rows={2}
              placeholder="A concise summary shown in Google results and shared links"
              onChange={(event) => setSeoDescription(event.target.value)}
            />
          </div>
        </div>
      </form>
    </Dialog>
  );
}
