"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Copy,
  Film,
  Image as ImageIcon,
  Lock,
  Monitor,
  Palette,
  Plus,
  Smartphone,
  Sparkles,
  SplitSquareVertical,
  Tablet,
  Trash2,
  Type,
  Undo2,
  Upload,
} from "lucide-react";
import {
  DESIGN_OPTIONS,
  GOOGLE_FONT_CATALOG,
  SHOWCASE_PRESETS,
  STYLE_GROUPS,
  STYLE_SELECT_OPTIONS,
  THEME_TOKENS,
  customCodeLimits,
  getShowcasePreset,
  resolveThemeColors,
  richTextFromPlain,
  richTextToPlain,
  type ContentNode,
  type LinkTarget,
  type PageDiagnostic,
  type RichNode,
  type ShowcasePresetId,
  type Theme,
} from "@get-on/blocks";
import { templateImageById } from "@get-on/templates";
import { processImageForUpload } from "@/lib/images/process";
import { publicMediaUrl } from "@/lib/media";
import { cn } from "@/lib/utils";
import {
  SMART_LAYOUT_OPTIONS,
  SMART_PROP_LABELS,
  nodeLabel,
  nodeTypeLabel,
} from "@/lib/editor/registry";
import {
  selectPageDiagnostics,
  useEditorStore,
  useSelectedNode,
  type Device,
  type SelectedPart,
  type StateKey,
} from "@/lib/editor/v5-store";
import { RichTextEditor } from "./rich-text";
import {
  improveEditorText,
  listEditorMedia,
  saveEditorSiteSettings,
  updatePageBasics,
  type EditorMediaItem,
} from "./actions";
import { suggestPageSeoWithAi } from "@/lib/ai/actions";
import type { CanvasBusiness } from "./canvas";
import { SUBSCRIBE_DESIGN_OPTIONS } from "@/lib/subscribe/types";

type Tab = "settings" | "style" | "advanced";
export type NavPageOption = { label: string; href: string; pageId: string };

const TAB_LABELS: { id: Tab; label: string }[] = [
  { id: "settings", label: "Content" },
  { id: "style", label: "Design" },
  { id: "advanced", label: "More" },
];

const DEVICES: { id: Device; label: string; icon: typeof Monitor }[] = [
  { id: "computer", label: "Desktop", icon: Monitor },
  { id: "tablet", label: "Tablet", icon: Tablet },
  { id: "phone", label: "Phone", icon: Smartphone },
];

const STATES: { id: StateKey; label: string }[] = [
  { id: "base", label: "Normal look" },
  { id: "hover", label: "When hovered" },
  { id: "focus", label: "When focused" },
  { id: "active", label: "When clicked" },
];

