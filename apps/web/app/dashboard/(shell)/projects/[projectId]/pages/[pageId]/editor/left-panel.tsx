"use client";

import * as React from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Box,
  ChevronsDownUp,
  ChevronsUpDown,
  ChevronDown,
  ChevronRight,
  Copy,
  EyeOff,
  GripVertical,
  Layers,
  Lock,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  SplitSquareVertical,
  Trash2,
} from "lucide-react";
import {
  acceptsChild,
  cloneNode,
  createNode,
  customCodeLimits,
  defaultSmartProps,
  isContainerType,
  validateContentV5,
  type ContentNode,
} from "@get-on/blocks";
import { cn } from "@/lib/utils";
import {
  ELEMENTS,
  ELEMENT_GROUPS,
  NODE_ICONS,
  PATTERNS,
  SMART_SECTIONS,
  getSmartSubLayers,
  isPluginRequirementMet,
  nodeLabel,
  nodeTypeLabel,
  type SmartSubLayer,
} from "@/lib/editor/registry";
import type { SubscribeSettings } from "@/lib/subscribe/types";
import type { PromptTuningConfig } from "@/lib/ai/prompt-tuning";
import {
  getTreeIndex,
  useEditorStore,
  useNodeById,
  useNodeChildrenIds,
  useSelectedNode,
  type SelectedPart,
} from "@/lib/editor/v5-store";
import {
  deleteEditorPattern,
  generateEditorSections,
  getEditorTemplate,
  listEditorPatterns,
  listEditorTemplates,
  recordEditorPatternUse,
  saveEditorPattern,
  type EditorTemplateItem,
  type EditorTemplatePage,
  type SavedPattern,
} from "./actions";

function buildSmartSectionNode(
  kind: string,
  subscribeDefaults?: SubscribeSettings,
  overrideProps?: Record<string, unknown>,
): ContentNode {
  const base = defaultSmartProps(kind);
  if (kind === "subscribe-form" && subscribeDefaults) {
    return createNode("smart", {
      ...base,
      layout: subscribeDefaults.defaultLayout,
      design: subscribeDefaults.defaultDesign,
      showName: subscribeDefaults.showName,
      showEmail: subscribeDefaults.showEmail,
      showPhone: subscribeDefaults.showPhone,
      submitLabel: subscribeDefaults.submitLabel,
      successMessage: subscribeDefaults.successMessage,
      ...(overrideProps ?? {}),
      kind: "subscribe-form",
    });
  }
  return createNode("smart", {
    ...base,
    ...(overrideProps ?? {}),
    kind,
  });
}

export const LeftPanel = React.memo(function LeftPanel({
  projectId,
  activePlugins = [],
  subscribeDefaults,
  promptTuning,
  onOpenTuning,
}: {
  projectId: string;
  activePlugins?: string[];
  subscribeDefaults?: SubscribeSettings;
  promptTuning?: PromptTuningConfig;
  onOpenTuning?: () => void;
}) {
  const tab = useEditorStore((state) => state.leftTab);
  const setTab = useEditorStore((state) => state.setLeftTab);
  const open = useEditorStore((state) => state.leftOpen);
  const toggle = useEditorStore((state) => state.toggleLeft);
  const rootId = useEditorStore((state) => state.content.root.id);
  const count = useEditorStore((state) => getTreeIndex(state.content.root).nodeCount);

  if (!open) {
    return (
      <div className="flex w-9 shrink-0 flex-col items-center gap-2 border-r border-border bg-surface py-3">
        <button
          type="button"
          className="flex h-9 w-9 items-center justify-center rounded-input text-text-muted hover:bg-surface-muted"
          onClick={() => toggle(true)}
          aria-label="Open the add panel"
        >
          <Plus size={18} strokeWidth={1.75} />
        </button>
        <button
          type="button"
          className="flex h-9 w-9 items-center justify-center rounded-input text-text-muted hover:bg-surface-muted"
          onClick={() => {
            setTab("layers");
            toggle(true);
          }}
          aria-label="Open the layers panel"
        >
          <Layers size={18} strokeWidth={1.75} />
        </button>
      </div>
    );
  }

  return (
    <aside className="flex w-[276px] xl:w-[308px] shrink-0 flex-col overflow-hidden border-r border-border bg-surface">
      <div className="flex h-12 shrink-0 items-center gap-1 border-b border-border px-2">
        <button
          type="button"
          className={cn(
            "h-9 flex-1 rounded-input px-3 text-sm font-semibold",
            tab === "add" ? "bg-surface-muted text-text" : "text-text-muted hover:bg-surface-muted",
          )}
          onClick={() => setTab("add")}
          aria-pressed={tab === "add"}
        >
          Add
        </button>
        <button
          type="button"
          className={cn(
            "h-9 flex-1 rounded-input px-2 text-sm font-semibold",
            tab === "patterns" ? "bg-surface-muted text-text" : "text-text-muted hover:bg-surface-muted",
          )}
          onClick={() => setTab("patterns")}
          aria-pressed={tab === "patterns"}
        >
          Templates
        </button>
        <button
          type="button"
          className={cn(
            "h-9 flex-1 rounded-input px-3 text-sm font-semibold",
            tab === "layers" ? "bg-surface-muted text-text" : "text-text-muted hover:bg-surface-muted",
          )}
          onClick={() => setTab("layers")}
          aria-pressed={tab === "layers"}
        >
          Layers
        </button>
        <button
          type="button"
          className="flex h-9 w-9 items-center justify-center rounded-input text-text-muted hover:bg-surface-muted"
          onClick={() => toggle(false)}
          aria-label="Close the left panel"
        >
          <ChevronRight size={18} strokeWidth={1.75} />
        </button>
      </div>
      {tab === "add" ? (
        <AddTab
          projectId={projectId}
          activePlugins={activePlugins}
          subscribeDefaults={subscribeDefaults}
          promptTuning={promptTuning}
          onOpenTuning={onOpenTuning}
        />
      ) : tab === "patterns" ? (
        <PatternsTab activePlugins={activePlugins} subscribeDefaults={subscribeDefaults} />
      ) : (
        <LayersTab rootId={rootId} count={count} />
      )}
    </aside>
  );
});

