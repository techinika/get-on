"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, Eye, RotateCcw } from "lucide-react";
import type { TemplateCatalogItem } from "@get-on/templates/catalog";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog } from "@/components/ui/dialog";
import { Label, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import {
  applyTemplateAction,
  fillTemplateTextAction,
  restoreTemplateAction,
} from "@/app/dashboard/(shell)/projects/[projectId]/templates/actions";

export type GalleryTemplate = TemplateCatalogItem & {
  available: boolean;
  requiredPlan?: string;
};

type ProjectOption = { id: string; name: string };

type Props = {
  items: GalleryTemplate[];
  mode: "dashboard" | "public" | "project";
  projectId?: string;
  projects?: ProjectOption[];
  currentSlug?: string;
  canRestore?: boolean;
  projectName?: string;
  aiEnabled?: boolean;
  aiCredits?: number;
  maxPages?: number | null;
  currentPageCount?: number;
};

const CATEGORY_LABELS: Record<string, string> = {
  all: "All designs",
  starter: "Starter",
  software: "Software",
  professional: "Professional",
  restaurant: "Restaurant",
  portfolio: "Portfolio",
};

export function TemplateGallery({
  items,
  mode,
  projectId,
  projects = [],
  currentSlug,
  canRestore = false,
  projectName,
  aiEnabled = false,
  aiCredits,
  maxPages = null,
  currentPageCount,
}: Props) {
  const [category, setCategory] = React.useState("all");
  const [pending, setPending] = React.useState<GalleryTemplate | null>(null);
  const [applying, setApplying] = React.useState<GalleryTemplate | null>(null);
  const [targetProjectId, setTargetProjectId] = React.useState(projects[0]?.id ?? "");
  const [restoring, setRestoring] = React.useState(false);
  const [working, setWorking] = React.useState(false);
  const [phase, setPhase] = React.useState<"idle" | "design" | "text">("idle");
  const [aiText, setAiText] = React.useState(false);
  const [aiNotes, setAiNotes] = React.useState("");
  const [pageMode, setPageMode] = React.useState<"replace" | "add">("replace");
  const router = useRouter();
  const { toast } = useToast();

  const categories = ["all", ...Array.from(new Set(items.map((item) => item.category)))];
  const visible = category === "all" ? items : items.filter((item) => item.category === category);
  const estimate = pending && pending.pageCount > 3 ? 12 : 5;
  const canUseAi =
    aiEnabled && (typeof aiCredits !== "number" || aiCredits >= estimate);
  const targetName = projectName ?? "your website";

  function closePending() {
    if (working) return;
    setPending(null);
    setAiText(false);
    setAiNotes("");
    setPageMode("replace");
  }

  function openPending(item: GalleryTemplate) {
    setPageMode("replace");
    setPending(item);
  }

  function openApplying(item: GalleryTemplate) {
    setPageMode("replace");
    setApplying(item);
  }

  const addPageCount = pending ? Math.max(0, pending.pageCount - 1) : 0;
  const addWouldExceed =
    pageMode === "add" &&
    maxPages !== null &&
    typeof currentPageCount === "number" &&
    currentPageCount + addPageCount > maxPages;
  const pagesUsedLabel =
    maxPages === null
      ? null
      : typeof currentPageCount === "number"
        ? `This website uses ${currentPageCount} of ${maxPages} pages on your plan.`
        : `Your plan allows up to ${maxPages} pages on each website.`;

  async function apply() {
    if (!pending || !projectId) return;
    setWorking(true);
    setPhase("design");
    const mode = pageMode === "add" ? "add" : "full";
    const result = await applyTemplateAction(projectId, pending.slug, mode);
    if (!result.ok) {
      setWorking(false);
      setPhase("idle");
      setPending(null);
      toast(result.message, "error");
      return;
    }

    if (aiText && pageMode === "replace") {
      setPhase("text");
      const aiResult = await fillTemplateTextAction(projectId, aiNotes);
      setWorking(false);
      setPhase("idle");
      setPending(null);
      setAiText(false);
      setAiNotes("");
      if (!aiResult.ok) {
        toast(
          `Your design is ready, but AI could not write the text. ${aiResult.message}`,
          "error",
        );
      } else if (aiResult.changed === 0) {
        toast(
          "Your design is ready. AI did not find any text it could safely replace.",
          "error",
        );
      } else {
        toast(
          `Your website now uses the ${pending.name} design and AI wrote your words. You can change anything you like.`,
          "success",
        );
      }
      router.refresh();
      return;
    }

    setWorking(false);
    setPhase("idle");
    setPending(null);
    toast(
      pageMode === "add"
        ? `The ${pending.name} pages were added to your website. You can change anything you like.`
        : `Your website now uses the ${pending.name} design. You can change anything you like.`,
      "success",
    );
    router.refresh();
  }

  async function applyToExisting() {
    if (!applying || !targetProjectId) return;
    setWorking(true);
    const mode = pageMode === "add" ? "add" : "full";
    const result = await applyTemplateAction(targetProjectId, applying.slug, mode);
    setWorking(false);
    if (!result.ok) {
      toast(result.message, "error");
      return;
    }
    const name = applying.name;
    const wasAdd = pageMode === "add";
    setApplying(null);
    setPageMode("replace");
    toast(
      wasAdd
        ? `The ${name} pages were added to that website. You can change anything you like.`
        : `The ${name} design is now on that website. You can change anything you like.`,
      "success",
    );
    router.push(`/dashboard/projects/${targetProjectId}`);
    router.refresh();
  }

  async function restore() {
    if (!projectId) return;
    setRestoring(true);
    const result = await restoreTemplateAction(projectId);
    setRestoring(false);
    if (!result.ok) {
      toast(result.message, "error");
      return;
    }
    toast("Your previous pages and design are back.", "success");
    router.refresh();
  }

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-2" role="group" aria-label="Filter designs">
        {categories.map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setCategory(value)}
            aria-pressed={category === value}
            className={cn(
              "inline-flex min-h-11 items-center rounded-pill border px-4 text-sm font-semibold transition-colors",
              category === value
                ? "border-primary bg-primary-soft text-primary"
                : "border-border bg-surface text-text-muted hover:bg-surface-muted hover:text-text",
            )}
          >
            {CATEGORY_LABELS[value] ?? value}
          </button>
        ))}
      </div>

      {canRestore && mode === "project" ? (
        <div className="mb-5 flex flex-col gap-3 rounded-card border border-border bg-surface-muted p-4 min-[640px]:flex-row min-[640px]:items-center min-[640px]:justify-between">
          <div>
            <p className="font-semibold text-text">Changed your mind?</p>
            <p className="mt-0.5 text-sm text-text-muted">
              You can bring back the pages and design you had before your last change.
            </p>
          </div>
          <Button variant="secondary" size="md" onClick={restore} loading={restoring}>
            <RotateCcw size={18} strokeWidth={1.75} aria-hidden />
            Undo last change
          </Button>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-5 min-[640px]:grid-cols-2 min-[1024px]:grid-cols-3">
        {visible.map((item) => {
          const inUse = mode === "project" && currentSlug === item.slug;
          return (
            <article
              key={item.slug}
              className="flex flex-col overflow-hidden rounded-card border border-border bg-surface"
            >
              <TemplateArtwork item={item} />
              <div className="flex flex-1 flex-col p-5">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg font-semibold text-text">{item.name}</h3>
                  {item.featured ? <Badge variant="accent">Popular</Badge> : null}
                  {inUse ? <Badge variant="live" dot>In use</Badge> : null}
                  {!item.available ? (
                    <Badge variant="neutral">{item.requiredPlan ?? "Basic"}+</Badge>
                  ) : null}
                </div>
                <p className="mt-1.5 text-sm leading-6 text-text-muted">{item.tagline}</p>
                <p className="mt-3 text-xs font-semibold uppercase tracking-[0.06em] text-text-muted">
                  {item.pageCount} pages
                </p>
                <div className="mt-5 flex flex-wrap items-center gap-2 pt-1">
                  <Link
                    href={`/templates/${item.slug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={buttonVariants({ variant: "secondary", size: "md" })}
                  >
                    <Eye size={18} strokeWidth={1.75} aria-hidden />
                    Preview
                  </Link>
                  {mode === "project" ? (
                    item.available ? (
                      <Button variant={inUse ? "secondary" : "primary"} size="md" onClick={() => openPending(item)}>
                        {inUse ? "Use again" : "Use this design"}
                        {!inUse ? <ArrowRight size={18} strokeWidth={1.75} aria-hidden /> : null}
                      </Button>
                    ) : (
                      <Link href="/dashboard/plan" className={buttonVariants({ variant: "primary", size: "md" })}>
                        See plans
                      </Link>
                    )
                  ) : item.available ? (
                    <>
                      <Link
                        href={`/dashboard/new?template=${item.slug}`}
                        className={buttonVariants({ variant: "primary", size: "md" })}
                      >
                        Use this design
                        <ArrowRight size={18} strokeWidth={1.75} aria-hidden />
                      </Link>
                      {mode === "dashboard" && projects.length > 0 ? (
                        <Button variant="secondary" size="md" onClick={() => openApplying(item)}>
                          Use on existing website
                        </Button>
                      ) : null}
                    </>
                  ) : (
                    <Link href="/dashboard/plan" className={buttonVariants({ variant: "primary", size: "md" })}>
                      See plans
                    </Link>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {mode === "project" && currentSlug ? (
        <p className="mt-5 flex items-center gap-2 text-sm text-text-muted">
          <Check size={16} strokeWidth={2} aria-hidden />
          Changing the design never publishes your website. You choose when to publish.
        </p>
      ) : null}

      <Dialog
        open={pending !== null}
        onClose={closePending}
        title={`Use the ${pending?.name ?? ""} design?`}
        width="form"
        dismissible={!working}
        footer={
          <>
            <Button
              variant="secondary"
              size="md"
              onClick={closePending}
              disabled={working}
              type="button"
            >
              Back
            </Button>
            <Button
              variant="primary"
              size="md"
              onClick={apply}
              loading={working}
              loadingLabel={phase === "text" ? "Writing your words..." : "Applying design..."}
              disabled={addWouldExceed}
              type="button"
            >
              {phase === "text" ? "Writing your words..." : "Continue"}
            </Button>
          </>
        }
      >
        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-text">What should happen to your pages?</legend>
          <label className={cn(
            "flex cursor-pointer items-start gap-3 rounded-card border p-4",
            pageMode === "replace" ? "border-primary bg-primary-soft" : "border-border bg-surface",
          )}>
            <input
              type="radio"
              name="template-page-mode"
              value="replace"
              checked={pageMode === "replace"}
              onChange={() => setPageMode("replace")}
              disabled={working}
              className="mt-1"
            />
            <span>
              <span className="block text-sm font-semibold text-text">Replace all pages</span>
              <span className="mt-0.5 block text-sm text-text-muted">
                Start fresh with this design. Your current pages and text are saved for 30 days, so you can undo this.
              </span>
            </span>
          </label>
          <label className={cn(
            "flex cursor-pointer items-start gap-3 rounded-card border p-4",
            pageMode === "add" ? "border-primary bg-primary-soft" : "border-border bg-surface",
          )}>
            <input
              type="radio"
              name="template-page-mode"
              value="add"
              checked={pageMode === "add"}
              onChange={() => setPageMode("add")}
              disabled={working}
              className="mt-1"
            />
            <span>
              <span className="block text-sm font-semibold text-text">Add pages to my website</span>
              <span className="mt-0.5 block text-sm text-text-muted">
                Keep your home page and add the other {addPageCount} pages from this design. Colours and fonts still change.
              </span>
            </span>
          </label>
        </fieldset>

        {pagesUsedLabel ? (
          <p className={cn("mt-3 text-sm", addWouldExceed ? "text-danger-text" : "text-text-muted")}>
            {pagesUsedLabel}{" "}
            {addWouldExceed ? (
              <>
                This would go over the limit.{" "}
                <Link href="/dashboard/plan" className="font-semibold underline">
                  See plans
                </Link>
              </>
            ) : null}
          </p>
        ) : null}

        {pageMode === "replace" ? (
          <p className="mt-3 text-sm text-text-muted">
            Replacing saves a safety copy first. Applying a template never publishes your website.
          </p>
        ) : null}

        {aiEnabled && pageMode === "replace" ? (
          <div className="mt-5 rounded-card border border-border bg-surface-muted p-4">
            <Switch
              checked={aiText}
              onCheckedChange={setAiText}
              disabled={!canUseAi || working}
              label="Let AI write my text"
              description={`AI replaces the sample words with words about ${targetName}. It uses your Writing style and business facts.`}
            />
            {!canUseAi ? (
              <p className="mt-2 text-sm text-danger-text">
                You need about {estimate} credits.{" "}
                <Link href="/dashboard/plan" className="font-semibold underline">
                  See plans
                </Link>
              </p>
            ) : null}
            {aiText ? (
              <div className="mt-4 space-y-3">
                <div>
                  <Label htmlFor="template-ai-notes" optional>
                    Anything AI should know?
                  </Label>
                  <Textarea
                    id="template-ai-notes"
                    value={aiNotes}
                    onChange={(event) => setAiNotes(event.target.value)}
                    maxLength={2000}
                    disabled={working}
                    className="mt-2 min-h-[96px]"
                    placeholder="For example: we deliver in Leeds and offer free quotes."
                  />
                </div>
                <p className="text-sm text-text-muted">
                  About {estimate} credits. AI never makes up reviews, numbers or contact
                  details.
                </p>
              </div>
            ) : null}
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={applying !== null}
        onClose={() => setApplying(null)}
        title="Choose a website"
        width="form"
        footer={
          <>
            <Button variant="secondary" size="md" onClick={() => setApplying(null)}>
              Back
            </Button>
            <Button
              variant="primary"
              size="md"
              onClick={applyToExisting}
              loading={working}
              disabled={!targetProjectId}
            >
              Continue
            </Button>
          </>
        }
      >
        <p className="text-sm leading-6 text-text-muted">
          Choose what should happen to the pages of the website you choose. Its current pages are
          saved for 30 days, so you can undo this.
        </p>
        <fieldset className="mt-4 space-y-3">
          <legend className="text-sm font-semibold text-text">What should happen to its pages?</legend>
          <label className={cn(
            "flex cursor-pointer items-start gap-3 rounded-card border p-4",
            pageMode === "replace" ? "border-primary bg-primary-soft" : "border-border bg-surface",
          )}>
            <input
              type="radio"
              name="template-existing-page-mode"
              value="replace"
              checked={pageMode === "replace"}
              onChange={() => setPageMode("replace")}
              disabled={working}
              className="mt-1"
            />
            <span>
              <span className="block text-sm font-semibold text-text">Replace all pages</span>
              <span className="mt-0.5 block text-sm text-text-muted">
                Start fresh with the {applying?.name ?? ""} design.
              </span>
            </span>
          </label>
          <label className={cn(
            "flex cursor-pointer items-start gap-3 rounded-card border p-4",
            pageMode === "add" ? "border-primary bg-primary-soft" : "border-border bg-surface",
          )}>
            <input
              type="radio"
              name="template-existing-page-mode"
              value="add"
              checked={pageMode === "add"}
              onChange={() => setPageMode("add")}
              disabled={working}
              className="mt-1"
            />
            <span>
              <span className="block text-sm font-semibold text-text">Add pages</span>
              <span className="mt-0.5 block text-sm text-text-muted">
                Keep its home page and add the other pages from this design.
              </span>
            </span>
          </label>
        </fieldset>
        {maxPages !== null ? (
          <p className="mt-3 text-sm text-text-muted">
            Your plan allows up to {maxPages} pages on each website.
          </p>
        ) : null}
        <label htmlFor="template-project" className="mt-5 block text-sm font-semibold text-text">
          Website
        </label>
        <select
          id="template-project"
          value={targetProjectId}
          onChange={(event) => setTargetProjectId(event.target.value)}
          className="mt-2 min-h-11 w-full rounded-input border border-border bg-surface px-3 text-base text-text"
        >
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </select>
      </Dialog>
    </div>
  );
}

function TemplateArtwork({ item }: { item: TemplateCatalogItem }) {
  const { colors, preview, slug } = item;

  const isSharp = slug === "law-firm" || slug === "developer-portfolio" || slug === "creative-studio";
  const isArch = slug === "salon-beauty";
  const isStatement = slug === "law-firm";
  const isGridLines = slug === "developer-portfolio" || slug === "software-company";

  return (
    <div
      className="relative min-h-[208px] overflow-hidden border-b border-border p-5 flex flex-col justify-between"
      style={{
        backgroundColor: colors.background,
        color: colors.text,
        backgroundImage: isGridLines
          ? `linear-gradient(to right, ${colors.soft} 1px, transparent 1px), linear-gradient(to bottom, ${colors.soft} 1px, transparent 1px)`
          : undefined,
        backgroundSize: isGridLines ? "24px 24px" : undefined,
      }}
      aria-hidden
    >
      <div
        className="flex items-center justify-between border-b pb-2.5"
        style={{ borderColor: slug === "law-firm" ? colors.accent : colors.soft }}
      >
        <span
          className="text-[11px] font-bold uppercase tracking-[0.14em]"
          style={{ color: colors.accent }}
        >
          {preview.eyebrow}
        </span>
        <span className="flex items-center gap-2 text-[10px] font-medium opacity-75">
          {preview.items.slice(0, 2).join(" / ")}
        </span>
      </div>

      {isStatement ? (
        <div
          className="my-3 p-3.5"
          style={{ backgroundColor: colors.primary, color: colors.background }}
        >
          <p className="text-[19px] font-bold leading-[1.15] tracking-tight">
            {preview.heading}
          </p>
          <p className="mt-1.5 line-clamp-2 text-[11px] leading-4 opacity-85">
            {preview.subheading}
          </p>
        </div>
      ) : (
        <div className="my-3 flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p
              className={cn(
                "max-w-[20ch] font-bold leading-[1.12] tracking-tight",
                slug === "developer-portfolio" ? "text-[22px] uppercase" : "text-[20px]",
              )}
            >
              {preview.heading}
            </p>
            <p className="mt-1.5 line-clamp-2 max-w-[30ch] text-[12px] leading-4 opacity-75">
              {preview.subheading}
            </p>
          </div>
          <div
            className="h-20 w-16 shrink-0 border"
            style={{
              backgroundColor: colors.soft,
              borderColor: colors.primary,
              borderRadius: isArch ? "999px 999px 6px 6px" : isSharp ? "0px" : "10px",
              boxShadow: slug === "starter" ? `6px 6px 0 ${colors.accent}` : undefined,
            }}
          />
        </div>
      )}

      <div className="flex items-center justify-between gap-2 pt-1 text-[11px] font-semibold">
        <div className="flex flex-wrap gap-3 opacity-80">
          {preview.items.map((label, idx) => (
            <span
              key={label}
              className="border-b pb-0.5"
              style={{
                borderColor: idx === 0 ? colors.accent : "transparent",
                color: idx === 0 ? colors.text : colors.text,
              }}
            >
              {label}
            </span>
          ))}
        </div>
        <span
          className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider whitespace-nowrap"
          style={{
            backgroundColor: colors.primary,
            color: colors.background,
            borderRadius: isSharp ? "0px" : slug === "restaurant" || slug === "salon-beauty" || slug === "community-church" ? "999px" : "6px",
          }}
        >
          {slug === "developer-portfolio" ? "01 ↗" : "Preview"}
        </span>
      </div>
    </div>
  );
}