export const Inspector = React.memo(function Inspector({
  projectId,
  pageId,
  pageTitle = "",
  pagePath,
  initialShowInMenu = true,
  initialSeoTitle = "",
  initialSeoDescription = "",
  navPages = [],
  theme,
  business,
  chromeFocus = null,
  onMediaUploaded,
  onPageBasicsUpdated,
  onThemeChange,
  onBusinessChange,
}: {
  projectId: string;
  pageId: string;
  pageTitle?: string;
  pagePath: string;
  initialShowInMenu?: boolean;
  initialSeoTitle?: string;
  initialSeoDescription?: string;
  navPages?: NavPageOption[];
  theme?: Theme;
  business?: CanvasBusiness;
  chromeFocus?: { area: "header" | "footer" | "site"; seq: number } | null;
  onMediaUploaded?: (item: EditorMediaItem) => void;
  onPageBasicsUpdated?: (patch: {
    title: string;
    path: string;
    showInMenu: boolean;
    seoTitle?: string;
    seoDescription?: string;
  }) => void;
  onThemeChange?: (next: Theme) => void;
  onBusinessChange?: (next: CanvasBusiness) => void;
}) {
  const open = useEditorStore((state) => state.rightOpen);
  const toggle = useEditorStore((state) => state.toggleRight);
  const content = useEditorStore((state) => state.content);
  const node = useSelectedNode();
  const selectedPart = useEditorStore((state) => state.selectedPart);
  const select = useEditorStore((state) => state.select);
  const device = useEditorStore((state) => state.device);
  const stateKey = useEditorStore((state) => state.stateKey);
  const setDevice = useEditorStore((state) => state.setDevice);
  const setStateKey = useEditorStore((state) => state.setStateKey);
  const [tab, setTab] = React.useState<Tab>("settings");

  const diagnostics = selectPageDiagnostics(content, pagePath === "/");
  const errorCount = diagnostics.filter((item) => item.severity === "error").length;

  // When a specific content part of a smart section was just picked, display Content controls immediately unless user explicitly picked Design/More afterwards.
  const activeTab: Tab =
    selectedPart && node && selectedPart.nodeId === node.id && selectedPart.fieldKey && tab === "advanced"
      ? "settings"
      : tab;

  if (!open) {
    return (
      <div className="flex w-9 shrink-0 flex-col items-center gap-2 border-l border-border bg-surface py-3">
        <button
          type="button"
          className="flex h-9 w-9 items-center justify-center rounded-input text-text-muted hover:bg-surface-muted"
          onClick={() => toggle(true)}
          aria-label="Open the inspector panel"
        >
          <ChevronDown size={18} className="-rotate-90" strokeWidth={1.75} />
        </button>
      </div>
    );
  }

  return (
    <aside className="flex w-[308px] xl:w-[348px] shrink-0 flex-col overflow-hidden border-l border-border bg-surface">
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold text-text">{node ? nodeLabel(node) : "Whole page"}</p>
          <p className="truncate text-xs text-text-muted">
            {node ? nodeTypeLabel(node.type, node.props) : "Nothing selected"}
          </p>
        </div>
        {diagnostics.length > 0 && node && node.type !== "page" ? (
          <button
            type="button"
            onClick={() => select("page")}
            className={cn(
              "shrink-0 rounded-input border px-2 py-1 text-[11px] font-semibold",
              errorCount > 0
                ? "border-danger bg-danger-soft text-danger-text"
                : "border-border bg-surface-muted text-text",
            )}
            title="Check page health"
          >
            {diagnostics.length} {diagnostics.length === 1 ? "note" : "notes"}
          </button>
        ) : null}
        <button
          type="button"
          className="flex h-9 w-9 items-center justify-center rounded-input text-text-muted hover:bg-surface-muted"
          onClick={() => toggle(false)}
          aria-label="Close the inspector panel"
        >
          <ChevronDown size={18} className="rotate-90" strokeWidth={1.75} />
        </button>
      </div>

      {node && node.type !== "page" ? (
        <div className="shrink-0 border-b border-border px-3 py-2">
          <div className="flex items-center gap-1">
            {DEVICES.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setDevice(item.id)}
                  className="flex h-8 w-8 items-center justify-center rounded-input border border-border text-text hover:bg-surface-muted aria-pressed:border-primary aria-pressed:bg-primary-soft"
                  aria-label={item.label}
                  title={item.label}
                  aria-pressed={device === item.id}
                >
                  <Icon size={15} />
                </button>
              );
            })}
            <select
              aria-label="Interaction state"
              value={stateKey}
              onChange={(event) => setStateKey(event.target.value as StateKey)}
              className="ml-auto h-8 rounded-input border border-border bg-surface px-2 text-xs font-semibold"
            >
              {STATES.map((state) => (
                <option key={state.id} value={state.id}>
                  {state.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      ) : null}

      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-border px-2">
        {TAB_LABELS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={cn(
              "h-8 flex-1 rounded-input px-2 text-xs font-bold",
              activeTab === item.id ? "bg-surface-muted text-text" : "text-text-muted hover:bg-surface-muted",
            )}
            aria-pressed={activeTab === item.id}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-3">
        {!node || node.type === "page" ? (
          <PagePanel
            projectId={projectId}
            pageId={pageId}
            pageTitle={pageTitle}
            pagePath={pagePath}
            initialShowInMenu={initialShowInMenu}
            initialSeoTitle={initialSeoTitle}
            initialSeoDescription={initialSeoDescription}
            theme={theme}
            business={business}
            chromeFocus={chromeFocus}
            diagnostics={diagnostics}
            onPageBasicsUpdated={onPageBasicsUpdated}
            onThemeChange={onThemeChange}
            onBusinessChange={onBusinessChange}
          />
        ) : activeTab === "settings" ? (
          <SettingsTab
            node={node}
            projectId={projectId}
            navPages={navPages}
            selectedPart={selectedPart?.nodeId === node.id ? selectedPart : null}
            onAssetUploaded={onMediaUploaded}
          />
        ) : activeTab === "style" ? (
          <StyleTab node={node} />
        ) : (
          <AdvancedTab node={node} />
        )}
      </div>
    </aside>
  );
});

const PagePanel = React.memo(function PagePanel({
  projectId,
  pageId,
  pageTitle,
  pagePath,
  initialShowInMenu,
  initialSeoTitle,
  initialSeoDescription,
  theme,
  business,
  chromeFocus,
  diagnostics,
  onPageBasicsUpdated,
  onThemeChange,
  onBusinessChange,
}: {
  projectId: string;
  pageId: string;
  pageTitle: string;
  pagePath: string;
  initialShowInMenu: boolean;
  initialSeoTitle: string;
  initialSeoDescription: string;
  theme?: Theme;
  business?: CanvasBusiness;
  chromeFocus?: { area: "header" | "footer" | "site"; seq: number } | null;
  diagnostics: PageDiagnostic[];
  onPageBasicsUpdated?: (patch: {
    title: string;
    path: string;
    showInMenu: boolean;
    seoTitle?: string;
    seoDescription?: string;
  }) => void;
  onThemeChange?: (next: Theme) => void;
  onBusinessChange?: (next: CanvasBusiness) => void;
}) {
  const content = useEditorStore((state) => state.content);
  const setContent = useEditorStore((state) => state.setContent);
  const select = useEditorStore((state) => state.select);
  const bytes = new TextEncoder().encode(content.css ?? "").length;
  const maxKb = Math.round(customCodeLimits.maxCssBytes / 1024);
  const overCssLimit = bytes > customCodeLimits.maxCssBytes;

  return (
    <div className="space-y-4">
      <PageBasicsPanel
        key={`${pageId}:${pagePath}:${initialShowInMenu ? "1" : "0"}:${initialSeoTitle}:${initialSeoDescription}`}
        projectId={projectId}
        pageId={pageId}
        pageTitle={pageTitle}
        pagePath={pagePath}
        initialShowInMenu={initialShowInMenu}
        initialSeoTitle={initialSeoTitle}
        initialSeoDescription={initialSeoDescription}
        onUpdated={onPageBasicsUpdated}
      />
      {theme && business ? (
        <SiteStyleAndChromePanel
          projectId={projectId}
          theme={theme}
          business={business}
          chromeFocus={chromeFocus}
          onThemeChange={onThemeChange}
          onBusinessChange={onBusinessChange}
        />
      ) : null}
      <section>
        <div className="mb-1 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-text">Page health check</h3>
          <span className="text-[11px] font-semibold text-text-muted">
            {diagnostics.length === 0 ? "All clear" : `${diagnostics.length} found`}
          </span>
        </div>
        {diagnostics.length === 0 ? (
          <p className="rounded-input border border-border bg-surface-muted px-2.5 py-2 text-xs text-text-muted">
            Everything looks tidy and ready to publish.
          </p>
        ) : (
          <ul className="space-y-2">
            {diagnostics.map((diag) => (
              <li
                key={diag.id}
                className={cn(
                  "rounded-input border p-2 text-xs",
                  diag.severity === "error"
                    ? "border-danger bg-danger-soft text-danger-text"
                    : "border-border bg-surface-muted text-text",
                )}
              >
                <p className="font-semibold">{diag.message}</p>
                {diag.hint ? <p className="mt-0.5 text-[11px] opacity-85">{diag.hint}</p> : null}
                {diag.nodeId ? (
                  <button
                    type="button"
                    onClick={() => select(diag.nodeId!)}
                    className="mt-1.5 h-6 rounded border border-border bg-surface px-2 text-[11px] font-semibold text-text hover:bg-surface-muted"
                  >
                    Jump to section
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
      <Tips />
      <details className="group rounded-input border border-border" open={overCssLimit}>
        <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 px-2.5 text-xs font-semibold text-text-muted [&::-webkit-details-marker]:hidden">
          <ChevronDown size={14} className="-rotate-90 transition-transform group-open:rotate-0" />
          Developer options: Custom styling code
        </summary>
        <div className="border-t border-border p-2.5">
          <div className="mb-1 flex items-center justify-between">
            <label htmlFor="page-css" className="text-xs font-semibold text-text">
              Page CSS
            </label>
            <span className={cn("text-[11px]", overCssLimit ? "font-semibold text-danger-text" : "text-text-muted")}>
              {(bytes / 1024).toFixed(1)} of {maxKb} KB
            </span>
          </div>
          <textarea
            id="page-css"
            value={content.css ?? ""}
            onChange={(event) => setContent({ ...content, css: event.target.value }, { group: "page-css" })}
            rows={8}
            spellCheck={false}
            placeholder={".gs-root {\n  /* optional overrides */\n}"}
            className={cn(
              "w-full rounded-input border bg-surface p-2 font-mono text-xs text-text outline-none focus:border-primary",
              overCssLimit ? "border-danger" : "border-border",
            )}
          />
          <p className="mt-1 text-[11px] text-text-muted">
            Optional CSS for developers. Unsafe rules and external URLs are automatically blocked.
          </p>
        </div>
      </details>
    </div>
  );
});

function Tips() {
  return (
    <section className="rounded-input border border-border bg-surface-muted p-3">
      <h3 className="text-xs font-bold uppercase tracking-wide text-text-muted">Quick tips</h3>
      <ul className="mt-2 space-y-1 text-xs text-text-muted">
        <li>Click any heading, card, or button on the page to edit it right away.</li>
        <li>Tap the Phone icon above the page to make sure it looks great on mobile.</li>
        <li>Everything stays a private draft until you press Publish.</li>
      </ul>
    </section>
  );
}

const SettingsTab = React.memo(function SettingsTab({
  node,
  projectId,
  navPages,
  selectedPart,
  onAssetUploaded,
}: {
  node: ContentNode;
  projectId: string;
  navPages: NavPageOption[];
  selectedPart: SelectedPart | null;
  onAssetUploaded?: (item: EditorMediaItem) => void;
}) {
  const updateProps = useEditorStore((state) => state.updateProps);
  const duplicate = useEditorStore((state) => state.duplicate);
  const remove = useEditorStore((state) => state.remove);
  const videoUrl = String(node.props?.url ?? "");
  const videoInvalid =
    node.type === "video" &&
    videoUrl.trim().length > 0 &&
    !/^https?:\/\/.+/i.test(videoUrl.trim());

  return (
    <div className="space-y-4">
      <div className="flex gap-1">
        <button
          type="button"
          onClick={() => duplicate(node.id)}
          className="flex h-8 flex-1 items-center justify-center gap-1 rounded-input border border-border text-xs font-semibold hover:bg-surface-muted"
        >
          <Copy size={13} /> Make a copy
        </button>
        <button
          type="button"
          onClick={() => remove(node.id)}
          disabled={node.locked === true}
          title={node.locked ? "Unlock in the More tab before deleting" : "Delete"}
          className="flex h-8 flex-1 items-center justify-center gap-1 rounded-input border border-border text-xs font-semibold text-danger-text hover:bg-danger-soft disabled:opacity-40"
        >
          <Trash2 size={13} /> Remove
        </button>
      </div>

      {node.type === "heading" ? (
        <>
          <Field label="Heading text">
            <RichTextEditor key={node.id} node={node} />
          </Field>
          <AiTextActions node={node} projectId={projectId} />
          <Field label="Heading size">
            <select
              value={String(node.props?.level ?? "2").replace(/^h/i, "")}
              onChange={(event) => updateProps(node.id, { level: Number(event.target.value) })}
              className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm"
            >
              <option value="1">Extra large (Main page title)</option>
              <option value="2">Large (Section heading)</option>
              <option value="3">Medium (Card title)</option>
              <option value="4">Small title</option>
              <option value="5">Smaller label</option>
              <option value="6">Tiny label</option>
            </select>
          </Field>
        </>
      ) : null}

      {node.type === "text" ? (
        <>
          <Field label="Text">
            <RichTextEditor key={node.id} node={node} />
          </Field>
          <AiTextActions node={node} projectId={projectId} />
        </>
      ) : null}

      {node.type === "button" ? (
        <>
          <Field label="Button text">
            <input
              value={String(node.props?.label ?? "")}
              onChange={(event) => updateProps(node.id, { label: event.target.value }, { group: `label:${node.id}` })}
              className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm"
            />
          </Field>
          <Field label="Button look">
            <select
              value={String(node.props?.style ?? "solid")}
              onChange={(event) => updateProps(node.id, { style: event.target.value })}
              className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm"
            >
              <option value="solid">Filled button</option>
              <option value="outline">Outlined button</option>
              <option value="soft">Soft tinted button</option>
              <option value="plain">Text link</option>
            </select>
          </Field>
          <LinkPicker
            label="Where should this button go?"
            link={(node.props?.link ?? { type: "none" }) as LinkTarget}
            onChange={(next) => updateProps(node.id, { link: next })}
            navPages={navPages}
          />
        </>
      ) : null}

      {node.type === "list" ? (
        <Field label="Bullet points (one per line)">
          <textarea
            value={(Array.isArray(node.props?.items) ? (node.props?.items as unknown[]) : []).join("\n")}
            onChange={(event) =>
              updateProps(
                node.id,
                { items: event.target.value.split("\n").filter((line) => line.trim().length > 0) },
                { group: `items:${node.id}` },
              )
            }
            rows={5}
            className="w-full rounded-input border border-border bg-surface p-2 text-sm"
          />
        </Field>
      ) : null}

      {node.type === "image" ? (
        <>
          <AssetPickerField
            projectId={projectId}
            label="Picture"
            kind="image"
            currentId={String(node.props?.imageId ?? "")}
            onPick={(imageId, altFallback) =>
              updateProps(node.id, { imageId, alt: String(node.props?.alt ?? "") || altFallback })
            }
            onClear={() => updateProps(node.id, { imageId: null })}
            onAssetUploaded={onAssetUploaded}
          />
          <Field label="Short picture description (for accessibility)">
            <input
              value={String(node.props?.alt ?? "")}
              onChange={(event) => updateProps(node.id, { alt: event.target.value }, { group: `alt:${node.id}` })}
              placeholder="e.g. Freshly baked bread on a wooden table"
              className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm"
            />
          </Field>
        </>
      ) : null}

      {node.type === "divider" ? (
        <Field label="Line look">
          <select
            value={String(node.props?.style ?? "line")}
            onChange={(event) => updateProps(node.id, { style: event.target.value })}
            className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm"
          >
            <option value="line">Full line</option>
            <option value="dots">Dotted line</option>
            <option value="short">Short center line</option>
          </select>
        </Field>
      ) : null}

      {node.type === "spacer" ? (
        <Field label="Space height">
          <select
            value={String(node.props?.height ?? "32")}
            onChange={(event) => updateProps(node.id, { height: Number(event.target.value) })}
            className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm"
          >
            <option value="16">Small gap</option>
            <option value="32">Medium gap</option>
            <option value="64">Large gap</option>
            <option value="96">Extra large gap</option>
          </select>
        </Field>
      ) : null}

      {node.type === "video" ? (
        <div className="space-y-3">
          <AssetPickerField
            projectId={projectId}
            label="Uploaded video"
            kind="video"
            currentId={String(node.props?.videoId ?? "")}
            onPick={(videoId) => updateProps(node.id, { videoId })}
            onClear={() => updateProps(node.id, { videoId: null })}
            onAssetUploaded={onAssetUploaded}
          />
          <Field label="Or embed a YouTube or Vimeo link">
            <input
              type="url"
              value={videoUrl}
              onChange={(event) => updateProps(node.id, { url: event.target.value }, { group: `url:${node.id}` })}
              placeholder="https://youtube.com/watch?v=..."
              className={cn(
                "h-9 w-full rounded-input border bg-surface px-2 text-sm",
                videoInvalid ? "border-danger" : "border-border",
              )}
            />
            {videoInvalid ? (
              <p className="mt-1 text-[11px] text-danger-text">Enter a full YouTube or Vimeo link starting with https://.</p>
            ) : null}
          </Field>
        </div>
      ) : null}

      {node.type === "icon" ? (
        <Field label="Symbol name">
          <input
            value={String(node.props?.name ?? "star")}
            onChange={(event) => updateProps(node.id, { name: event.target.value }, { group: `icon:${node.id}` })}
            className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm"
          />
        </Field>
      ) : null}

      {node.type === "accordion-item" ? (
        <>
          <Field label="Question">
            <input
              value={String(node.props?.title ?? "")}
              onChange={(event) => updateProps(node.id, { title: event.target.value }, { group: `title:${node.id}` })}
              className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm"
            />
          </Field>
          <Field label="Answer">
            <textarea
              value={String(node.props?.text ?? "")}
              onChange={(event) => updateProps(node.id, { text: event.target.value }, { group: `answer:${node.id}` })}
              rows={3}
              className="w-full rounded-input border border-border bg-surface p-2 text-sm"
            />
          </Field>
          <Switch
            label="Expanded when page opens"
            checked={node.props?.open === true}
            onChange={(checked) => updateProps(node.id, { open: checked })}
          />
        </>
      ) : null}

      {node.type === "html" ? (
        <Field label="Custom widget or embed code">
          <textarea
            value={String(node.props?.html ?? "")}
            onChange={(event) => updateProps(node.id, { html: event.target.value }, { group: `html:${node.id}` })}
            rows={8}
            spellCheck={false}
            className="w-full rounded-input border border-border bg-surface p-2 font-mono text-xs"
          />
          <p className="mt-1 text-[11px] text-text-muted">Unsafe scripts are automatically stripped on save.</p>
        </Field>
      ) : null}

      {node.type === "section" ? (
        <>
          <Field label="Section name (shown in Layers)">
            <input
              value={String(node.props?.name ?? "")}
              onChange={(event) => updateProps(node.id, { name: event.target.value }, { group: `name:${node.id}` })}
              className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm"
            />
          </Field>
          <BackgroundChips node={node} />
        </>
      ) : null}

      {node.type === "smart" ? (
        <SmartFields
          node={node}
          projectId={projectId}
          navPages={navPages}
          selectedPart={selectedPart}
          onAssetUploaded={onAssetUploaded}
        />
      ) : null}

      {["container", "stack", "columns", "column", "grid", "accordion", "page"].includes(node.type) ? (
        <p className="rounded-input border border-border bg-surface-muted p-2.5 text-xs text-text-muted">
          Use the <strong>Design</strong> tab to change colours, spacing, or alignment for this{" "}
          {nodeTypeLabel(node.type).toLowerCase()}. Click any inner block in <strong>Layers</strong> to edit its text or image.
        </p>
      ) : null}
    </div>
  );
});

function AiTextActions({ node, projectId }: { node: ContentNode; projectId: string }) {
  const updateProps = useEditorStore((state) => state.updateProps);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const [credits, setCredits] = React.useState<number | null>(null);
  const presets = [
    { key: "Polish", instruction: "Rewrite this in a natural, plain way. Keep the same meaning and length." },
    { key: "Shorter", instruction: "Make this shorter without losing the important meaning." },
    { key: "Longer", instruction: "Make this a little longer with useful detail. Do not invent facts." },
    { key: "Fix grammar", instruction: "Fix spelling and grammar. Do not change the meaning." },
    { key: "Friendlier", instruction: "Make this friendlier and warmer. Keep it plain and short." },
  ];

  async function run(preset: (typeof presets)[number]) {
    if (busy) return;
    const text = richTextToPlain((node.props?.rich as RichNode | undefined) ?? String(node.props?.text ?? "")).trim();
    if (!text) {
      setMessage("Write some words above first.");
      return;
    }
    setBusy(preset.key);
    setMessage(null);
    const result = await improveEditorText({ projectId, text, instruction: preset.instruction });
    setBusy(null);
    if (!result.ok) {
      setMessage(result.message);
      return;
    }
    updateProps(node.id, { rich: richTextFromPlain(result.text), text: result.text });
    setCredits(result.credits);
    setMessage("Updated. You can Undo anytime.");
  }

  return (
    <div className="rounded-input border border-border bg-accent-soft p-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-accent-text">Improve wording with AI</span>
        {credits != null ? <span className="text-[11px] text-accent-text">{credits} credits</span> : null}
      </div>
      <div className="mt-1 flex flex-wrap gap-1">
        {presets.map((preset) => (
          <button
            key={preset.key}
            type="button"
            disabled={busy != null}
            onClick={() => void run(preset)}
            className="h-7 rounded-input border border-border bg-surface px-2 text-[11px] font-semibold text-text hover:bg-surface-muted disabled:opacity-50"
          >
            {busy === preset.key ? "Working…" : preset.key}
          </button>
        ))}
      </div>
      {message ? <p className="mt-1 text-[11px] text-text-muted">{message}</p> : null}
    </div>
  );
}

function isVideoAssetItem(item: EditorMediaItem): boolean {
  return Boolean(item.mime?.startsWith("video/")) || /\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(item.src);
}

function AssetPickerField({
  projectId,
  label,
  currentId,
  kind = "image",
  onPick,
  onClear,
  onAssetUploaded,
}: {
  projectId: string;
  label: string;
  currentId: string;
  kind?: "image" | "video";
  onPick: (assetId: string, altFallback: string) => void;
  onClear?: () => void;
  onAssetUploaded?: (item: EditorMediaItem) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [media, setMedia] = React.useState<EditorMediaItem[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  const [uploadError, setUploadError] = React.useState<string | null>(null);
  const [dragging, setDragging] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (!currentId || media.some((item) => item.id === currentId) || templateImageById(currentId)) return;
    let active = true;
    void listEditorMedia(projectId).then((items) => {
      if (active) setMedia(items);
    });
    return () => {
      active = false;
    };
  }, [currentId, projectId, media]);

  async function openPicker() {
    setOpen(true);
    setUploadError(null);
    setLoading(true);
    const items = await listEditorMedia(projectId);
    setMedia(items);
    setLoading(false);
  }

  async function uploadAsset(file: File) {
    if (uploading) return;
    setUploading(true);
    setUploadError(null);
    try {
      const fileIsVideo = file.type.startsWith("video/");
      if (kind === "video" && !fileIsVideo) {
        setUploadError("Please choose an MP4, WebM, or MOV video file.");
        return;
      }
      if (kind === "image" && fileIsVideo) {
        setUploadError("This slot accepts pictures (JPEG, PNG, or WebP). Use a Video block for videos.");
        return;
      }

      const body = new FormData();
      let width: number | undefined;
      let height: number | undefined;
      if (fileIsVideo) {
        if (!["video/mp4", "video/webm", "video/quicktime"].includes(file.type)) {
          setUploadError("Use an MP4, WebM, or MOV video.");
          return;
        }
        if (file.size > 25 * 1024 * 1024) {
          setUploadError("Use a video of 25 MB or less.");
          return;
        }
        body.append("file", file);
      } else {
        const processed = await processImageForUpload(file);
        width = processed.width;
        height = processed.height;
        body.append("file", new File([processed.blob], file.name, { type: processed.blob.type }));
        body.append("width", String(processed.width));
        body.append("height", String(processed.height));
      }

      const res = await fetch(`/api/projects/${projectId}/media`, { method: "POST", body });
      const json = (await res.json().catch(() => null)) as {
        media?: {
          id: string;
          path: string;
          alt?: string | null;
          width?: number | null;
          height?: number | null;
          mime?: string | null;
        };
        error?: string;
      } | null;

      if (!res.ok || !json?.media) {
        if (json?.error === "STORAGE_LIMIT_REACHED") {
          setUploadError("Your team storage limit has been reached. Upgrade your plan or remove unused assets.");
        } else if (json?.error === "FILE_TOO_LARGE") {
          setUploadError(fileIsVideo ? "That video is larger than 25 MB." : "That picture is larger than 5 MB.");
        } else {
          setUploadError("Could not upload that asset. Check the file format and try again.");
        }
        return;
      }

      const created: EditorMediaItem = {
        id: String(json.media.id),
        src: publicMediaUrl(String(json.media.path)),
        alt: String(json.media.alt ?? file.name.replace(/\.[a-z0-9]+$/i, "")),
        width: json.media.width ?? width,
        height: json.media.height ?? height,
        mime: json.media.mime ?? file.type,
      };
      setMedia((prev) => [created, ...prev.filter((item) => item.id !== created.id)]);
      onAssetUploaded?.(created);
      onPick(created.id, created.alt);
      setOpen(false);
    } catch {
      setUploadError(
        kind === "video"
          ? "Could not add that video. Use an MP4, WebM, or MOV file up to 25 MB."
          : "Could not add that picture. Use a JPEG, PNG, or WebP file up to 5 MB.",
      );
    } finally {
      setUploading(false);
    }
  }

  const current = media.find((item) => item.id === currentId);
  const builtin = kind === "image" && currentId ? templateImageById(currentId) : null;
  const previewSrc = current?.src ?? builtin?.src;
  const previewAlt = current?.alt || builtin?.alt || "";
  const visibleMedia = media.filter((item) => (kind === "video" ? isVideoAssetItem(item) : !isVideoAssetItem(item)));
  const titleText = kind === "video" ? "Choose or upload a video" : "Choose or upload a picture";
  const acceptAttr = kind === "video" ? "video/mp4,video/webm,video/quicktime" : "image/jpeg,image/png,image/webp";

  return (
    <Field label={label}>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => void openPicker()}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-input border border-border bg-surface p-2 text-left hover:border-primary"
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-input bg-surface-muted text-text-muted">
            {previewSrc ? (
              kind === "video" || (current && isVideoAssetItem(current)) ? (
                <Film size={18} />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={previewSrc} alt={previewAlt} className="h-full w-full object-cover" />
              )
            ) : kind === "video" ? (
              <Film size={18} />
            ) : (
              <ImageIcon size={18} />
            )}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-xs font-semibold text-text">
              {current
                ? current.alt || (kind === "video" ? "Video selected" : "Picture selected")
                : builtin
                  ? "Included picture"
                  : kind === "video"
                    ? "Choose a video"
                    : "Choose a picture"}
            </span>
            <span className="block text-[11px] text-text-muted">
              {currentId ? "Change or upload new" : "From Assets or upload now"}
            </span>
          </span>
        </button>
        {currentId && onClear ? (
          <button
            type="button"
            onClick={onClear}
            className="flex h-11 w-9 shrink-0 items-center justify-center rounded-input border border-border text-text-muted hover:bg-surface-muted hover:text-danger-text"
            aria-label={kind === "video" ? "Remove video" : "Remove picture"}
            title={kind === "video" ? "Remove video" : "Remove picture"}
          >
            <Trash2 size={14} />
          </button>
        ) : null}
      </div>
      {currentId && !current && !builtin ? (
        <p className="mt-1 text-[11px] text-text-muted">
          {kind === "video"
            ? "Loading video or missing from Assets. Choose or upload another one."
            : "This picture is not in your Assets yet. Choose or upload one."}
        </p>
      ) : null}

      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="choose-asset-title"
          onClick={() => setOpen(false)}
        >
          <div
            className="flex max-h-[84vh] w-full max-w-3xl flex-col rounded-card border border-border bg-surface p-4 shadow-card"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
              <div>
                <h2 id="choose-asset-title" className="text-h2">{titleText}</h2>
                <p className="text-xs text-text-muted">
                  Anything uploaded here is automatically saved to your website&apos;s Assets library.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={acceptAttr}
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void uploadAsset(file);
                    event.target.value = "";
                  }}
                />
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-input bg-primary px-3 text-sm font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-50"
                >
                  <Upload size={15} />
                  {uploading ? "Uploading…" : kind === "video" ? "Upload video" : "Upload picture"}
                </button>
                <Link
                  href={`/dashboard/projects/${projectId}/assets`}
                  className="inline-flex h-9 items-center rounded-input border border-border px-3 text-sm font-semibold text-text hover:bg-surface-muted"
                >
                  Open Assets
                </Link>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="h-9 rounded-input border border-border px-3 text-sm font-semibold text-text hover:bg-surface-muted"
                >
                  Close
                </button>
              </div>
            </div>

            {uploadError ? (
              <p role="alert" className="mt-3 rounded-input border border-danger bg-danger-soft px-3 py-2 text-xs font-medium text-danger-text">
                {uploadError}
              </p>
            ) : null}

            <div
              className="mt-3 min-h-0 flex-1 overflow-auto"
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                const file = event.dataTransfer.files?.[0];
                if (file) void uploadAsset(file);
              }}
            >
              {loading ? (
                <p className="py-8 text-center text-sm text-text-muted">Loading your Assets…</p>
              ) : visibleMedia.length === 0 ? (
                <div
                  className={cn(
                    "flex flex-col items-center justify-center rounded-card border-2 border-dashed px-6 py-12 text-center transition-colors",
                    dragging ? "border-primary bg-primary-soft/50" : "border-border bg-surface-muted",
                  )}
                >
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-surface text-primary shadow-card">
                    <Upload size={22} />
                  </div>
                  <h3 className="mt-3 text-base font-semibold text-text">
                    {kind === "video" ? "No videos uploaded yet" : "No pictures uploaded yet"}
                  </h3>
                  <p className="mt-1 max-w-sm text-xs text-text-muted">
                    {kind === "video"
                      ? "Upload an MP4, WebM, or MOV video here (up to 25 MB). It will be saved to Assets and added straight to this block."
                      : "Upload a JPEG, PNG, or WebP picture here (up to 5 MB). It will be saved to Assets and placed on your page right away."}
                  </p>
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                    className="mt-4 inline-flex h-10 items-center gap-2 rounded-input bg-primary px-4 text-sm font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-50"
                  >
                    <Upload size={16} />
                    {uploading ? "Uploading…" : kind === "video" ? "Choose a video to upload" : "Choose a picture to upload"}
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <div
                    className={cn(
                      "rounded-input border border-dashed px-3 py-2 text-center text-xs text-text-muted transition-colors",
                      dragging ? "border-primary bg-primary-soft/40 text-text" : "border-border bg-surface-muted/60",
                    )}
                  >
                    Drag and drop a {kind === "video" ? "video (MP4, WebM, MOV up to 25 MB)" : "picture (JPEG, PNG, WebP up to 5 MB)"} anywhere here to upload and select it.
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
                    {visibleMedia.map((item) => {
                      const isVid = isVideoAssetItem(item);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            onPick(item.id, item.alt);
                            setOpen(false);
                          }}
                          className={cn(
                            "overflow-hidden rounded-input border bg-surface-muted text-left hover:border-primary",
                            item.id === currentId ? "border-primary ring-2 ring-primary" : "border-border",
                          )}
                        >
                          {isVid ? (
                            <video
                              src={item.src}
                              muted
                              playsInline
                              preload="metadata"
                              className="aspect-[4/3] w-full bg-black object-cover"
                            />
                          ) : (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={item.src} alt={item.alt} className="aspect-[4/3] w-full object-cover" />
                          )}
                          <span className="block truncate px-2 py-1 text-xs text-text">
                            {item.alt || (isVid ? "Video" : "Picture")}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </Field>
  );
}

function PageBasicsPanel({
  projectId,
  pageId,
  pageTitle,
  pagePath,
  initialShowInMenu,
  initialSeoTitle,
  initialSeoDescription,
  onUpdated,
}: {
  projectId: string;
  pageId: string;
  pageTitle: string;
  pagePath: string;
  initialShowInMenu: boolean;
  initialSeoTitle: string;
  initialSeoDescription: string;
  onUpdated?: (patch: {
    title: string;
    path: string;
    showInMenu: boolean;
    seoTitle?: string;
    seoDescription?: string;
  }) => void;
}) {
  const content = useEditorStore((state) => state.content);
  const [title, setTitle] = React.useState(() => pageTitle || String(content.meta?.title ?? "").trim());
  const [path, setPath] = React.useState(pagePath);
  const [showInMenu, setShowInMenu] = React.useState(initialShowInMenu);
  const [seoTitle, setSeoTitle] = React.useState(initialSeoTitle);
  const [seoDescription, setSeoDescription] = React.useState(initialSeoDescription);
  const [busy, setBusy] = React.useState(false);
  const [aiBusy, setAiBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{ ok: boolean; text: string } | null>(null);

  async function suggestSeo() {
    if (aiBusy) return;
    setAiBusy(true);
    setFeedback(null);
    try {
      const res = await suggestPageSeoWithAi({
        projectId,
        pageId,
        pageTitle: title.trim() || pageTitle,
        pagePath: path,
      });
      if (!res.ok) {
        setFeedback({ ok: false, text: res.message });
        return;
      }
      setSeoTitle(res.seoTitle);
      setSeoDescription(res.seoDescription);
      setFeedback({ ok: true, text: "Suggested search text added — click Save to apply." });
    } catch {
      setFeedback({ ok: false, text: "Could not suggest search copy right now." });
    } finally {
      setAiBusy(false);
    }
  }

  async function save(nextShowInMenu = showInMenu) {
    if (busy) return;
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setFeedback({ ok: false, text: "Give the page a title before saving." });
      return;
    }
    setBusy(true);
    setFeedback(null);
    const result = await updatePageBasics({
      projectId,
      pageId,
      title: trimmedTitle,
      path,
      showInMenu: nextShowInMenu,
      seoTitle,
      seoDescription,
    });
    setBusy(false);
    if (!result.ok) {
      setFeedback({ ok: false, text: result.message });
      return;
    }
    const resolvedTitle = result.title ?? trimmedTitle;
    const resolvedPath = result.path ?? path;
    const resolvedMenu = result.showInMenu ?? nextShowInMenu;
    const resolvedSeoTitle = result.seoTitle ?? seoTitle;
    const resolvedSeoDesc = result.seoDescription ?? seoDescription;
    setPath(resolvedPath);
    setShowInMenu(resolvedMenu);
    setSeoTitle(resolvedSeoTitle);
    setSeoDescription(resolvedSeoDesc);
    onUpdated?.({
      title: resolvedTitle,
      path: resolvedPath,
      showInMenu: resolvedMenu,
      seoTitle: resolvedSeoTitle,
      seoDescription: resolvedSeoDesc,
    });
    setFeedback({ ok: true, text: "Page settings saved." });
    setTimeout(() => setFeedback(null), 2500);
  }

  return (
    <section className="rounded-input border border-border bg-surface p-2.5">
      <h3 className="text-sm font-semibold text-text">Page name, top menu &amp; SEO</h3>
      <div className="mt-2 space-y-2">
        <Field label="Page title (also shown in top menu)">
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="e.g. Home or Services"
            className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm text-text outline-none focus:border-primary"
          />
        </Field>
        <Field label="Web address (URL path)">
          <div className="flex items-center gap-1.5">
            <span className="flex items-center text-xs text-text-muted">/</span>
            <input
              value={path.replace(/^\/+/, "")}
              onChange={(event) => setPath("/" + event.target.value.replace(/^\/+/, ""))}
              placeholder="about"
              className="h-9 flex-1 rounded-input border border-border bg-surface px-2 text-sm text-text outline-none focus:border-primary"
            />
          </div>
        </Field>
        <Switch
          label="Show in top navigation menu"
          checked={showInMenu}
          onChange={(checked) => {
            setShowInMenu(checked);
            void save(checked);
          }}
        />
        <div className="space-y-2 border-t border-border pt-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-text">Search appearance</span>
            <button
              type="button"
              onClick={() => void suggestSeo()}
              disabled={aiBusy}
              className="inline-flex h-7 items-center gap-1 rounded-input border border-border bg-surface-muted px-2 text-[11px] font-semibold text-text hover:bg-surface disabled:opacity-50"
            >
              <Sparkles size={12} strokeWidth={1.75} aria-hidden />
              {aiBusy ? "Writing…" : "Write with AI"}
            </button>
          </div>
          <Field label={`Search title (${seoTitle.length}/60)`}>
            <input
              value={seoTitle}
              maxLength={60}
              onChange={(event) => setSeoTitle(event.target.value)}
              placeholder={title || "Use default page title"}
              className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm text-text outline-none focus:border-primary"
            />
          </Field>
          <Field label={`Search description (${seoDescription.length}/160)`}>
            <textarea
              value={seoDescription}
              maxLength={160}
              rows={2}
              onChange={(event) => setSeoDescription(event.target.value)}
              placeholder="Short summary for Google & social links"
              className="w-full rounded-input border border-border bg-surface p-2 text-sm text-text outline-none focus:border-primary"
            />
          </Field>
        </div>
        <button
          type="button"
          onClick={() => void save(showInMenu)}
          disabled={busy}
          className="h-8 rounded-input border border-border bg-surface px-3 text-xs font-semibold text-text hover:bg-surface-muted disabled:opacity-50"
        >
          {busy ? "Saving…" : "Save page settings"}
        </button>
        {feedback ? (
          <p className={cn("mt-1 text-[11px]", feedback.ok ? "text-primary" : "text-danger-text")}>{feedback.text}</p>
        ) : null}
      </div>
    </section>
  );
}

const FONT_GROUPS: Array<{ category: "sans" | "display" | "serif" | "mono"; label: string }> = [
  { category: "sans", label: "Clean & Modern Sans" },
  { category: "display", label: "Display & Expressive" },
  { category: "serif", label: "Editorial & Classic Serif" },
  { category: "mono", label: "Monospace" },
];

const HEADER_STYLE_OPTIONS = [
  { id: "classic", label: "Classic (logo left, menu right)" },
  { id: "centered", label: "Centered (stacked logo & menu)" },
  { id: "split", label: "Split bar (tinted menu pill)" },
  { id: "minimal", label: "Minimal (compact uppercase)" },
  { id: "overlay", label: "Frosted bar (translucent blur)" },
];

const SOCIAL_NETWORK_OPTIONS = [
  "Instagram",
  "Facebook",
  "LinkedIn",
  "X",
  "YouTube",
  "TikTok",
  "WhatsApp",
  "Website",
];

function FontCatalogSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (fontId: string) => void;
}) {
  const known = GOOGLE_FONT_CATALOG.some((item) => item.id === value);
  return (
    <Field label={label}>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-9 w-full rounded-input border border-border bg-surface px-2 text-xs font-medium text-text outline-none focus:border-primary"
      >
        {!known && value ? <option value={value}>{value}</option> : null}
        {FONT_GROUPS.map((group) => (
          <optgroup key={group.category} label={group.label}>
            {GOOGLE_FONT_CATALOG.filter((item) => item.category === group.category).map((item) => (
              <option key={item.id} value={item.id}>
                {item.id}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </Field>
  );
}

function SiteStyleAndChromePanel({
  projectId,
  theme,
  business,
  chromeFocus,
  onThemeChange,
  onBusinessChange,
}: {
  projectId: string;
  theme: Theme;
  business: CanvasBusiness;
  chromeFocus?: { area: "header" | "footer" | "site"; seq: number } | null;
  onThemeChange?: (next: Theme) => void;
  onBusinessChange?: (next: CanvasBusiness) => void;
}) {
  const [manualTab, setManualTab] = React.useState<{ seq: number; tab: "chrome" | "style" } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [dirty, setDirty] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{ ok: boolean; text: string } | null>(null);
  const detailsRef = React.useRef<HTMLDetailsElement>(null);
  const headerRef = React.useRef<HTMLDivElement>(null);
  const footerRef = React.useRef<HTMLDivElement>(null);

  const focusSeq = chromeFocus?.seq ?? 0;
  const sectionTab: "chrome" | "style" =
    manualTab?.seq === focusSeq
      ? manualTab.tab
      : chromeFocus?.area === "site"
        ? "style"
        : "chrome";

  React.useEffect(() => {
    if (!chromeFocus) return;
    if (detailsRef.current) detailsRef.current.open = true;
    const target = chromeFocus.area === "footer" ? footerRef.current : headerRef.current;
    window.setTimeout(() => {
      target?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 60);
  }, [chromeFocus]);

  const resolvedColors = resolveThemeColors(theme);
  const headingFont = theme.fonts?.heading?.id || "Plus Jakarta Sans";
  const bodyFont = theme.fonts?.body?.id || "Figtree";
  const fontScale = theme.fonts?.scale ?? "comfortable";
  const headerStyle = theme.header?.style ?? "classic";
  const buttonShape = theme.design?.buttonShape ?? theme.buttons?.shape ?? "soft";
  const rhythm = theme.design?.rhythm ?? "even";
  const corners = theme.corners ?? "soft";
  const density = theme.density ?? "comfortable";
  const socialLinks = business.socialLinks ?? [];

  function patchTheme(patch: Partial<Theme>) {
    const next: Theme = {
      ...theme,
      version: 2,
      colors: {
        primary: resolvedColors.primary,
        accent: resolvedColors.accent,
        background: resolvedColors.background,
        text: resolvedColors.text,
        soft: resolvedColors.soft,
        ...theme.colors,
        ...patch.colors,
      },
      fonts: {
        heading: patch.fonts?.heading ?? theme.fonts?.heading ?? { id: headingFont, weight: 700 },
        body: patch.fonts?.body ?? theme.fonts?.body ?? { id: bodyFont, weight: 400 },
        scale: patch.fonts?.scale ?? fontScale,
      },
      header: {
        ...theme.header,
        ...patch.header,
      },
      design: {
        ...theme.design,
        ...patch.design,
      },
      buttons: {
        ...theme.buttons,
        ...(patch.design?.buttonShape ? { shape: patch.design.buttonShape } : {}),
        ...patch.buttons,
      },
      ...("corners" in patch ? { corners: patch.corners } : {}),
      ...("density" in patch ? { density: patch.density } : {}),
    };
    setDirty(true);
    onThemeChange?.(next);
  }

  function patchBusiness(patch: Partial<CanvasBusiness>) {
    const next: CanvasBusiness = { ...business, ...patch };
    setDirty(true);
    onBusinessChange?.(next);
  }

  async function saveAll() {
    if (busy) return;
    setBusy(true);
    setFeedback(null);
    const result = await saveEditorSiteSettings({
      projectId,
      theme,
      business: {
        name: business.name,
        tagline: business.tagline ?? "",
        phone: business.phone ?? "",
        email: business.email ?? "",
        address: business.address ?? "",
        hours: business.hours ?? "",
        socialLinks,
      },
    });
    setBusy(false);
    if (!result.ok) {
      setFeedback({ ok: false, text: result.message });
      return;
    }
    setDirty(false);
    setFeedback({ ok: true, text: "Site header, footer & style saved." });
    setTimeout(() => setFeedback(null), 2500);
  }

  return (
    <details ref={detailsRef} className="group rounded-input border border-border bg-surface" open={dirty || Boolean(chromeFocus)}>
      <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 px-2.5 text-sm font-semibold text-text [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-1.5">
          <Palette size={14} className="text-primary" />
          Header, footer & site design
        </span>
        <span className="flex items-center gap-1.5">
          {dirty ? <span className="text-[10px] font-bold text-primary">Unsaved</span> : null}
          <ChevronDown size={14} className="-rotate-90 text-text-muted transition-transform group-open:rotate-0" />
        </span>
      </summary>

      <div className="space-y-3 border-t border-border p-2.5">
        <div className="grid grid-cols-2 gap-1 rounded-input border border-border bg-surface-muted p-0.5">
          <button
            type="button"
            onClick={() => setManualTab({ seq: focusSeq, tab: "chrome" })}
            className={cn(
              "flex h-8 items-center justify-center gap-1 rounded text-xs font-semibold",
              sectionTab === "chrome" ? "bg-surface text-text shadow-card" : "text-text-muted hover:text-text",
            )}
          >
            Header & Footer
          </button>
          <button
            type="button"
            onClick={() => setManualTab({ seq: focusSeq, tab: "style" })}
            className={cn(
              "flex h-8 items-center justify-center gap-1 rounded text-xs font-semibold",
              sectionTab === "style" ? "bg-surface text-text shadow-card" : "text-text-muted hover:text-text",
            )}
          >
            <Type size={13} /> Fonts & Colors
          </button>
        </div>

        {sectionTab === "chrome" ? (
          <div className="space-y-3">
            <div ref={headerRef} id="gs-header-layout" className="space-y-2 rounded-input border border-border p-2">
              <p className="text-[11px] font-bold uppercase tracking-wide text-text-muted">Top navigation bar</p>
              <Field label="Bar layout">
                <select
                  value={headerStyle}
                  onChange={(event) => patchTheme({ header: { style: event.target.value } })}
                  className="h-9 w-full rounded-input border border-border bg-surface px-2 text-xs font-medium text-text"
                >
                  {HEADER_STYLE_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </Field>
              <p className="text-[11px] text-text-muted">
                Menu links follow your published pages. Hide or rename pages above, or{" "}
                <Link href={`/dashboard/projects/${projectId}/pages`} className="font-semibold text-primary underline underline-offset-2">
                  reorder all pages
                </Link>
                .
              </p>
            </div>

            <div ref={footerRef} id="gs-footer-details" className="space-y-2 rounded-input border border-border p-2">
              <p className="text-[11px] font-bold uppercase tracking-wide text-text-muted">Brand & footer info</p>
              <Field label="Site / business name">
                <input
                  value={business.name}
                  maxLength={60}
                  onChange={(event) => patchBusiness({ name: event.target.value })}
                  className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm text-text"
                />
              </Field>
              <Field label="Short tagline (header & footer)">
                <input
                  value={business.tagline ?? ""}
                  maxLength={120}
                  onChange={(event) => patchBusiness({ tagline: event.target.value })}
                  placeholder="e.g. Fresh pastries baked every morning"
                  className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm text-text"
                />
              </Field>
              <Field label="Phone">
                <input
                  value={business.phone ?? ""}
                  maxLength={40}
                  onChange={(event) => patchBusiness({ phone: event.target.value })}
                  placeholder="+1 555 000 0000"
                  className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm text-text"
                />
              </Field>
              <Field label="Email">
                <input
                  type="email"
                  value={business.email ?? ""}
                  maxLength={200}
                  onChange={(event) => patchBusiness({ email: event.target.value })}
                  placeholder="hello@example.com"
                  className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm text-text"
                />
              </Field>
              <Field label="Address">
                <input
                  value={business.address ?? ""}
                  maxLength={200}
                  onChange={(event) => patchBusiness({ address: event.target.value })}
                  placeholder="Street, city"
                  className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm text-text"
                />
              </Field>
              <Field label="Opening hours">
                <input
                  value={business.hours ?? ""}
                  maxLength={120}
                  onChange={(event) => patchBusiness({ hours: event.target.value })}
                  placeholder="Mon–Sat 8am–6pm"
                  className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm text-text"
                />
              </Field>

              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-text">Footer social links</span>
                  <button
                    type="button"
                    onClick={() =>
                      patchBusiness({
                        socialLinks: [...socialLinks, { network: "Instagram", url: "https://" }],
                      })
                    }
                    className="inline-flex h-6 items-center gap-1 rounded border border-border bg-surface px-2 text-[11px] font-semibold text-primary hover:bg-surface-muted"
                  >
                    <Plus size={12} /> Add link
                  </button>
                </div>
                {socialLinks.map((link, idx) => (
                  <div key={idx} className="flex items-center gap-1">
                    <select
                      aria-label="Social network"
                      value={link.network}
                      onChange={(event) =>
                        patchBusiness({
                          socialLinks: socialLinks.map((item, i) =>
                            i === idx ? { ...item, network: event.target.value } : item,
                          ),
                        })
                      }
                      className="h-8 w-24 shrink-0 rounded-input border border-border bg-surface px-1.5 text-xs"
                    >
                      {SOCIAL_NETWORK_OPTIONS.map((net) => (
                        <option key={net} value={net}>
                          {net}
                        </option>
                      ))}
                    </select>
                    <input
                      value={link.url}
                      onChange={(event) =>
                        patchBusiness({
                          socialLinks: socialLinks.map((item, i) =>
                            i === idx ? { ...item, url: event.target.value } : item,
                          ),
                        })
                      }
                      placeholder="https://..."
                      className="h-8 min-w-0 flex-1 rounded-input border border-border bg-surface px-2 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        patchBusiness({
                          socialLinks: socialLinks.filter((_, i) => i !== idx),
                        })
                      }
                      aria-label="Remove social link"
                      className="flex h-8 w-7 shrink-0 items-center justify-center rounded text-text-muted hover:bg-danger-soft hover:text-danger-text"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="space-y-2 rounded-input border border-border p-2">
              <p className="text-[11px] font-bold uppercase tracking-wide text-text-muted">Google Fonts (56 fonts)</p>
              <FontCatalogSelect
                label="Heading font"
                value={headingFont}
                onChange={(id) =>
                  patchTheme({
                    fonts: {
                      heading: { id, weight: 700 },
                      body: theme.fonts?.body ?? { id: bodyFont, weight: 400 },
                      scale: fontScale,
                    },
                  })
                }
              />
              <FontCatalogSelect
                label="Body font"
                value={bodyFont}
                onChange={(id) =>
                  patchTheme({
                    fonts: {
                      heading: theme.fonts?.heading ?? { id: headingFont, weight: 700 },
                      body: { id, weight: 400 },
                      scale: fontScale,
                    },
                  })
                }
              />
              <Field label="Text size scale">
                <select
                  value={fontScale}
                  onChange={(event) =>
                    patchTheme({
                      fonts: {
                        heading: theme.fonts?.heading ?? { id: headingFont, weight: 700 },
                        body: theme.fonts?.body ?? { id: bodyFont, weight: 400 },
                        scale: event.target.value as "compact" | "comfortable" | "large",
                      },
                    })
                  }
                  className="h-9 w-full rounded-input border border-border bg-surface px-2 text-xs"
                >
                  <option value="compact">Compact</option>
                  <option value="comfortable">Comfortable</option>
                  <option value="large">Large</option>
                </select>
              </Field>
            </div>

            <div className="space-y-2 rounded-input border border-border p-2">
              <p className="text-[11px] font-bold uppercase tracking-wide text-text-muted">Site colours</p>
              <div className="grid grid-cols-2 gap-2">
                {([
                  { key: "primary", label: "Brand" },
                  { key: "accent", label: "Accent" },
                  { key: "background", label: "Background" },
                  { key: "soft", label: "Soft tint" },
                  { key: "text", label: "Text" },
                ] as const).map(({ key, label }) => (
                  <label key={key} className="flex items-center gap-2 rounded-input border border-border bg-surface px-2 py-1 text-xs">
                    <input
                      type="color"
                      value={resolvedColors[key]}
                      onChange={(event) => patchTheme({ colors: { [key]: event.target.value } })}
                      className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
                    />
                    <span className="truncate font-medium text-text">{label}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="space-y-2 rounded-input border border-border p-2">
              <p className="text-[11px] font-bold uppercase tracking-wide text-text-muted">Shape & rhythm</p>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Corners">
                  <select
                    value={corners}
                    onChange={(event) => patchTheme({ corners: event.target.value as Theme["corners"] })}
                    className="h-8 w-full rounded-input border border-border bg-surface px-2 text-xs"
                  >
                    {DESIGN_OPTIONS.corners.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Buttons">
                  <select
                    value={buttonShape}
                    onChange={(event) =>
                      patchTheme({
                        design: { buttonShape: event.target.value as "square" | "soft" | "round" | "pill" },
                      })
                    }
                    className="h-8 w-full rounded-input border border-border bg-surface px-2 text-xs"
                  >
                    {DESIGN_OPTIONS.buttons.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Spacing">
                  <select
                    value={density}
                    onChange={(event) => patchTheme({ density: event.target.value as Theme["density"] })}
                    className="h-8 w-full rounded-input border border-border bg-surface px-2 text-xs"
                  >
                    {DESIGN_OPTIONS.density.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Section rhythm">
                  <select
                    value={rhythm}
                    onChange={(event) =>
                      patchTheme({
                        design: { rhythm: event.target.value as "even" | "alternate" | "tinted" | "bold" },
                      })
                    }
                    className="h-8 w-full rounded-input border border-border bg-surface px-2 text-xs"
                  >
                    {DESIGN_OPTIONS.rhythm.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => void saveAll()}
          disabled={busy}
          className="h-9 w-full rounded-input bg-primary px-3 text-xs font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-50"
        >
          {busy ? "Saving site settings…" : "Save header, footer & style"}
        </button>
        {feedback ? (
          <p className={cn("text-[11px]", feedback.ok ? "text-primary" : "text-danger-text")}>{feedback.text}</p>
        ) : null}
      </div>
    </details>
  );
}

function starterItemForKind(kind: string): Record<string, unknown> {
  switch (kind) {
    case "faq":
      return { title: "New question", text: "Write a clear, helpful answer here." };
    case "pricing":
      return { title: "Standard plan", price: "$29/mo", text: "Great for small teams.", features: ["Core feature 1", "Email support"] };
    case "testimonials":
      return { quote: "“Friendly team and great service from start to finish.”", author: "Happy customer" };
    case "team":
      return { name: "Alex Morgan", role: "Team member", text: "Short bio goes here." };
    case "stats":
      return { value: "100%", title: "Customer care", text: "Dedicated local support." };
    case "menu":
      return { title: "New dish", price: "$12", text: "Fresh seasonal ingredients." };
    case "gallery":
      return { title: "Project photo", text: "Short caption." };
    case "steps":
      return { title: "Next step", text: "Describe what happens in this step." };
    case "showcase":
      return {
        title: "Featured item",
        category: "Featured",
        badge: "",
        role: "Subtitle or stage",
        year: "2026",
        price: "",
        text: "Describe what makes this project, product, service, or company stand out.",
        details: "",
        features: ["Key highlight 1", "Key highlight 2"],
        imageId: null,
        buttonLabel: "Learn more",
        buttonLink: { type: "none" },
        highlighted: false,
      };
    default:
      return { title: "New item", text: "Write a short description here." };
  }
}

function SmartFields({
  node,
  projectId,
  navPages,
  selectedPart,
  onAssetUploaded,
}: {
  node: ContentNode;
  projectId: string;
  navPages: NavPageOption[];
  selectedPart: SelectedPart | null;
  onAssetUploaded?: (item: EditorMediaItem) => void;
}) {
  const updateProps = useEditorStore((state) => state.updateProps);
  const select = useEditorStore((state) => state.select);
  const unpackSmartSection = useEditorStore((state) => state.unpackSmartSection);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [openItemIdx, setOpenItemIdx] = React.useState<number | null>(0);
  const [subFieldError, setSubFieldError] = React.useState<string | null>(null);

  const props = node.props ?? {};
  const kind = String(props.kind ?? "");
  const layoutOptions = SMART_LAYOUT_OPTIONS[kind];
  const canUnpack = kind !== "contact-form" && kind !== "subscribe-form" && kind !== "newsletter" && !node.locked;

  // Scroll smoothly to focused sub-layer input when clicked in Canvas or Layers tree
  React.useEffect(() => {
    if (!selectedPart || !containerRef.current) return;
    const selector =
      typeof selectedPart.itemIndex === "number"
        ? `[data-smart-item="${selectedPart.itemIndex}"]`
        : selectedPart.fieldKey
          ? `[data-smart-field="${selectedPart.fieldKey}"]`
          : null;
    if (!selector) return;
    const el = containerRef.current.querySelector<HTMLElement>(selector);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [selectedPart]);

  const supportsPicture =
    kind === "hero" || kind === "image-text" || (typeof props.imageId === "string" && props.imageId.length > 0);
  const supportsPrimaryButton =
    kind === "hero" || kind === "cta" || kind === "image-text" || typeof props.buttonLabel === "string";
  const supportsSecondaryButton =
    typeof props.button2Label === "string" && props.button2Label.length > 0;
  const rawItems = Array.isArray(props.items) ? (props.items as Array<Record<string, unknown>>) : null;

  const textKeys = ["eyebrow", "heading", "subheading", "text"] as const;

  function updateItem(idx: number, patch: Record<string, unknown>, groupSuffix: string) {
    if (!rawItems) return;
    const next = rawItems.map((item, i) => (i === idx ? { ...item, ...patch } : item));
    updateProps(node.id, { items: next }, { group: `smart-item:${node.id}:${idx}:${groupSuffix}` });
  }

  function removeItem(idx: number) {
    if (!rawItems) return;
    const next = rawItems.filter((_, i) => i !== idx);
    updateProps(node.id, { items: next });
  }

  function moveItem(idx: number, dir: -1 | 1) {
    if (!rawItems) return;
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= rawItems.length) return;
    const next = [...rawItems];
    const [moved] = next.splice(idx, 1);
    if (moved) next.splice(nextIdx, 0, moved);
    updateProps(node.id, { items: next });
    setOpenItemIdx(nextIdx);
  }

  function addItem() {
    const starter = starterItemForKind(kind);
    const next = [...(rawItems ?? []), starter];
    updateProps(node.id, { items: next });
    setOpenItemIdx(next.length - 1);
  }

  const effectiveOpenItem =
    typeof selectedPart?.itemIndex === "number" ? selectedPart.itemIndex : openItemIdx;

  return (
    <div ref={containerRef} className="space-y-3">
      {selectedPart ? (
        <div className="flex items-center justify-between gap-2 rounded-input border border-primary/40 bg-primary-soft px-2.5 py-2 text-xs">
          <span className="truncate font-semibold text-text">
            Focused:{" "}
            {typeof selectedPart.itemIndex === "number"
              ? `Item ${selectedPart.itemIndex + 1}`
              : SMART_PROP_LABELS[selectedPart.fieldKey ?? ""]?.label ?? selectedPart.partKey}
          </span>
          <button
            type="button"
            onClick={() => select(node.id)}
            className="shrink-0 text-[11px] font-semibold text-primary underline underline-offset-2"
          >
            Whole section
          </button>
        </div>
      ) : (
        <p className="rounded-input bg-accent-soft p-2 text-xs text-accent-text">
          Edit the words, photos, buttons, and cards below. Change colours or spacing in the <strong>Design</strong> tab.
        </p>
      )}

      {layoutOptions ? (
        <Field label="Layout style">
          <select
            value={String(props.layout ?? layoutOptions[0]?.value ?? "")}
            onChange={(event) => updateProps(node.id, { layout: event.target.value })}
            className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm"
          >
            {layoutOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </Field>
      ) : null}

      {textKeys.map((key) => {
        const val = props[key];
        const showAlways =
          key === "heading" ||
          (key === "subheading" && (kind === "hero" || kind === "cta" || kind === "subscribe-form" || kind === "showcase")) ||
          (key === "eyebrow" && (kind === "subscribe-form" || kind === "showcase"));
        if (!showAlways && (val === undefined || val === null || val === "")) return null;
        const meta = SMART_PROP_LABELS[key] ?? { label: key };
        const strVal = typeof val === "string" ? val : "";
        const isFocused = selectedPart?.fieldKey === key;
        return (
          <div
            key={key}
            data-smart-field={key}
            className={cn(isFocused && "rounded-input ring-2 ring-primary/50 p-1 -m-1")}
          >
            <Field label={meta.label}>
              {meta.multiline || strVal.length > 75 ? (
                <textarea
                  value={strVal}
                  onChange={(event) =>
                    updateProps(node.id, { [key]: event.target.value }, { group: `smart:${node.id}:${key}` })
                  }
                  rows={3}
                  className="w-full rounded-input border border-border bg-surface p-2 text-sm"
                />
              ) : (
                <input
                  value={strVal}
                  onChange={(event) =>
                    updateProps(node.id, { [key]: event.target.value }, { group: `smart:${node.id}:${key}` })
                  }
                  className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm"
                />
              )}
            </Field>
          </div>
        );
      })}

      {supportsPicture ? (
        <div
          data-smart-field="imageId"
          className={cn(selectedPart?.fieldKey === "imageId" && "rounded-input ring-2 ring-primary/50 p-1 -m-1")}
        >
          <AssetPickerField
            projectId={projectId}
            label="Section picture"
            kind="image"
            currentId={typeof props.imageId === "string" ? props.imageId : ""}
            onPick={(imageId) => updateProps(node.id, { imageId })}
            onClear={() => updateProps(node.id, { imageId: null })}
            onAssetUploaded={onAssetUploaded}
          />
        </div>
      ) : null}

      {supportsPrimaryButton ? (
        <div
          data-smart-field="buttonLabel"
          className={cn(
            "space-y-2 rounded-input border border-border p-2.5",
            selectedPart?.fieldKey === "buttonLabel" && "ring-2 ring-primary/50",
          )}
        >
          <Field label="Primary button text">
            <input
              value={typeof props.buttonLabel === "string" ? props.buttonLabel : ""}
              placeholder="e.g. Get in touch"
              onChange={(event) =>
                updateProps(node.id, { buttonLabel: event.target.value }, { group: `smart:${node.id}:buttonLabel` })
              }
              className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm"
            />
          </Field>
          {typeof props.buttonLabel === "string" && props.buttonLabel.trim().length > 0 ? (
            <LinkPicker
              label="Primary button destination"
              link={(props.buttonLink ?? { type: "none" }) as LinkTarget}
              onChange={(next) => updateProps(node.id, { buttonLink: next })}
              navPages={navPages}
            />
          ) : null}
        </div>
      ) : null}

      {supportsSecondaryButton ? (
        <div
          data-smart-field="button2Label"
          className={cn(
            "space-y-2 rounded-input border border-border p-2.5",
            selectedPart?.fieldKey === "button2Label" && "ring-2 ring-primary/50",
          )}
        >
          <Field label="Second button text">
            <input
              value={typeof props.button2Label === "string" ? props.button2Label : ""}
              onChange={(event) =>
                updateProps(node.id, { button2Label: event.target.value }, { group: `smart:${node.id}:button2Label` })
              }
              className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm"
            />
          </Field>
          <LinkPicker
            label="Second button destination"
            link={(props.button2Link ?? { type: "none" }) as LinkTarget}
            onChange={(next) => updateProps(node.id, { button2Link: next })}
            navPages={navPages}
          />
        </div>
      ) : null}

      {kind === "contact-form" ? (
        <div className="space-y-2 rounded-input border border-border p-2.5">
          <p className="text-xs font-semibold text-text">Form fields</p>
          <Field label="Send button text">
            <input
              value={String(props.submitLabel ?? props.buttonLabel ?? "Send message")}
              onChange={(event) =>
                updateProps(node.id, { submitLabel: event.target.value }, { group: `smart:${node.id}:submitLabel` })
              }
              className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm"
            />
          </Field>
          <Switch
            label="Ask for visitor's name"
            checked={props.showName !== false}
            onChange={(checked) => updateProps(node.id, { showName: checked })}
          />
          <Switch
            label="Ask for phone number"
            checked={Boolean(props.showPhone)}
            onChange={(checked) => updateProps(node.id, { showPhone: checked })}
          />
          {props.showPhone ? (
            <Switch
              label="Require phone number"
              checked={Boolean(props.phoneRequired)}
              onChange={(checked) => updateProps(node.id, { phoneRequired: checked })}
            />
          ) : null}
        </div>
      ) : null}

      {kind === "subscribe-form" ? (() => {
        const showName = Boolean(props.showName);
        const showPhone = Boolean(props.showPhone);
        const showEmail =
          typeof props.showEmail === "boolean" ? props.showEmail || (!showName && !showPhone) : true;
        const activeCount = Number(showName) + Number(showEmail) + Number(showPhone);
        const currentDesign = typeof props.design === "string" && props.design ? props.design : "soft";

        const toggleField = (field: "showName" | "showEmail" | "showPhone", nextValue: boolean) => {
          const nextState = {
            showName: field === "showName" ? nextValue : showName,
            showEmail: field === "showEmail" ? nextValue : showEmail,
            showPhone: field === "showPhone" ? nextValue : showPhone,
          };
          if (!nextState.showName && !nextState.showEmail && !nextState.showPhone) {
            setSubFieldError("Keep at least one field enabled (Name, Email, or Phone).");
            return;
          }
          setSubFieldError(null);
          updateProps(node.id, nextState);
        };

        return (
          <div className="space-y-3 rounded-input border border-border p-2.5">
            <Field label="Visual design">
              <select
                value={currentDesign}
                onChange={(event) => updateProps(node.id, { design: event.target.value })}
                className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm"
              >
                {SUBSCRIBE_DESIGN_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </Field>

            <div className="space-y-2 border-t border-border pt-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-text">Fields to collect</p>
                <span className="text-[11px] text-text-muted">{activeCount} selected</span>
              </div>
              <Switch
                label="Ask for name"
                checked={showName}
                onChange={(checked) => toggleField("showName", checked)}
              />
              <Switch
                label="Ask for email"
                checked={showEmail}
                onChange={(checked) => toggleField("showEmail", checked)}
              />
              <Switch
                label="Ask for phone"
                checked={showPhone}
                onChange={(checked) => toggleField("showPhone", checked)}
              />
              {subFieldError ? (
                <p className="text-[11px] font-medium text-danger-text">{subFieldError}</p>
              ) : null}
            </div>

            <div className="space-y-2 border-t border-border pt-2.5">
              {showName ? (
                <Field label="Name placeholder">
                  <input
                    value={String(props.namePlaceholder ?? "Your name")}
                    onChange={(event) =>
                      updateProps(
                        node.id,
                        { namePlaceholder: event.target.value },
                        { group: `smart:${node.id}:namePlaceholder` },
                      )
                    }
                    className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm"
                  />
                </Field>
              ) : null}
              {showEmail ? (
                <Field label="Email placeholder">
                  <input
                    value={String(props.emailPlaceholder ?? "you@example.com")}
                    onChange={(event) =>
                      updateProps(
                        node.id,
                        { emailPlaceholder: event.target.value },
                        { group: `smart:${node.id}:emailPlaceholder` },
                      )
                    }
                    className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm"
                  />
                </Field>
              ) : null}
              {showPhone ? (
                <Field label="Phone placeholder">
                  <input
                    value={String(props.phonePlaceholder ?? "+1 555 000 0000")}
                    onChange={(event) =>
                      updateProps(
                        node.id,
                        { phonePlaceholder: event.target.value },
                        { group: `smart:${node.id}:phonePlaceholder` },
                      )
                    }
                    className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm"
                  />
                </Field>
              ) : null}
              <Field label="Button label">
                <input
                  value={String(props.submitLabel ?? props.buttonLabel ?? "Subscribe")}
                  onChange={(event) =>
                    updateProps(
                      node.id,
                      { submitLabel: event.target.value },
                      { group: `smart:${node.id}:submitLabel` },
                    )
                  }
                  className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm"
                />
              </Field>
              <Field label="Confirmation message">
                <input
                  value={String(props.successMessage ?? "You're subscribed! Thanks for joining.")}
                  onChange={(event) =>
                    updateProps(
                      node.id,
                      { successMessage: event.target.value },
                      { group: `smart:${node.id}:successMessage` },
                    )
                  }
                  className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm"
                />
              </Field>
            </div>
          </div>
        );
      })() : null}

      {(kind === "services" || kind === "features") ? (
        <Switch
          label="Let visitors expand extra card details"
          checked={Boolean(props.expandable)}
          onChange={(checked) => updateProps(node.id, { expandable: checked })}
        />
      ) : null}

      {kind === "showcase" ? (
        <div className="space-y-3 rounded-input border border-border p-2.5">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-text">Quick-start preset</p>
            <p className="text-[11px] text-text-muted">
              Load starter items and a tailored layout for what you are showcasing.
            </p>
            <div className="grid grid-cols-2 gap-1.5 pt-1">
              {SHOWCASE_PRESETS.map((preset) => {
                const isActive = props.preset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      const nextPreset = getShowcasePreset(preset.id as ShowcasePresetId);
                      updateProps(node.id, {
                        preset: nextPreset.id,
                        layout: nextPreset.defaultLayout,
                        eyebrow: nextPreset.eyebrow,
                        heading: nextPreset.heading,
                        subheading: nextPreset.subheading,
                        items: nextPreset.items.map((item) => ({ ...item })),
                      });
                    }}
                    className={cn(
                      "rounded-input border px-2 py-1.5 text-left text-xs font-semibold transition-colors",
                      isActive
                        ? "border-primary bg-primary-soft text-text"
                        : "border-border bg-surface text-text-muted hover:border-primary hover:text-text",
                    )}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 border-t border-border pt-2.5">
            <Field label="Columns per row">
              <select
                value={String(props.columns ?? "auto")}
                onChange={(event) => updateProps(node.id, { columns: event.target.value })}
                className="h-9 w-full rounded-input border border-border bg-surface px-2 text-xs"
              >
                <option value="auto">Automatic</option>
                <option value="2">2 columns</option>
                <option value="3">3 columns</option>
                <option value="4">4 columns</option>
              </select>
            </Field>
            <Field label="Image shape">
              <select
                value={String(props.aspect ?? "landscape")}
                onChange={(event) => updateProps(node.id, { aspect: event.target.value })}
                className="h-9 w-full rounded-input border border-border bg-surface px-2 text-xs"
              >
                <option value="landscape">Landscape (16:10)</option>
                <option value="square">Square (1:1)</option>
                <option value="portrait">Portrait (4:5)</option>
                <option value="wide">Wide (16:9)</option>
              </select>
            </Field>
          </div>

          <div className="space-y-2 border-t border-border pt-2.5">
            <Switch
              label="Show category filter tabs"
              checked={props.showFilters !== false}
              onChange={(checked) => updateProps(node.id, { showFilters: checked })}
            />
            <Switch
              label="Let visitors open full details"
              checked={props.showDetails !== false}
              onChange={(checked) => updateProps(node.id, { showDetails: checked })}
            />
          </div>
        </div>
      ) : null}

      {rawItems !== null ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-text-muted">
              Items ({rawItems.length})
            </span>
            <button
              type="button"
              onClick={addItem}
              className="flex h-7 items-center gap-1 rounded-input border border-border bg-surface px-2 text-xs font-semibold text-primary hover:bg-surface-muted"
            >
              <Plus size={13} /> Add item
            </button>
          </div>

          <div className="space-y-2">
            {rawItems.map((item, idx) => {
              const isOpen = effectiveOpenItem === idx;
              const isHighlightedPart = selectedPart?.itemIndex === idx;
              const itemHeading = String(
                item.title ?? item.name ?? item.question ?? item.author ?? item.value ?? `Item ${idx + 1}`,
              );
              return (
                <div
                  key={idx}
                  data-smart-item={idx}
                  className={cn(
                    "rounded-input border bg-surface",
                    isHighlightedPart ? "border-primary ring-2 ring-primary/30" : "border-border",
                  )}
                >
                  <div className="flex items-center gap-1 px-2 py-1.5">
                    <button
                      type="button"
                      onClick={() => setOpenItemIdx(isOpen ? null : idx)}
                      className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs font-semibold text-text"
                    >
                      <ChevronDown
                        size={14}
                        className={cn("shrink-0 text-text-muted transition-transform", !isOpen && "-rotate-90")}
                      />
                      <span className="truncate">{itemHeading}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => moveItem(idx, -1)}
                      disabled={idx === 0}
                      className="flex h-6 w-6 items-center justify-center rounded text-text-muted hover:bg-surface-muted disabled:opacity-30"
                      aria-label="Move item up"
                    >
                      <ArrowUp size={12} />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveItem(idx, 1)}
                      disabled={idx === rawItems.length - 1}
                      className="flex h-6 w-6 items-center justify-center rounded text-text-muted hover:bg-surface-muted disabled:opacity-30"
                      aria-label="Move item down"
                    >
                      <ArrowDown size={12} />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeItem(idx)}
                      className="flex h-6 w-6 items-center justify-center rounded text-text-muted hover:bg-danger-soft hover:text-danger-text"
                      aria-label="Remove item"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>

                  {isOpen ? (
                    <div className="space-y-2 border-t border-border p-2.5">
                      {"value" in item || kind === "stats" ? (
                        <Field label="Big number">
                          <input
                            value={String(item.value ?? "")}
                            onChange={(event) => updateItem(idx, { value: event.target.value }, "value")}
                            className="h-8 w-full rounded-input border border-border bg-surface px-2 text-xs"
                          />
                        </Field>
                      ) : null}

                      {"question" in item || kind === "faq" ? (
                        <Field label="Question">
                          <input
                            value={String(item.question ?? item.title ?? "")}
                            onChange={(event) =>
                              updateItem(
                                idx,
                                "question" in item ? { question: event.target.value } : { title: event.target.value },
                                "question",
                              )
                            }
                            className="h-8 w-full rounded-input border border-border bg-surface px-2 text-xs"
                          />
                        </Field>
                      ) : "name" in item || kind === "team" ? (
                        <Field label="Name">
                          <input
                            value={String(item.name ?? "")}
                            onChange={(event) => updateItem(idx, { name: event.target.value }, "name")}
                            className="h-8 w-full rounded-input border border-border bg-surface px-2 text-xs"
                          />
                        </Field>
                      ) : "title" in item || kind !== "testimonials" ? (
                        <Field label="Title">
                          <input
                            value={String(item.title ?? "")}
                            onChange={(event) => updateItem(idx, { title: event.target.value }, "title")}
                            className="h-8 w-full rounded-input border border-border bg-surface px-2 text-xs"
                          />
                        </Field>
                      ) : null}

                      {"role" in item || kind === "team" || kind === "showcase" ? (
                        <Field label={kind === "showcase" ? "Role / Material / Subtitle" : "Role / Job title"}>
                          <input
                            value={String(item.role ?? "")}
                            onChange={(event) => updateItem(idx, { role: event.target.value }, "role")}
                            className="h-8 w-full rounded-input border border-border bg-surface px-2 text-xs"
                          />
                        </Field>
                      ) : null}

                      {kind === "showcase" ? (
                        <div className="grid grid-cols-2 gap-2">
                          <Field label="Category tag">
                            <input
                              value={String(item.category ?? "")}
                              placeholder="e.g. Web, Lighting"
                              onChange={(event) => updateItem(idx, { category: event.target.value }, "category")}
                              className="h-8 w-full rounded-input border border-border bg-surface px-2 text-xs"
                            />
                          </Field>
                          <Field label="Badge / Stage">
                            <input
                              value={String(item.badge ?? "")}
                              placeholder="e.g. Featured, Series A"
                              onChange={(event) => updateItem(idx, { badge: event.target.value }, "badge")}
                              className="h-8 w-full rounded-input border border-border bg-surface px-2 text-xs"
                            />
                          </Field>
                        </div>
                      ) : null}

                      {"price" in item || kind === "pricing" || kind === "menu" || kind === "showcase" ? (
                        <div className={cn(kind === "showcase" && "grid grid-cols-2 gap-2")}>
                          <Field label={kind === "showcase" ? "Price / Result metric" : "Price"}>
                            <input
                              value={String(item.price ?? "")}
                              placeholder={kind === "showcase" ? "e.g. $240 or +40%" : undefined}
                              onChange={(event) => updateItem(idx, { price: event.target.value }, "price")}
                              className="h-8 w-full rounded-input border border-border bg-surface px-2 text-xs"
                            />
                          </Field>
                          {kind === "showcase" ? (
                            <Field label="Year / Period">
                              <input
                                value={String(item.year ?? "")}
                                placeholder="e.g. 2026"
                                onChange={(event) => updateItem(idx, { year: event.target.value }, "year")}
                                className="h-8 w-full rounded-input border border-border bg-surface px-2 text-xs"
                              />
                            </Field>
                          ) : null}
                        </div>
                      ) : null}

                      {"quote" in item || kind === "testimonials" ? (
                        <Field label="Customer quote">
                          <textarea
                            value={String(item.quote ?? item.text ?? "")}
                            onChange={(event) => updateItem(idx, { quote: event.target.value }, "quote")}
                            rows={2}
                            className="w-full rounded-input border border-border bg-surface p-2 text-xs"
                          />
                        </Field>
                      ) : "answer" in item || kind === "faq" ? (
                        <Field label="Answer">
                          <textarea
                            value={String(item.answer ?? item.text ?? "")}
                            onChange={(event) =>
                              updateItem(
                                idx,
                                "answer" in item ? { answer: event.target.value } : { text: event.target.value },
                                "answer",
                              )
                            }
                            rows={3}
                            className="w-full rounded-input border border-border bg-surface p-2 text-xs"
                          />
                        </Field>
                      ) : (
                        <Field label="Description">
                          <textarea
                            value={String(item.text ?? item.description ?? "")}
                            onChange={(event) => updateItem(idx, { text: event.target.value }, "text")}
                            rows={2}
                            className="w-full rounded-input border border-border bg-surface p-2 text-xs"
                          />
                        </Field>
                      )}

                      {kind === "showcase" ? (
                        <Field label="Expanded details (shown on 'More details')">
                          <textarea
                            value={String(item.details ?? "")}
                            onChange={(event) => updateItem(idx, { details: event.target.value }, "details")}
                            rows={2}
                            placeholder="Case study outcomes, specs, or milestones…"
                            className="w-full rounded-input border border-border bg-surface p-2 text-xs"
                          />
                        </Field>
                      ) : null}

                      {"author" in item || kind === "testimonials" ? (
                        <Field label="Customer name">
                          <input
                            value={String(item.author ?? "")}
                            onChange={(event) => updateItem(idx, { author: event.target.value }, "author")}
                            className="h-8 w-full rounded-input border border-border bg-surface px-2 text-xs"
                          />
                        </Field>
                      ) : null}

                      {Array.isArray(item.features) || kind === "pricing" || kind === "showcase" ? (
                        <Field label={kind === "showcase" ? "Key highlights (one per line)" : "Included points (one per line)"}>
                          <textarea
                            value={(Array.isArray(item.features) ? item.features : []).join("\n")}
                            onChange={(event) =>
                              updateItem(
                                idx,
                                { features: event.target.value.split("\n").map((l) => l.trim()).filter(Boolean) },
                                "features",
                              )
                            }
                            rows={3}
                            className="w-full rounded-input border border-border bg-surface p-2 text-xs"
                          />
                        </Field>
                      ) : null}

                      {(kind === "gallery" || kind === "team" || kind === "services" || kind === "showcase" || "imageId" in item || "photoId" in item) ? (
                        <AssetPickerField
                          projectId={projectId}
                          label="Item picture"
                          kind="image"
                          currentId={String(item.imageId ?? item.photoId ?? "")}
                          onPick={(imageId) => updateItem(idx, { imageId }, "image")}
                          onClear={() => updateItem(idx, { imageId: null, photoId: null }, "image")}
                          onAssetUploaded={onAssetUploaded}
                        />
                      ) : null}

                      {kind === "showcase" ? (
                        <div className="space-y-2 rounded-input border border-border p-2">
                          <Field label="Action button text">
                            <input
                              value={String(item.buttonLabel ?? "")}
                              placeholder="e.g. View project"
                              onChange={(event) => updateItem(idx, { buttonLabel: event.target.value }, "buttonLabel")}
                              className="h-8 w-full rounded-input border border-border bg-surface px-2 text-xs"
                            />
                          </Field>
                          {typeof item.buttonLabel === "string" && item.buttonLabel.trim().length > 0 ? (
                            <LinkPicker
                              label="Button destination"
                              link={(item.buttonLink ?? { type: "none" }) as LinkTarget}
                              onChange={(next) => updateItem(idx, { buttonLink: next }, "buttonLink")}
                              navPages={navPages}
                            />
                          ) : null}
                        </div>
                      ) : null}

                      {kind === "pricing" || kind === "showcase" ? (
                        <Switch
                          label={kind === "showcase" ? "Highlight this item as featured" : "Highlight this plan as recommended"}
                          checked={Boolean(item.highlighted)}
                          onChange={(checked) => updateItem(idx, { highlighted: checked }, "highlight")}
                        />
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {canUnpack ? (
        <div className="rounded-input border border-border bg-surface-muted p-2.5">
          <p className="text-xs font-semibold text-text">Need full layout freedom?</p>
          <p className="mt-0.5 text-[11px] text-text-muted">
            Break this section into regular blocks so you can drag headings, photos, and cards anywhere.
          </p>
          <button
            type="button"
            onClick={() => unpackSmartSection(node.id)}
            className="mt-2 flex h-8 w-full items-center justify-center gap-1.5 rounded-input border border-border bg-surface text-xs font-semibold text-text hover:border-primary"
          >
            <SplitSquareVertical size={13} /> Customize individual blocks
          </button>
        </div>
      ) : null}
    </div>
  );
}

function LinkPicker({
  label,
  link,
  onChange,
  navPages,
}: {
  label: string;
  link: LinkTarget;
  onChange: (next: LinkTarget) => void;
  navPages: NavPageOption[];
}) {
  const selectedPageMissing =
    link.type === "page" &&
    Boolean(link.pageId) &&
    !navPages.some((item) => item.pageId === link.pageId);

  return (
    <div className="space-y-2 rounded-input border border-border p-2">
      <Field label={label}>
        <select
          value={link.type === "anchor" ? "section" : link.type}
          onChange={(event) => {
            const type = event.target.value as LinkTarget["type"];
            if (type === "page") {
              onChange({ type: "page", pageId: navPages[0]?.pageId ?? "" });
            } else if (type === "url") {
              onChange({ type: "url", url: "https://" });
            } else {
              onChange({ type } as LinkTarget);
            }
          }}
          className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm"
        >
          <option value="none">No link</option>
          <option value="page">Another page on your site</option>
          <option value="url">External website link</option>
          <option value="phone">Phone call</option>
          <option value="email">Send email</option>
          <option value="section">Scroll to part of this page</option>
        </select>
      </Field>
      {link.type === "url" ? (
        <input
          value={link.url ?? ""}
          onChange={(event) => onChange({ type: "url", url: event.target.value })}
          placeholder="https://example.com"
          className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm"
        />
      ) : null}
      {link.type === "page" ? (
        <select
          aria-label="Destination page"
          value={link.pageId ?? ""}
          onChange={(event) => onChange({ type: "page", pageId: event.target.value })}
          className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm"
        >
          <option value="">Choose a page…</option>
          {navPages.map((item) => (
            <option key={item.pageId} value={item.pageId}>
              {item.label} ({item.href})
            </option>
          ))}
          {selectedPageMissing ? (
            <option value={link.pageId}>Missing page ({link.pageId})</option>
          ) : null}
        </select>
      ) : null}
      {link.type === "phone" ? (
        <input
          value={link.number ?? link.phone ?? ""}
          onChange={(event) => onChange({ type: "phone", number: event.target.value })}
          placeholder="+1 555 000 0000"
          className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm"
        />
      ) : null}
      {link.type === "email" ? (
        <input
          value={link.address ?? link.email ?? ""}
          onChange={(event) => onChange({ type: "email", address: event.target.value })}
          placeholder="hello@yourbusiness.com"
          className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm"
        />
      ) : null}
      {(link.type === "section" || link.type === "anchor") ? (
        <input
          value={link.anchor ?? ""}
          onChange={(event) => onChange({ type: "section", anchor: event.target.value })}
          placeholder="e.g. contact or pricing"
          className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm"
        />
      ) : null}
    </div>
  );
}

function BackgroundChips({ node }: { node: ContentNode }) {
  const updateStyles = useEditorStore((state) => state.updateStyles);
  const current = String(node.styles?.base?.["background-color"] ?? "");
  const options = [
    { label: "White", value: "{bg}", dot: "var(--bg)" },
    { label: "Soft tint", value: "{soft}", dot: "var(--surface-muted)" },
    { label: "Brand", value: "{primary}", dot: "var(--primary)" },
    { label: "Accent", value: "{accent}", dot: "var(--accent)" },
  ];
  return (
    <Field label="Section background colour">
      <div className="flex flex-wrap gap-1.5">
        {options.map((option) => (
          <button
            key={option.label}
            type="button"
            onClick={() => updateStyles(node.id, "base", "background-color", option.value)}
            className={cn(
              "flex h-8 items-center gap-1.5 rounded-input border px-2.5 text-xs font-semibold",
              current === option.value ? "border-primary bg-primary-soft" : "border-border bg-surface hover:bg-surface-muted",
            )}
          >
            <span
              className="h-3 w-3 rounded-full border border-border"
              style={{ background: option.dot }}
              aria-hidden
            />
            {option.label}
          </button>
        ))}
      </div>
    </Field>
  );
}

const LENGTH_SUGGESTIONS = [
  "auto",
  "0",
  "0.25rem",
  "0.5rem",
  "0.75rem",
  "1rem",
  "1.5rem",
  "2rem",
  "3rem",
  "4rem",
  "50%",
  "100%",
  "fit-content",
  "max-content",
];

const TOKEN_FRIENDLY_LABELS: Record<string, string> = {
  "{bg}": "Page white",
  "{soft}": "Soft tint",
  "{primary}": "Brand colour",
  "{accent}": "Accent colour",
  "{text}": "Main text",
  "{on-primary}": "White on brand",
  "{muted}": "Muted grey",
  "{border}": "Line border",
};

function readStyleValue(value: string): string {
  if (TOKEN_FRIENDLY_LABELS[value]) return TOKEN_FRIENDLY_LABELS[value]!;
  if (value.startsWith("{") && value.endsWith("}")) {
    return value.slice(1, -1).replace(/-/g, " ").replace(/^./, (char) => char.toUpperCase());
  }
  return value.replace(/-/g, " ").replace(/^./, (char) => char.toUpperCase());
}

function selectOptions(prop: string, value: string | number | undefined): readonly string[] {
  const known = STYLE_SELECT_OPTIONS[prop] ?? [];
  if (value == null || value === "" || known.includes(String(value))) return known;
  return [String(value), ...known];
}

const QUICK_BG_OPTIONS = [
  { label: "Clear", value: null, swatch: "transparent" },
  { label: "White", value: "{bg}", swatch: "#ffffff" },
  { label: "Soft", value: "{soft}", swatch: "#f3f4f6" },
  { label: "Brand", value: "{primary}", swatch: "var(--primary)" },
  { label: "Accent", value: "{accent}", swatch: "var(--accent)" },
];

const QUICK_TEXT_COLOR_OPTIONS = [
  { label: "Auto", value: null, swatch: "transparent" },
  { label: "Dark", value: "{text}", swatch: "#111827" },
  { label: "White", value: "{on-primary}", swatch: "#ffffff" },
  { label: "Muted", value: "{muted}", swatch: "#6b7280" },
  { label: "Brand", value: "{primary}", swatch: "var(--primary)" },
];

const QUICK_TEXT_SIZES = [
  { label: "Small", value: "0.875rem" },
  { label: "Normal", value: "1rem" },
  { label: "Large", value: "1.25rem" },
  { label: "Huge", value: "2.25rem" },
];

const QUICK_PADDING_PRESETS = [
  { label: "None", value: "0" },
  { label: "Tight", value: "0.75rem" },
  { label: "Normal", value: "1.5rem" },
  { label: "Roomy", value: "3rem" },
];

const QUICK_RADIUS_PRESETS = [
  { label: "Square", value: "0" },
  { label: "Soft", value: "8px" },
  { label: "Round", value: "16px" },
  { label: "Pill", value: "999px" },
];

const StyleTab = React.memo(function StyleTab({ node }: { node: ContentNode }) {
  const device = useEditorStore((state) => state.device);
  const stateKey = useEditorStore((state) => state.stateKey);
  const updateStyles = useEditorStore((state) => state.updateStyles);
  const activeKey: StateKey = stateKey === "base" ? (device === "computer" ? "base" : device) : stateKey;
  const declarations = node.styles?.[activeKey] ?? {};
  const inherited = activeKey !== "base" ? node.styles?.base ?? {} : {};

  const bgValue = declarations["background-color"] ?? null;
  const colorValue = declarations.color ?? null;
  const fontSizeValue = declarations["font-size"] ?? null;
  const alignValue = declarations["text-align"] ?? null;
  const paddingValue = declarations.padding ?? null;
  const radiusValue = declarations["border-radius"] ?? null;

  return (
    <div className="space-y-4">
      <p className="rounded-input border border-border bg-surface-muted px-2.5 py-2 text-[11px] text-text-muted">
        {activeKey === "base"
          ? "Changing the look for all screen sizes."
          : activeKey === "tablet"
            ? "Only changing how this looks on tablets & smaller screens."
            : activeKey === "phone"
              ? "Only changing how this looks on phones."
              : `Changing look for "${STATES.find((s) => s.id === stateKey)?.label ?? stateKey}".`}
      </p>

      <div className="space-y-3 rounded-input border border-border p-3">
        <p className="text-xs font-bold uppercase tracking-wide text-text-muted">Quick design</p>

        <Field label="Background colour">
          <div className="flex flex-wrap gap-1.5">
            {QUICK_BG_OPTIONS.map((opt) => {
              const active = bgValue === opt.value || (opt.value === null && bgValue == null);
              return (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => updateStyles(node.id, activeKey, "background-color", opt.value)}
                  className={cn(
                    "flex h-8 items-center gap-1.5 rounded-input border px-2 text-xs font-medium",
                    active ? "border-primary bg-primary-soft font-semibold text-text" : "border-border bg-surface hover:bg-surface-muted",
                  )}
                >
                  <span
                    className="h-3 w-3 rounded-full border border-border"
                    style={{ background: opt.swatch }}
                    aria-hidden
                  />
                  {opt.label}
                </button>
              );
            })}
          </div>
        </Field>

        <Field label="Text colour">
          <div className="flex flex-wrap gap-1.5">
            {QUICK_TEXT_COLOR_OPTIONS.map((opt) => {
              const active = colorValue === opt.value || (opt.value === null && colorValue == null);
              return (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => updateStyles(node.id, activeKey, "color", opt.value)}
                  className={cn(
                    "flex h-8 items-center gap-1.5 rounded-input border px-2 text-xs font-medium",
                    active ? "border-primary bg-primary-soft font-semibold text-text" : "border-border bg-surface hover:bg-surface-muted",
                  )}
                >
                  <span
                    className="h-3 w-3 rounded-full border border-border"
                    style={{ background: opt.swatch }}
                    aria-hidden
                  />
                  {opt.label}
                </button>
              );
            })}
          </div>
        </Field>

        <Field label="Text size">
          <div className="grid grid-cols-4 gap-1">
            {QUICK_TEXT_SIZES.map((preset) => {
              const active = fontSizeValue === preset.value;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() =>
                    updateStyles(node.id, activeKey, "font-size", active ? null : preset.value)
                  }
                  className={cn(
                    "h-8 rounded-input border text-xs font-medium",
                    active ? "border-primary bg-primary-soft font-semibold text-text" : "border-border bg-surface hover:bg-surface-muted",
                  )}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </Field>

        <Field label="Text alignment">
          <div className="grid grid-cols-3 gap-1">
            {[
              { id: "left", label: "Left", Icon: AlignLeft },
              { id: "center", label: "Center", Icon: AlignCenter },
              { id: "right", label: "Right", Icon: AlignRight },
            ].map(({ id, label, Icon }) => {
              const active = alignValue === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => updateStyles(node.id, activeKey, "text-align", active ? null : id)}
                  aria-pressed={active}
                  className={cn(
                    "flex h-8 items-center justify-center gap-1 rounded-input border text-xs font-medium",
                    active ? "border-primary bg-primary-soft font-semibold text-text" : "border-border bg-surface hover:bg-surface-muted",
                  )}
                >
                  <Icon size={13} />
                  {label}
                </button>
              );
            })}
          </div>
        </Field>

        <Field label="Inner spacing">
          <div className="grid grid-cols-4 gap-1">
            {QUICK_PADDING_PRESETS.map((preset) => {
              const active = paddingValue === preset.value;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() =>
                    updateStyles(node.id, activeKey, "padding", active ? null : preset.value)
                  }
                  className={cn(
                    "h-8 rounded-input border text-xs font-medium",
                    active ? "border-primary bg-primary-soft font-semibold text-text" : "border-border bg-surface hover:bg-surface-muted",
                  )}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </Field>

        <Field label="Corner roundness">
          <div className="grid grid-cols-4 gap-1">
            {QUICK_RADIUS_PRESETS.map((preset) => {
              const active = radiusValue === preset.value;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() =>
                    updateStyles(node.id, activeKey, "border-radius", active ? null : preset.value)
                  }
                  className={cn(
                    "h-8 rounded-input border text-xs font-medium",
                    active ? "border-primary bg-primary-soft font-semibold text-text" : "border-border bg-surface hover:bg-surface-muted",
                  )}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </Field>
      </div>

      <details className="group rounded-input border border-border">
        <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 px-2.5 text-xs font-bold text-text [&::-webkit-details-marker]:hidden">
          <ChevronDown size={14} className="-rotate-90 text-text-muted transition-transform group-open:rotate-0" />
          Fine-tune sizes, borders & layout
        </summary>
        <div className="space-y-2 border-t border-border p-2">
          {STYLE_GROUPS.map((group) => (
            <details key={group.id} className="group/sub rounded-input border border-border">
              <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 px-2 text-xs font-semibold text-text [&::-webkit-details-marker]:hidden">
                <ChevronDown size={13} className="-rotate-90 text-text-muted transition-transform group-open/sub:rotate-0" />
                {group.label}
                {Object.keys(declarations).some((prop) => group.props.some((item) => item.prop === prop)) ? (
                  <span className="ml-auto text-[10px] font-semibold text-primary">Edited</span>
                ) : null}
              </summary>
              <div className="space-y-2 border-t border-border p-2">
                {group.props.map((item) => {
                  const value = declarations[item.prop];
                  const placeholder = inherited[item.prop] != null ? String(inherited[item.prop]) : "";
                  const isColor = item.control === "colour" || item.control === "color";
                  return (
                    <div key={item.prop} className="space-y-1">
                      <div className="flex items-center gap-2">
                        <label htmlFor={`style-${node.id}-${item.prop}`} className="w-24 shrink-0 text-[11px] text-text-muted">
                          {item.label}
                        </label>
                        {item.control === "select" && (STYLE_SELECT_OPTIONS[item.prop]?.length ?? 0) > 0 ? (
                          <select
                            id={`style-${node.id}-${item.prop}`}
                            value={value == null ? "" : String(value)}
                            onChange={(event) =>
                              updateStyles(node.id, activeKey, item.prop, event.target.value === "" ? null : event.target.value)
                            }
                            className="h-8 min-w-0 flex-1 rounded-input border border-border bg-surface px-1.5 text-xs"
                          >
                            <option value="">{placeholder ? `Inherited: ${readStyleValue(placeholder)}` : "Auto"}</option>
                            {selectOptions(item.prop, value).map((option) => (
                              <option key={option} value={option}>
                                {readStyleValue(option)}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            id={`style-${node.id}-${item.prop}`}
                            value={value == null ? "" : String(value)}
                            placeholder={placeholder || item.placeholder}
                            list={isColor ? "gs-theme-tokens" : "gs-length-values"}
                            onChange={(event) =>
                              updateStyles(node.id, activeKey, item.prop, event.target.value === "" ? null : event.target.value)
                            }
                            className="h-8 min-w-0 flex-1 rounded-input border border-border bg-surface px-2 text-xs"
                          />
                        )}
                        {value != null ? (
                          <button
                            type="button"
                            onClick={() => updateStyles(node.id, activeKey, item.prop, null)}
                            className="flex h-7 w-7 items-center justify-center rounded text-text-muted hover:bg-surface-muted"
                            aria-label={`Reset ${item.label}`}
                          >
                            <Undo2 size={12} />
                          </button>
                        ) : null}
                      </div>
                      {isColor ? (
                        <div className="flex flex-wrap gap-1 pl-[6.5rem]">
                          {["{bg}", "{soft}", "{primary}", "{accent}", "{text}"].map((token) => (
                            <button
                              key={token}
                              type="button"
                              onClick={() => updateStyles(node.id, activeKey, item.prop, token)}
                              className={cn(
                                "rounded border px-1.5 py-0.5 text-[10px] font-medium",
                                value === token
                                  ? "border-primary bg-primary-soft text-text"
                                  : "border-border bg-surface text-text-muted hover:bg-surface-muted",
                              )}
                            >
                              {TOKEN_FRIENDLY_LABELS[token] ?? token}
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </details>
          ))}
        </div>
      </details>

      <datalist id="gs-theme-tokens">
        {THEME_TOKENS.map((token) => (
          <option key={token} value={`{${token}}`} />
        ))}
      </datalist>
      <datalist id="gs-length-values">
        {LENGTH_SUGGESTIONS.map((length) => (
          <option key={length} value={length} />
        ))}
      </datalist>
    </div>
  );
});

const AdvancedTab = React.memo(function AdvancedTab({ node }: { node: ContentNode }) {
  const updateNode = useEditorStore((state) => state.updateNode);
  const device = useEditorStore((state) => state.device);
  const deviceName = device === "computer" ? "desktop" : device;

  return (
    <div className="space-y-4">
      <Field label={`Hide on ${deviceName} screens`}>
        <Switch
          label={`Hide this when viewed on ${deviceName}`}
          checked={
            typeof node.hidden === "boolean"
              ? node.hidden
              : Boolean(node.hidden?.[device])
          }
          onChange={(checked) => {
            const currentHidden =
              typeof node.hidden === "object" && node.hidden !== null
                ? node.hidden
                : {};
            updateNode(
              node.id,
              { hidden: { ...currentHidden, [device]: checked || undefined } },
              { group: `hidden:${node.id}` },
            );
          }}
        />
      </Field>

      <Field label="Protect from accidental changes">
        <Switch
          label="Lock in place (prevent moving or removing)"
          checked={node.locked === true}
          onChange={(checked) => updateNode(node.id, { locked: checked })}
        />
      </Field>

      <Field label="Jump link name">
        <input
          value={String(node.attrs?.id ?? "")}
          onChange={(event) =>
            updateNode(node.id, { attrs: { ...(node.attrs ?? {}), id: event.target.value } }, { group: `anchor:${node.id}` })
          }
          placeholder="e.g. pricing or contact"
          className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm"
        />
        <p className="mt-1 text-[11px] text-text-muted">
          Optional short name so buttons can scroll straight to this section.
        </p>
      </Field>

      <Field label="Accessibility label">
        <input
          value={String(node.attrs?.ariaLabel ?? "")}
          onChange={(event) =>
            updateNode(
              node.id,
              { attrs: { ...(node.attrs ?? {}), ariaLabel: event.target.value } },
              { group: `aria:${node.id}` },
            )
          }
          placeholder="Helpful description for screen readers"
          className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm"
        />
      </Field>

      <Field label="Private team note">
        <textarea
          value={node.note ?? ""}
          onChange={(event) => updateNode(node.id, { note: event.target.value }, { group: `note:${node.id}` })}
          rows={3}
          maxLength={200}
          placeholder="Remind yourself or teammates why this is here…"
          className="w-full rounded-input border border-border bg-surface p-2 text-sm"
        />
      </Field>

      <details className="group rounded-input border border-border">
        <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 px-2.5 text-xs font-semibold text-text-muted [&::-webkit-details-marker]:hidden">
          <ChevronDown size={14} className="-rotate-90 transition-transform group-open:rotate-0" />
          <Lock size={12} aria-hidden /> Developer options (optional)
        </summary>
        <div className="border-t border-border p-2.5">
          <Field label="CSS classes">
            <input
              value={(node.classes ?? []).join(", ")}
              onChange={(event) =>
                updateNode(
                  node.id,
                  { classes: event.target.value.split(",").map((item) => item.trim()).filter(Boolean) },
                  { group: `classes:${node.id}` },
                )
              }
              placeholder="custom-class, another-class"
              className="h-9 w-full rounded-input border border-border bg-surface px-2 text-sm"
            />
          </Field>
        </div>
      </details>
    </div>
  );
});

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="block">
      <span className="mb-1 block text-xs font-semibold text-text">{label}</span>
      {children}
    </div>
  );
}

function Switch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex min-h-9 items-center justify-between gap-3 rounded-input border border-border px-2.5 py-1.5 text-xs">
      <span className="text-text">{label}</span>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="h-4 w-4 shrink-0" />
    </label>
  );
}