const AddTab = React.memo(function AddTab({
  projectId,
  activePlugins,
  subscribeDefaults,
  promptTuning,
  onOpenTuning,
}: {
  projectId: string;
  activePlugins: string[];
  subscribeDefaults?: SubscribeSettings;
  promptTuning?: PromptTuningConfig;
  onOpenTuning?: () => void;
}) {
  const insert = useEditorStore((state) => state.insert);
  const insertNodeAt = useEditorStore((state) => state.insertNodeAt);
  const insertNodesAt = useEditorStore((state) => state.insertNodesAt);
  const [query, setQuery] = React.useState("");
  const [brief, setBrief] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const [credits, setCredits] = React.useState<number | null>(null);
  const needle = query.trim().toLowerCase();

  async function generate() {
    if (brief.trim().length === 0 || busy) return;
    setBusy(true);
    setMessage(null);
    const result = await generateEditorSections({
      projectId,
      brief: brief.trim(),
      ...(promptTuning ? { tuningOverride: promptTuning } : {}),
    });
    setBusy(false);
    if (!result.ok) {
      setMessage(result.message);
      return;
    }
    insertNodesAt(result.nodes);
    setCredits(result.credits);
    setBrief("");
    setMessage("Added to your page as a draft.");
  }

  const elements = ELEMENTS.filter(
    (item) =>
      !needle ||
      item.label.toLowerCase().includes(needle) ||
      item.description.toLowerCase().includes(needle),
  );
  const sections = SMART_SECTIONS.filter(
    (item) =>
      isPluginRequirementMet(item.requiresPlugin, activePlugins) &&
      (!needle ||
        item.label.toLowerCase().includes(needle) ||
        item.description.toLowerCase().includes(needle)),
  );

  return (
    <div className="flex-1 overflow-auto p-3">
      <label className="relative block">
        <Search size={16} strokeWidth={1.75} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search building blocks and sections"
          className="h-9 w-full rounded-input border border-border bg-surface pl-9 pr-3 text-sm text-text outline-none focus:border-primary"
        />
      </label>

      <div className="mt-3 rounded-input border border-border bg-accent-soft p-2">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-input bg-surface text-accent-text">
            <Sparkles size={16} strokeWidth={1.75} aria-hidden />
          </span>
          <span className="text-sm font-semibold text-accent-text">Describe a section</span>
          {credits != null ? (
            <span className="ml-auto text-[11px] tabular-nums text-accent-text">{credits} credits</span>
          ) : onOpenTuning ? (
            <button
              type="button"
              onClick={onOpenTuning}
              className="ml-auto flex h-7 items-center gap-1 rounded-input px-1.5 text-[11px] font-semibold text-accent-text hover:bg-surface/70"
              title="Tune AI archetype and generation parameters"
            >
              <SlidersHorizontal size={12} aria-hidden />
              Tune
            </button>
          ) : null}
        </div>
        <input
          value={brief}
          onChange={(event) => setBrief(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") void generate();
          }}
          placeholder="e.g. three pricing plans with the middle one highlighted"
          className="mt-2 h-9 w-full rounded-input border border-border bg-surface px-2 text-xs text-text outline-none focus:border-primary"
        />
        <button
          type="button"
          onClick={() => void generate()}
          disabled={busy || brief.trim().length === 0}
          className="mt-2 h-8 w-full rounded-input bg-primary text-xs font-semibold text-on-primary disabled:opacity-50"
        >
          {busy ? "Writing…" : "Create section"}
        </button>
        {message ? <p className="mt-1 text-[11px] text-text-muted">{message}</p> : null}
      </div>

      {ELEMENT_GROUPS.map((group) => {
        const items = elements.filter((item) => item.group === group);
        if (items.length === 0) return null;
        return (
          <section key={group} className="mt-4">
            <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-text-muted">{group}</h3>
            <div className="grid grid-cols-2 gap-2">
              {items.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={`${item.type}-${item.label}`}
                    type="button"
                    onClick={() => insert(item.type, item.props)}
                    title={item.description}
                    className="flex min-h-[84px] flex-col items-center justify-center gap-1 rounded-input border border-border bg-surface px-2 py-2 text-center hover:border-primary hover:shadow-card"
                  >
                    <Icon size={20} strokeWidth={1.6} className="text-primary" aria-hidden />
                    <span className="text-[12px] font-semibold leading-tight text-text">{item.label}</span>
                    <span className="line-clamp-2 text-[10px] leading-tight text-text-muted">{item.description}</span>
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}

      {sections.length > 0 ? (
        <section className="mt-5">
          <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-text-muted">Ready-made sections</h3>
          <div className="space-y-2">
            {sections.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.kind}
                  type="button"
                  onClick={() => insertNodeAt(buildSmartSectionNode(item.kind, subscribeDefaults))}
                  className="flex w-full items-center gap-3 rounded-input border border-border bg-surface p-2 text-left hover:border-primary hover:shadow-card"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-input bg-surface-muted text-primary">
                    <Icon size={20} strokeWidth={1.6} aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-text">{item.label}</span>
                    <span className="block truncate text-xs text-text-muted">{item.description}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}
    </div>
  );
});

const PatternsTab = React.memo(function PatternsTab({
  activePlugins,
  subscribeDefaults,
}: {
  activePlugins: string[];
  subscribeDefaults?: SubscribeSettings;
}) {
  const insertNodesAt = useEditorStore((state) => state.insertNodesAt);
  const selected = useSelectedNode();
  const [category, setCategory] = React.useState("All");
  const [saved, setSaved] = React.useState<SavedPattern[]>([]);
  const [savedState, setSavedState] = React.useState<"loading" | "ready" | "error">("loading");
  const [name, setName] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const [templateModalOpen, setTemplateModalOpen] = React.useState(false);
  const [templateBusy, setTemplateBusy] = React.useState(false);
  const [templateItems, setTemplateItems] = React.useState<EditorTemplateItem[]>([]);
  const [templateItemsState, setTemplateItemsState] = React.useState<"loading" | "ready" | "error">("loading");
  const [selectedTemplate, setSelectedTemplate] = React.useState<EditorTemplateItem | null>(null);
  const [templatePages, setTemplatePages] = React.useState<EditorTemplatePage[]>([]);
  const [templateError, setTemplateError] = React.useState<string | null>(null);
  const allowedPatterns = PATTERNS.filter((item) => isPluginRequirementMet(item.requiresPlugin, activePlugins));
  const categories = ["All", ...Array.from(new Set(allowedPatterns.map((item) => item.category)))];
  const patterns = allowedPatterns.filter((item) => category === "All" || item.category === category);
  const canSave = Boolean(selected && selected.type !== "page");

  React.useEffect(() => {
    let alive = true;
    void listEditorPatterns().then((result) => {
      if (!alive) return;
      if (result.ok) {
        setSaved(result.patterns);
        setSavedState("ready");
      } else {
        setSavedState("error");
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  React.useEffect(() => {
    if (!templateModalOpen) return;
    let alive = true;
    void listEditorTemplates().then((items) => {
      if (!alive) return;
      setTemplateItems(items);
      setTemplateItemsState(items.length > 0 ? "ready" : "error");
    });
    return () => {
      alive = false;
    };
  }, [templateModalOpen]);

  async function openTemplate(item: EditorTemplateItem) {
    setSelectedTemplate(item);
    setTemplatePages([]);
    setTemplateError(null);
    setTemplateBusy(true);
    const result = await getEditorTemplate({ slug: item.slug });
    setTemplateBusy(false);
    if (!result.ok) {
      setTemplateError(result.message);
      return;
    }
    setTemplatePages(result.template.pages);
  }

  function insertTemplatePage(page: EditorTemplatePage) {
    insertNodesAt(page.nodes);
    setTemplateModalOpen(false);
    setSelectedTemplate(null);
    setTemplatePages([]);
    setMessage("Template added to your page.");
  }

  async function save() {
    if (!selected || !canSave || busy) return;
    setBusy(true);
    setMessage(null);
    const result = await saveEditorPattern({
      name: name.trim() || nodeLabel(selected),
      category: "My saved layouts",
      tags: [],
      node: selected,
    });
    setBusy(false);
    if (!result.ok) {
      setMessage(result.message);
      return;
    }
    setSaved((current) => [result.pattern, ...current]);
    setName("");
    setMessage("Saved for reuse across your pages.");
  }

  async function remove(id: string) {
    const result = await deleteEditorPattern(id);
    if (result.ok) setSaved((current) => current.filter((item) => item.id !== id));
    else setMessage(result.message ?? "That layout could not be deleted.");
  }

  return (
    <>
      <div className="flex-1 overflow-auto p-3">
        <div className="rounded-input border border-border bg-surface-muted p-2">
          <p className="text-xs font-semibold text-text">Save selected block for reuse</p>
          {canSave && selected ? (
            <>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={nodeLabel(selected)}
                className="mt-2 h-8 w-full rounded-input border border-border bg-surface px-2 text-xs text-text outline-none focus:border-primary"
              />
              <button
                type="button"
                onClick={() => void save()}
                disabled={busy}
                className="mt-2 h-8 w-full rounded-input border border-border bg-surface text-xs font-semibold text-text hover:bg-surface-muted disabled:opacity-50"
              >
                {busy ? "Saving…" : "Save reusable section"}
              </button>
            </>
          ) : (
            <p className="mt-1 text-[11px] text-text-muted">Click any section or block on your page to save it here.</p>
          )}
          {message ? <p className="mt-1 text-[11px] text-text-muted">{message}</p> : null}
        </div>

        <p className="mt-3 text-xs text-text-muted">
          Drop in a whole page starter made of sections. Every word, photo, and colour can be changed afterwards.
        </p>
        <div className="mt-2 flex flex-wrap gap-1">
          {categories.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setCategory(item)}
              className={cn(
                "h-7 rounded-input border px-2 text-[11px] font-semibold",
                category === item
                  ? "border-primary bg-primary-soft text-text"
                  : "border-border bg-surface text-text-muted hover:bg-surface-muted",
              )}
            >
              {item}
            </button>
          ))}
        </div>
        <div className="mt-3 space-y-3">
          {savedState === "loading" ? (
            <div className="rounded-card border border-border bg-surface p-3 text-xs text-text-muted">Loading saved layouts…</div>
          ) : null}
          {saved.map((pattern) => (
            <div key={pattern.id} className="rounded-card border border-border bg-surface p-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-text">{pattern.name}</span>
                  <span className="block text-xs text-text-muted">
                    {pattern.category}
                    {pattern.usageCount > 0 ? ` · used ${pattern.usageCount} times` : ""}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void remove(pattern.id)}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-input text-text-muted hover:bg-surface-muted hover:text-text"
                  aria-label={`Delete ${pattern.name}`}
                  title="Delete"
                >
                  <Trash2 size={14} />
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  const copy = cloneNode(pattern.content);
                  const checked = validateContentV5({
                    schemaVersion: 5,
                    root: { id: "page", type: "page", props: {}, children: [copy] },
                  });
                  const node = checked.ok ? checked.content.root.children?.[0] : undefined;
                  if (!node) {
                    setMessage("That saved layout can no longer be added.");
                    return;
                  }
                  insertNodesAt([node]);
                  void recordEditorPatternUse(pattern.id);
                }}
                className="mt-2 h-8 w-full rounded-input bg-primary text-xs font-semibold text-on-primary"
              >
                Add to page
              </button>
            </div>
          ))}
          {patterns.map((pattern) => (
            <button
              key={pattern.id}
              type="button"
              onClick={() => {
                const defs: Array<{ kind: string; props?: Record<string, unknown> }> =
                  pattern.sections ?? pattern.kinds.map((kind) => ({ kind }));
                insertNodesAt(
                  defs.map((section) =>
                    buildSmartSectionNode(section.kind, subscribeDefaults, section.props),
                  ),
                );
              }}
              className="block w-full rounded-card border border-border bg-surface p-2 text-left hover:border-primary hover:shadow-card"
            >
              <span className="flex h-24 flex-col gap-1 overflow-hidden rounded-input bg-surface-muted p-2">
                {pattern.kinds.map((kind, index) => (
                  <span
                    key={`${pattern.id}-${kind}-${index}`}
                    className={cn(
                      "block rounded-sm",
                      kind === "hero"
                        ? "h-8 bg-primary/30"
                        : kind === "cta" || kind === "subscribe-form"
                          ? "h-4 bg-accent/40"
                          : "h-3 bg-border",
                    )}
                  />
                ))}
              </span>
              <span className="mt-2 block text-sm font-semibold text-text">{pattern.label}</span>
              <span className="block text-xs text-text-muted">{pattern.description}</span>
            </button>
          ))}
          <p className="mt-3 text-xs text-text-muted">
            Want a full industry template?{" "}
            <button
              type="button"
              onClick={() => setTemplateModalOpen(true)}
              className="underline underline-offset-4 hover:text-primary"
            >
              Browse all templates
            </button>
            .
          </p>
        </div>
      </div>
      {templateModalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-4" role="dialog" aria-modal="true" aria-labelledby="template-gallery-title">
          <TemplateGalleryModal
            open={templateModalOpen}
            onClose={() => setTemplateModalOpen(false)}
            items={templateItems}
            itemsState={templateItemsState}
            busy={templateBusy}
            selectedTemplate={selectedTemplate ?? null}
            pages={templatePages}
            error={templateError ?? null}
            onSelectTemplate={openTemplate}
            onInsertPage={insertTemplatePage}
            onBack={() => {
              setSelectedTemplate(null);
              setTemplatePages([]);
            }}
          />
        </div>
      ) : null}
    </>
  );
});

function TemplateGalleryModal({
  open,
  onClose,
  items,
  itemsState,
  busy,
  selectedTemplate,
  pages,
  error,
  onSelectTemplate,
  onInsertPage,
  onBack,
}: {
  open: boolean;
  onClose: () => void;
  items: EditorTemplateItem[];
  itemsState: "loading" | "ready" | "error";
  busy: boolean;
  selectedTemplate: EditorTemplateItem | null;
  pages: EditorTemplatePage[];
  error: string | null;
  onSelectTemplate: (item: EditorTemplateItem) => void;
  onInsertPage: (page: EditorTemplatePage) => void;
  onBack: () => void;
}) {
  if (!open) return null;

  return (
    <div className="flex max-h-[90vh] w-full max-w-4xl flex-col rounded-card border border-border bg-surface p-4 shadow-card">
      <div className="flex shrink-0 items-center justify-between gap-2">
        <h2 id="template-gallery-title" className="text-h2">Choose a template</h2>
        <button
          type="button"
          onClick={onClose}
          className="h-9 rounded-input border border-border px-3 text-sm font-semibold text-text hover:bg-surface-muted"
        >
          Close
        </button>
      </div>

      <div className="mt-3 flex min-h-0 flex-1 flex-col overflow-hidden">
        {selectedTemplate === null ? (
          <TemplateList
            items={items}
            itemsState={itemsState}
            busy={busy}
            onSelectTemplate={onSelectTemplate}
          />
        ) : (
          <TemplatePages
            template={selectedTemplate}
            pages={pages}
            error={error}
            busy={busy}
            onInsertPage={onInsertPage}
            onBack={onBack}
          />
        )}
      </div>
    </div>
  );
}

function TemplateList({
  items,
  itemsState,
  busy,
  onSelectTemplate,
}: {
  items: EditorTemplateItem[];
  itemsState: "loading" | "ready" | "error";
  busy: boolean;
  onSelectTemplate: (item: EditorTemplateItem) => void;
}) {
  if (itemsState === "loading") {
    return <div className="flex min-h-48 items-center justify-center text-xs text-text-muted">Loading templates…</div>;
  }
  if (itemsState === "error" || items.length === 0) {
    return (
      <div className="rounded-card border border-border bg-surface p-4 text-center text-xs text-text-muted">
        No templates are available for your plan right now.
      </div>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto pr-1">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => (
          <button
            key={item.slug}
            type="button"
            disabled={!item.available || busy}
            onClick={() => void onSelectTemplate(item)}
            className={cn(
              "flex flex-col gap-2 rounded-card border p-3 text-left transition-colors hover:border-primary hover:shadow-card",
              !item.available ? "border-dashed opacity-60" : "border-border bg-surface",
            )}
          >
            <div className="flex items-start justify-between gap-2">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-input bg-surface-muted text-text-muted">
                <Sparkles size={14} strokeWidth={1.6} aria-hidden />
              </span>
              {item.featured ? (
                <span className="shrink-0 text-[11px] font-semibold text-primary">
                  Popular
                </span>
              ) : null}
            </div>
            <h3 className="text-sm font-semibold text-text">{item.name}</h3>
            <p className="line-clamp-2 text-xs text-text-muted">{item.tagline}</p>
            {item.tags.length > 0 ? (
              <p className="mt-1 truncate text-[11px] text-text-muted">
                {item.tags.slice(0, 3).join(" · ")}
              </p>
            ) : null}
            <div className="mt-auto flex items-center justify-between pt-2 text-[11px]">
              <span className="text-text-muted">{item.pageCount} pages</span>
              {!item.available ? (
                <span className="text-text-muted">Requires {item.requiredPlan}</span>
              ) : (
                <span className="text-accent-text">Included</span>
              )}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

function TemplatePages({
  template,
  pages,
  error,
  busy,
  onInsertPage,
  onBack,
}: {
  template: EditorTemplateItem;
  pages: EditorTemplatePage[];
  error: string | null;
  busy: boolean;
  onInsertPage: (page: EditorTemplatePage) => void;
  onBack: () => void;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-2 flex shrink-0 items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="flex h-8 items-center gap-1 rounded-input border border-border px-2 text-xs font-semibold text-text hover:bg-surface-muted"
        >
          <ArrowLeft size={13} strokeWidth={1.6} aria-hidden />
          Back to templates
        </button>
        <span className="text-xs font-semibold text-text-muted">{template.name}</span>
      </div>
      <p className="mb-3 text-[11px] text-text-muted">
        Pick a page to add its sections to your current page. You can edit everything after inserting it.
      </p>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {busy ? (
          <div className="flex min-h-48 items-center justify-center text-xs text-text-muted">Loading pages…</div>
        ) : error ? (
          <div className="p-3 text-xs text-danger-text">{error}</div>
        ) : pages.length === 0 ? (
          <div className="p-3 text-xs text-text-muted">This template has no pages.</div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {pages.map((page) => (
              <button
                key={page.id}
                type="button"
                onClick={() => void onInsertPage(page)}
                className="flex flex-col gap-2 rounded-card border p-3 text-left hover:border-primary hover:shadow-card"
              >
                <div className="flex h-24 shrink-0 items-end justify-between gap-2 rounded-input bg-surface-muted p-2">
                  <span className="rounded-input bg-primary-soft px-2 py-0.5 text-[10px] font-bold text-text">
                    Page {page.position + 1}
                  </span>
                  {page.isHome ? (
                    <span className="rounded-input bg-accent-soft px-2 py-0.5 text-[10px] font-bold text-accent-text">
                      Home
                    </span>
                  ) : null}
                </div>
                <h3 className="text-sm font-semibold text-text">{page.menuLabel || page.title}</h3>
                <p className="line-clamp-2 text-xs text-text-muted">{page.seoTitle || page.title}</p>
                <span className="mt-auto text-[10px] font-semibold text-text-muted">
                  {page.nodes.length} sections
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

type DropPosition = "before" | "inside" | "after";
type DropTargetState = { targetId: string; position: DropPosition } | null;

function smartSubLayerMatches(layer: SmartSubLayer, needle: string): boolean {
  if (
    layer.label.toLowerCase().includes(needle) ||
    (layer.preview && layer.preview.toLowerCase().includes(needle))
  ) {
    return true;
  }
  return Boolean(layer.children?.some((child) => smartSubLayerMatches(child, needle)));
}

function nodeMatchesNeedle(node: ContentNode, needle: string): boolean {
  if (!needle) return true;
  if (
    nodeLabel(node).toLowerCase().includes(needle) ||
    nodeTypeLabel(node.type, node.props).toLowerCase().includes(needle)
  ) {
    return true;
  }
  if (node.type === "smart") {
    const subs = getSmartSubLayers(node);
    if (subs.some((sub) => smartSubLayerMatches(sub, needle))) return true;
  }
  return Boolean(node.children?.some((child) => nodeMatchesNeedle(child, needle)));
}

function collectExpandableIds(root: ContentNode): string[] {
  const ids: string[] = [];
  function walk(node: ContentNode) {
    const hasChildren = (node.children?.length ?? 0) > 0;
    const hasSmartSubs = node.type === "smart" && getSmartSubLayers(node).length > 0;
    if (hasChildren || hasSmartSubs) {
      if (node.type !== "page") ids.push(node.id);
      if (node.type === "smart") {
        const subs = getSmartSubLayers(node);
        const walkSub = (sub: SmartSubLayer) => {
          if (sub.children && sub.children.length > 0) {
            ids.push(sub.id);
            sub.children.forEach(walkSub);
          }
        };
        subs.forEach(walkSub);
      }
      for (const child of node.children ?? []) walk(child);
    }
  }
  walk(root);
  return ids;
}

const LayersTab = React.memo(function LayersTab({ rootId, count }: { rootId: string; count: number }) {
  // Empty by default so EVERY parent, child, sub-child, and low-level leaf layer is expanded and visible!
  const [collapsedIds, setCollapsedIds] = React.useState<Set<string>>(() => new Set());
  const [filter, setFilter] = React.useState("");
  const draggedIdRef = React.useRef<string | null>(null);
  const storeDraggingId = useEditorStore((state) => state.draggingId);
  const setStoreDragging = useEditorStore((state) => state.setDragging);
  const [draggedId, setDraggedId] = React.useState<string | null>(null);
  const effectiveDraggedId = draggedId ?? storeDraggingId;
  const [dropTarget, setDropTarget] = React.useState<DropTargetState>(null);

  const maxNodes = customCodeLimits.maxNodes;
  const needle = filter.trim().toLowerCase();

  const toggleCollapse = React.useCallback((id: string) => {
    setCollapsedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const expandAll = React.useCallback(() => {
    setCollapsedIds(new Set());
  }, []);

  const collapseAll = React.useCallback(() => {
    const root = useEditorStore.getState().content.root;
    setCollapsedIds(new Set(collectExpandableIds(root)));
  }, []);

  const handleStartDrag = React.useCallback((id: string) => {
    draggedIdRef.current = id;
    setDraggedId(id);
    setStoreDragging(id);
  }, [setStoreDragging]);

  const handleEndDrag = React.useCallback(() => {
    draggedIdRef.current = null;
    setDraggedId(null);
    setStoreDragging(null);
    setDropTarget(null);
  }, [setStoreDragging]);

  const handleDrop = React.useCallback((targetId: string, position: DropPosition, transferId?: string) => {
    const srcId = draggedIdRef.current || useEditorStore.getState().draggingId || transferId || null;
    draggedIdRef.current = null;
    setDraggedId(null);
    setStoreDragging(null);
    setDropTarget(null);
    if (!srcId || srcId === targetId) return;

    const store = useEditorStore.getState();
    const index = getTreeIndex(store.content.root);
    const dragged = index.nodesById.get(srcId);
    const target = index.nodesById.get(targetId);
    if (!dragged || !target) return;

    if (position === "inside" || targetId === store.content.root.id) {
      if (isContainerType(target.type) && acceptsChild(target, dragged)) {
        store.move(srcId, target.id, target.children?.length ?? 0);
        return;
      }
    }

    const targetParentInfo = index.parentById.get(targetId);
    const fromInfo = index.parentById.get(srcId);
    if (!targetParentInfo) return;

    let insertIdx = position === "after" ? targetParentInfo.index + 1 : targetParentInfo.index;
    if (fromInfo && fromInfo.parentId === targetParentInfo.parentId && fromInfo.index < insertIdx) {
      insertIdx -= 1;
    }
    store.move(srcId, targetParentInfo.parentId, insertIdx);
  }, [setStoreDragging]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 space-y-2 border-b border-border p-2">
        <div className="flex items-center gap-1">
          <label className="relative min-w-0 flex-1">
            <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted" />
            <input
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder="Filter layers…"
              aria-label="Filter layers"
              className="h-7 w-full rounded-input border border-border bg-surface pl-7 pr-2 text-xs text-text outline-none focus:border-primary"
            />
          </label>
          <button
            type="button"
            onClick={expandAll}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-input border border-border text-text-muted hover:bg-surface-muted hover:text-text"
            aria-label="Expand all layers"
            title="Expand all layers"
          >
            <ChevronsUpDown size={13} />
          </button>
          <button
            type="button"
            onClick={collapseAll}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-input border border-border text-text-muted hover:bg-surface-muted hover:text-text"
            aria-label="Collapse all layers"
            title="Collapse all layers"
          >
            <ChevronsDownUp size={13} />
          </button>
        </div>
        <p className="text-[11px] text-text-muted">
          Click any layer or inside item to jump straight to editing it. Drag rows to reorder.
        </p>
      </div>

      <div className="flex-1 overflow-auto p-2" role="tree" aria-label="Page layers">
        <LayerRow
          nodeId={rootId}
          depth={0}
          collapsedIds={collapsedIds}
          onToggleCollapse={toggleCollapse}
          filterNeedle={needle}
          draggedId={effectiveDraggedId}
          dropTarget={dropTarget}
          onDragStartNode={handleStartDrag}
          onDragEndNode={handleEndDrag}
          onSetDropTarget={setDropTarget}
          onDropNode={handleDrop}
        />
      </div>

      <div className={cn("border-t border-border px-3 py-2 text-xs", count >= maxNodes ? "font-semibold text-danger-text" : "text-text-muted")}>
        {count.toLocaleString()} of {maxNodes.toLocaleString()} blocks used
      </div>
    </div>
  );
});

const LayerRow = React.memo(function LayerRow({
  nodeId,
  depth,
  collapsedIds,
  onToggleCollapse,
  filterNeedle,
  draggedId,
  dropTarget,
  onDragStartNode,
  onDragEndNode,
  onSetDropTarget,
  onDropNode,
}: {
  nodeId: string;
  depth: number;
  collapsedIds: Set<string>;
  onToggleCollapse: (id: string) => void;
  filterNeedle: string;
  draggedId: string | null;
  dropTarget: DropTargetState;
  onDragStartNode: (id: string) => void;
  onDragEndNode: () => void;
  onSetDropTarget: (next: DropTargetState) => void;
  onDropNode: (targetId: string, position: DropPosition, transferId?: string) => void;
}) {
  const node = useNodeById(nodeId);
  const childIds = useNodeChildrenIds(nodeId);
  const isSelected = useEditorStore((state) => state.selectedId === nodeId);
  const selectedPart = useEditorStore((state) =>
    state.selectedPart?.nodeId === nodeId ? state.selectedPart : null,
  );
  const select = useEditorStore((state) => state.select);
  const selectPart = useEditorStore((state) => state.selectPart);
  const moveSibling = useEditorStore((state) => state.moveSibling);
  const duplicate = useEditorStore((state) => state.duplicate);
  const remove = useEditorStore((state) => state.remove);
  const unpackSmartSection = useEditorStore((state) => state.unpackSmartSection);

  if (!node) return null;
  if (filterNeedle && node.type !== "page" && !nodeMatchesNeedle(node, filterNeedle)) {
    return null;
  }

  const smartSubs = node.type === "smart" ? getSmartSubLayers(node) : [];
  const hasRealChildren = childIds.length > 0;
  const isContainer = isContainerType(node.type);
  const hasAnyChildren = hasRealChildren || smartSubs.length > 0;
  const isOpen = filterNeedle.length > 0 || !collapsedIds.has(node.id);
  const Icon = NODE_ICONS[node.type] ?? Box;
  const isRoot = node.type === "page";
  const kind = String(node.props?.kind ?? "");
  const canUnpack =
    node.type === "smart" &&
    kind !== "contact-form" &&
    kind !== "subscribe-form" &&
    kind !== "newsletter" &&
    !node.locked;

  const activeDropPos = dropTarget?.targetId === node.id ? dropTarget.position : null;

  function computeDropPosition(event: React.DragEvent<HTMLDivElement>): DropPosition {
    if (!node) return "after";
    const rect = event.currentTarget.getBoundingClientRect();
    const relY = (event.clientY - rect.top) / Math.max(1, rect.height);
    const state = useEditorStore.getState();
    const activeDragId = draggedId ?? state.draggingId;
    const draggedNode = activeDragId ? getTreeIndex(state.content.root).nodesById.get(activeDragId) : undefined;
    const canDropInside =
      isContainer && (draggedNode ? acceptsChild(node, draggedNode) : true);

    if (isRoot) return "inside";
    if (canDropInside && relY > 0.2 && relY < 0.8) return "inside";
    return relY < 0.5 ? "before" : "after";
  }

  return (
    <div role="treeitem" aria-expanded={hasAnyChildren ? isOpen : undefined} aria-selected={isSelected}>
      <div
        className={cn(
          "group relative flex min-h-8 items-center gap-1 rounded-input pr-1 text-xs",
          isSelected && !selectedPart
            ? "bg-primary-soft font-semibold text-text"
            : isSelected
              ? "bg-surface-muted font-semibold text-text"
              : "text-text hover:bg-surface-muted",
          activeDropPos === "inside" && draggedId !== node.id ? "ring-2 ring-primary bg-primary-soft/60" : "",
          activeDropPos === "before" && draggedId !== node.id ? "border-t-2 border-primary" : "",
          activeDropPos === "after" && draggedId !== node.id ? "border-b-2 border-primary" : "",
          draggedId === node.id ? "opacity-40" : "",
        )}
        style={{ paddingLeft: Math.min(depth, 7) * 14 + 4 }}
        draggable={!isRoot && !node.locked}
        onDragStart={(event) => {
          if (isRoot || node.locked) return;
          event.stopPropagation();
          event.dataTransfer.setData("text/plain", node.id);
          event.dataTransfer.effectAllowed = "move";
          onDragStartNode(node.id);
        }}
        onDragEnd={() => onDragEndNode()}
        onDragOver={(event) => {
          const activeDragId = draggedId ?? useEditorStore.getState().draggingId;
          if (activeDragId === node.id) return;
          event.preventDefault();
          event.stopPropagation();
          event.dataTransfer.dropEffect = "move";
          const nextPos = computeDropPosition(event);
          if (dropTarget?.targetId !== node.id || dropTarget?.position !== nextPos) {
            onSetDropTarget({ targetId: node.id, position: nextPos });
          }
        }}
        onDrop={(event) => {
          event.preventDefault();
          event.stopPropagation();
          const transferId = event.dataTransfer.getData("text/plain") || undefined;
          const nextPos = computeDropPosition(event);
          onDropNode(node.id, nextPos, transferId);
        }}
      >
        {!isRoot ? (
          <GripVertical
            size={12}
            className="shrink-0 cursor-grab text-text-muted opacity-35 group-hover:opacity-100"
            aria-hidden
          />
        ) : null}
        {hasAnyChildren ? (
          <button
            type="button"
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-text-muted hover:bg-surface"
            onClick={(event) => {
              event.stopPropagation();
              onToggleCollapse(node.id);
            }}
            aria-label={isOpen ? "Collapse layer" : "Expand layer"}
          >
            {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </button>
        ) : (
          <span className="h-5 w-5 shrink-0" />
        )}
        <button
          type="button"
          onClick={() => select(node.id)}
          className="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left"
        >
          <Icon
            size={14}
            strokeWidth={1.7}
            className={cn("shrink-0", isRoot ? "text-primary" : "text-text-muted")}
            aria-hidden
          />
          <span className="truncate">{nodeLabel(node)}</span>
          {node.locked ? <Lock size={11} className="shrink-0 text-text-muted" aria-label="Locked" /> : null}
          {(typeof node.hidden === "boolean" ? node.hidden : node.hidden?.all) ? (
            <EyeOff size={11} className="shrink-0 text-text-muted" aria-label="Hidden" />
          ) : null}
        </button>
        {!isRoot ? (
          <span className="hidden shrink-0 items-center gap-0.5 bg-surface-muted/80 pl-1 group-hover:flex group-focus-within:flex">
            {canUnpack ? (
              <IconButton
                label="Break into individual editable blocks"
                onClick={() => unpackSmartSection(node.id)}
              >
                <SplitSquareVertical size={12} />
              </IconButton>
            ) : null}
            <IconButton label="Move up" onClick={() => moveSibling(node.id, -1)}>
              <ArrowUp size={12} />
            </IconButton>
            <IconButton label="Move down" onClick={() => moveSibling(node.id, 1)}>
              <ArrowDown size={12} />
            </IconButton>
            <IconButton label="Duplicate" onClick={() => duplicate(node.id)}>
              <Copy size={12} />
            </IconButton>
            <IconButton label="Delete" onClick={() => remove(node.id)}>
              <Trash2 size={12} />
            </IconButton>
          </span>
        ) : null}
      </div>

      {isOpen && hasRealChildren
        ? childIds.map((childId) => (
            <LayerRow
              key={childId}
              nodeId={childId}
              depth={depth + 1}
              collapsedIds={collapsedIds}
              onToggleCollapse={onToggleCollapse}
              filterNeedle={filterNeedle}
              draggedId={draggedId}
              dropTarget={dropTarget}
              onDragStartNode={onDragStartNode}
              onDragEndNode={onDragEndNode}
              onSetDropTarget={onSetDropTarget}
              onDropNode={onDropNode}
            />
          ))
        : null}

      {isOpen && isContainer && !hasRealChildren && draggedId && draggedId !== node.id ? (
        <div
          onDragOver={(event) => {
            event.preventDefault();
            event.stopPropagation();
            event.dataTransfer.dropEffect = "move";
            if (dropTarget?.targetId !== node.id || dropTarget?.position !== "inside") {
              onSetDropTarget({ targetId: node.id, position: "inside" });
            }
          }}
          onDrop={(event) => {
            event.preventDefault();
            event.stopPropagation();
            const transferId = event.dataTransfer.getData("text/plain") || undefined;
            onDropNode(node.id, "inside", transferId);
          }}
          className="my-0.5 rounded-input border border-dashed border-primary/70 bg-primary-soft/40 py-1 pr-2 text-[11px] font-medium text-primary"
          style={{ marginLeft: Math.min(depth + 1, 7) * 14 + 8 }}
        >
          Drop inside {nodeLabel(node)}
        </div>
      ) : null}

      {isOpen && smartSubs.length > 0
        ? smartSubs.map((sub) => (
            <SmartSubLayerRow
              key={sub.id}
              smartNodeId={node.id}
              layer={sub}
              depth={depth + 1}
              collapsedIds={collapsedIds}
              onToggleCollapse={onToggleCollapse}
              filterNeedle={filterNeedle}
              selectedPart={selectedPart}
              onSelectPart={selectPart}
            />
          ))
        : null}
    </div>
  );
});

const SmartSubLayerRow = React.memo(function SmartSubLayerRow({
  smartNodeId,
  layer,
  depth,
  collapsedIds,
  onToggleCollapse,
  filterNeedle,
  selectedPart,
  onSelectPart,
}: {
  smartNodeId: string;
  layer: SmartSubLayer;
  depth: number;
  collapsedIds: Set<string>;
  onToggleCollapse: (id: string) => void;
  filterNeedle: string;
  selectedPart: SelectedPart | null;
  onSelectPart: (
    nodeId: string,
    partKey: string,
    fieldKey?: string,
    itemIndex?: number,
    tabIndex?: number,
  ) => void;
}) {
  if (filterNeedle && !smartSubLayerMatches(layer, filterNeedle)) {
    return null;
  }

  const children = layer.children ?? [];
  const hasChildren = children.length > 0;
  const isOpen = filterNeedle.length > 0 || !collapsedIds.has(layer.id);
  const Icon = layer.icon;
  const isPartSelected =
    selectedPart != null &&
    selectedPart.partKey === layer.partKey &&
    (layer.fieldKey ? selectedPart.fieldKey === layer.fieldKey || !selectedPart.fieldKey : true) &&
    selectedPart.itemIndex === layer.itemIndex &&
    selectedPart.tabIndex === layer.tabIndex;

  return (
    <div role="treeitem" aria-expanded={hasChildren ? isOpen : undefined} aria-selected={isPartSelected}>
      <div
        className={cn(
          "flex min-h-7 items-center gap-1 rounded-input pr-2 text-xs",
          isPartSelected ? "bg-primary-soft font-semibold text-text" : "text-text-muted hover:bg-surface-muted hover:text-text",
        )}
        style={{ paddingLeft: Math.min(depth, 7) * 14 + 16 }}
      >
        {hasChildren ? (
          <button
            type="button"
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-text-muted hover:bg-surface"
            onClick={(event) => {
              event.stopPropagation();
              onToggleCollapse(layer.id);
            }}
            aria-label={isOpen ? "Collapse item" : "Expand item"}
          >
            {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </button>
        ) : (
          <span className="h-5 w-4 shrink-0" />
        )}
        <button
          type="button"
          onClick={() =>
            onSelectPart(smartNodeId, layer.partKey, layer.fieldKey, layer.itemIndex, layer.tabIndex)
          }
          className="flex min-w-0 flex-1 items-center gap-1.5 py-1 text-left"
        >
          <Icon size={13} strokeWidth={1.7} className="shrink-0 opacity-75" aria-hidden />
          <span className="truncate text-text">{layer.label}</span>
          {layer.preview ? (
            <span className="ml-auto shrink-0 truncate max-w-[90px] text-[10px] text-text-muted">
              {layer.preview}
            </span>
          ) : null}
        </button>
      </div>
      {isOpen && hasChildren
        ? children.map((child) => (
            <SmartSubLayerRow
              key={child.id}
              smartNodeId={smartNodeId}
              layer={child}
              depth={depth + 1}
              collapsedIds={collapsedIds}
              onToggleCollapse={onToggleCollapse}
              filterNeedle={filterNeedle}
              selectedPart={selectedPart}
              onSelectPart={onSelectPart}
            />
          ))
        : null}
    </div>
  );
});

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      className="flex h-6 w-6 items-center justify-center rounded text-text-muted hover:bg-surface hover:text-text"
      aria-label={label}
      title={label}
    >
      {children}
    </button>
  );
}
