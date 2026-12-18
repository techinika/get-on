"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Eye,
  Monitor,
  Pencil,
  Redo2,
  Rocket,
  Save,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Tablet,
  Undo2,
  X,
} from "lucide-react";
import { type PageContentV5, type Theme } from "@get-on/blocks";
import type { RenderImage } from "@get-on/renderer";
import { cn } from "@/lib/utils";
import { selectPageDiagnostics, useEditorStore, type Device, type Zoom } from "@/lib/editor/v5-store";
import {
  generateEditorPage,
  saveEditorSiteSettings,
  savePageContent,
  type EditorMediaItem,
} from "./actions";
import {
  DEFAULT_PROMPT_TUNING,
  findArchetypeCatalogItem,
  type PromptTuningConfig,
} from "@/lib/ai/prompt-tuning";
import type { SubscribeSettings } from "@/lib/subscribe/types";
import { EditorCanvas, type CanvasBusiness } from "./canvas";
import { LeftPanel } from "./left-panel";
import { Inspector } from "./inspector";
import { PromptTuningDialog } from "./prompt-tuning-dialog";

const DEVICES: { id: Device; label: string; icon: typeof Monitor }[] = [
  { id: "computer", label: "Desktop", icon: Monitor },
  { id: "tablet", label: "Tablet", icon: Tablet },
  { id: "phone", label: "Phone", icon: Smartphone },
];

function flushInlineEditor() {
  if (typeof document === "undefined") return;
  const frame = document.querySelector<HTMLIFrameElement>('iframe[title="Page canvas"]');
  const active = frame?.contentDocument?.querySelector<HTMLElement>('[contenteditable="true"]');
  if (active) active.blur();
}

export function EditorShell({
  projectId,
  pageId,
  title,
  initialShowInMenu = true,
  initialSeoTitle = "",
  initialSeoDescription = "",
  initialContent,
  revision,
  theme,
  business,
  media,
  nav,
  protect,
  path,
  activePlugins = [],
  subscribeDefaults,
  initialPromptTuning,
}: {
  projectId: string;
  pageId: string;
  title: string;
  initialShowInMenu?: boolean;
  initialSeoTitle?: string;
  initialSeoDescription?: string;
  path: string;
  initialContent: PageContentV5;
  revision: number;
  theme: Theme;
  business: CanvasBusiness;
  media: Array<[string, RenderImage]>;
  nav: { label: string; href: string; pageId: string }[];
  protect: boolean;
  activePlugins?: string[];
  subscribeDefaults?: SubscribeSettings;
  initialPromptTuning?: PromptTuningConfig;
}) {
  const router = useRouter();
  const content = useEditorStore((state) => state.content);
  const saveState = useEditorStore((state) => state.saveState);
  const lastError = useEditorStore((state) => state.lastError);
  const mode = useEditorStore((state) => state.mode);
  const width = useEditorStore((state) => state.width);
  const zoom = useEditorStore((state) => state.zoom);
  const device = useEditorStore((state) => state.device);
  const canUndo = useEditorStore((state) => state.past.length > 0);
  const canRedo = useEditorStore((state) => state.future.length > 0);
  const loadedPage = React.useRef<string | null>(null);
  const activePage = React.useRef<string | null>(null);
  const savingPromiseRef = React.useRef<Promise<boolean> | null>(null);
  const [pageTitle, setPageTitle] = React.useState(title);
  const [pagePath, setPagePath] = React.useState(path);
  const [showInMenu, setShowInMenu] = React.useState(initialShowInMenu);
  const [seoTitle, setSeoTitle] = React.useState(initialSeoTitle);
  const [seoDescription, setSeoDescription] = React.useState(initialSeoDescription);
  const [themeState, setThemeState] = React.useState<Theme>(theme);
  const [businessState, setBusinessState] = React.useState<CanvasBusiness>(business);
  const [mediaState, setMediaState] = React.useState<Array<[string, RenderImage]>>(media);
  const [navState, setNavState] = React.useState(nav);
  const [chromeFocus, setChromeFocus] = React.useState<{
    area: "header" | "footer" | "site";
    seq: number;
  } | null>(null);
  const [tuningState, setTuningState] = React.useState<PromptTuningConfig>(
    initialPromptTuning ?? DEFAULT_PROMPT_TUNING,
  );
  const [tuneOpen, setTuneOpen] = React.useState(false);
  const [aiOpen, setAiOpen] = React.useState(false);
  const [aiBrief, setAiBrief] = React.useState("");
  const [aiBusy, setAiBusy] = React.useState(false);
  const [aiMessage, setAiMessage] = React.useState<string | null>(null);
  const [conflict, setConflict] = React.useState(false);
  const [navigatingTo, setNavigatingTo] = React.useState<string | null>(null);

  const handleMediaUploaded = React.useCallback((item: EditorMediaItem) => {
    setMediaState((prev) => {
      const next = prev.filter(([id]) => id !== item.id);
      return [
        [
          item.id,
          {
            src: item.src,
            alt: item.alt,
            width: item.width,
            height: item.height,
            mime: item.mime ?? null,
          },
        ],
        ...next,
      ];
    });
  }, []);

  const handlePageBasicsUpdated = React.useCallback(
    (patch: {
      title: string;
      path: string;
      showInMenu: boolean;
      seoTitle?: string;
      seoDescription?: string;
    }) => {
      setPageTitle(patch.title);
      setPagePath(patch.path);
      setShowInMenu(patch.showInMenu);
      if (patch.seoTitle !== undefined) setSeoTitle(patch.seoTitle);
      if (patch.seoDescription !== undefined) setSeoDescription(patch.seoDescription);
      setNavState((prev) => {
        const href = patch.path === "/" || patch.path === "" ? "/" : `/${patch.path.replace(/^\//, "")}`;
        const exists = prev.some((item) => item.pageId === pageId);
        if (!patch.showInMenu) {
          return prev.filter((item) => item.pageId !== pageId);
        }
        if (exists) {
          return prev.map((item) => (item.pageId === pageId ? { ...item, label: patch.title, href } : item));
        }
        return [...prev, { pageId, label: patch.title, href }];
      });
    },
    [pageId],
  );

  const handleSelectChrome = React.useCallback((area: "header" | "footer") => {
    const store = useEditorStore.getState();
    store.select("page");
    store.toggleRight(true);
    setChromeFocus((prev) => ({ area, seq: (prev?.seq ?? 0) + 1 }));
  }, []);

  const diagnostics = selectPageDiagnostics(content, pagePath === "/");
  const diagnosticErrors = diagnostics.filter((item) => item.severity === "error").length;

  const saveNow = React.useCallback(async (): Promise<boolean> => {
    flushInlineEditor();
    if (savingPromiseRef.current) return savingPromiseRef.current;

    const task = (async () => {
      while (true) {
        const current = useEditorStore.getState();
        if (current.saveState === "saved") return true;
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          current.setSaveState("offline", "Offline. Reconnect to save your draft.");
          return false;
        }
        const snapshot = current.content;
        current.setSaveState("saving");
        const result = await savePageContent({
          projectId,
          pageId,
          content: snapshot,
          expectedRevision: current.revision,
        });
        if (activePage.current !== pageId) return false;
        if (result.ok) {
          const latest = useEditorStore.getState();
          if (latest.content === snapshot) {
            latest.markSaved(snapshot, result.revision);
            return true;
          }
          useEditorStore.setState({ savedContent: snapshot, revision: result.revision, saveState: "unsaved" });
          continue;
        }
        if (result.code === "REVISION_CONFLICT") {
          setConflict(true);
          useEditorStore.getState().setSaveState("error", result.message);
          return false;
        }
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          useEditorStore.getState().setSaveState("offline");
          return false;
        }
        useEditorStore.getState().setSaveState("error", result.message);
        return false;
      }
    })().catch(() => {
      if (activePage.current === pageId) {
        const online = navigator.onLine;
        useEditorStore.getState().setSaveState(online ? "error" : "offline", online
          ? "Couldn’t confirm the save. Try saving again."
          : "Offline. Reconnect to save your draft.");
      }
      return false;
    });

    // Share only the in-flight save. finally() creates a different promise.
    savingPromiseRef.current = task;
    try {
      return await task;
    } finally {
      if (savingPromiseRef.current === task) savingPromiseRef.current = null;
    }
  }, [pageId, projectId]);

  const navigateWithSave = React.useCallback(
    async (href: string) => {
      if (navigatingTo) return;
      flushInlineEditor();
      const state = useEditorStore.getState();
      if (state.saveState !== "saved") {
        setNavigatingTo(href);
        const ok = await saveNow();
        setNavigatingTo(null);
        if (!ok) return;
      }
      router.push(href);
    },
    [navigatingTo, router, saveNow],
  );

  async function generatePage() {
    if (aiBusy || aiBrief.trim().length === 0) return;
    setAiBusy(true);
    setAiMessage(null);
    try {
      const result = await generateEditorPage({
        projectId,
        brief: aiBrief.trim(),
        tuningOverride: tuningState,
      });
      if (activePage.current !== pageId) return;
      if (!result.ok) {
        setAiMessage(result.message);
        return;
      }
      useEditorStore.getState().insertNodesAt(result.nodes);
      setAiOpen(false);
      setAiBrief("");
    } catch {
      setAiMessage("We couldn’t generate the page. Your edits are still here.");
    } finally {
      setAiBusy(false);
    }
  }

  const handleApplyArchetypeTheme = React.useCallback(
    async (nextTheme: Theme): Promise<boolean> => {
      setThemeState(nextTheme);
      const res = await saveEditorSiteSettings({
        projectId,
        theme: nextTheme,
      });
      return res.ok;
    },
    [projectId],
  );

  React.useEffect(() => {
    activePage.current = pageId;
    return () => {
      activePage.current = null;
      savingPromiseRef.current = null;
    };
  }, [pageId]);

  React.useEffect(() => {
    const store = useEditorStore.getState();
    // Revalidation can return the last saved snapshot while the user is typing.
    if (loadedPage.current === pageId && (store.saveState !== "saved" || revision <= store.revision)) return;
    loadedPage.current = pageId;
    store.setContent(initialContent, { history: false });
    useEditorStore.setState({ savedContent: initialContent, revision, saveState: "saved", past: [], future: [], lastError: null });
  }, [pageId, initialContent, revision]);

  React.useEffect(() => {
    const onOffline = () => {
      const state = useEditorStore.getState();
      if (state.saveState === "unsaved" || state.saveState === "error") state.setSaveState("offline");
    };
    const onOnline = () => {
      if (useEditorStore.getState().saveState === "offline") useEditorStore.getState().setSaveState("unsaved");
    };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, []);

  React.useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      const state = useEditorStore.getState();
      if (state.saveState !== "saved") {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  React.useEffect(() => {
    if (saveState !== "unsaved") return;
    const state = useEditorStore.getState();
    if (state.saveState !== "unsaved") return;
    if (!navigator.onLine) {
      state.setSaveState("offline");
      return;
    }
    const timer = window.setTimeout(() => {
      void saveNow();
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [content, saveState, saveNow]);

  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (aiOpen) {
          event.preventDefault();
          setAiOpen(false);
          return;
        }
        if (conflict) {
          event.preventDefault();
          setConflict(false);
          return;
        }
        const store = useEditorStore.getState();
        if (store.lastError) {
          store.clearError();
        }
      }
      const target = event.target as HTMLElement | null;
      const typing = target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || target?.tagName === "SELECT" || target?.isContentEditable;
      const store = useEditorStore.getState();
      const command = event.metaKey || event.ctrlKey;
      if (command && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void saveNow();
        return;
      }
      if (typing) return;
      if (command && event.key.toLowerCase() === "z" && !event.shiftKey) {
        event.preventDefault();
        store.undo();
      } else if ((command && event.key.toLowerCase() === "z" && event.shiftKey) || (command && event.key.toLowerCase() === "y")) {
        event.preventDefault();
        store.redo();
      } else if (event.key === "Delete" || event.key === "Backspace") {
        if (store.selectedId && store.selectedId !== "page") {
          event.preventDefault();
          store.remove(store.selectedId);
        }
      } else if (command && event.key.toLowerCase() === "d") {
        if (store.selectedId) {
          event.preventDefault();
          store.duplicate(store.selectedId);
        }
      } else if (event.altKey && event.key === "ArrowUp") {
        if (store.selectedId) {
          event.preventDefault();
          store.moveSibling(store.selectedId, -1);
        }
      } else if (event.altKey && event.key === "ArrowDown") {
        if (store.selectedId) {
          event.preventDefault();
          store.moveSibling(store.selectedId, 1);
        }
      } else if (command && event.key.toLowerCase() === "p" && event.altKey) {
        event.preventDefault();
        store.setMode(store.mode === "edit" ? "preview" : "edit");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [aiOpen, conflict, saveNow]);

  const status = saveStatus(saveState);

  return (
    <div className="flex h-[calc(100dvh-3.5rem)] flex-col gap-3 overflow-hidden bg-surface-muted p-3 min-[640px]:h-[calc(100dvh-4rem)]">
      <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-2 rounded-card border border-border bg-surface px-3 py-1.5">
        <button
          type="button"
          onClick={() => void navigateWithSave(`/dashboard/projects/${projectId}/pages`)}
          disabled={navigatingTo !== null}
          className="flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-input px-2 text-sm font-semibold text-text hover:bg-surface-muted disabled:opacity-50"
        >
          <ArrowLeft size={16} strokeWidth={1.75} aria-hidden />
          Pages
        </button>
        <span className="h-6 w-px shrink-0 bg-border" aria-hidden />
        <div className="min-w-0 max-w-[260px]">
          <p className="truncate text-sm font-semibold text-text">{pageTitle}</p>
          <p
            className={cn(
              "truncate text-[11px]",
              saveState === "error" || Boolean(lastError) ? "text-danger-text font-medium" : "text-text-muted",
            )}
            role="status"
          >
            {lastError ?? status}
          </p>
        </div>
        {lastError ? (
          <button
            type="button"
            onClick={() => useEditorStore.getState().clearError()}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-input text-danger-text hover:bg-danger-soft"
            aria-label="Dismiss error"
            title="Dismiss message"
          >
            <X size={13} />
          </button>
        ) : null}
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {diagnosticErrors > 0 ? (
            <button
              type="button"
              onClick={() => {
                const store = useEditorStore.getState();
                store.select("page");
                store.toggleRight(true);
              }}
              className="flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-input border border-danger bg-danger-soft px-2.5 text-xs font-semibold text-danger-text hover:opacity-90"
              title="Review page issues before publishing"
            >
              <AlertTriangle size={13} aria-hidden />
              {diagnosticErrors} {diagnosticErrors === 1 ? "issue" : "issues"}
            </button>
          ) : null}
          <IconButton label="Undo (⌘Z)" disabled={!canUndo} onClick={() => useEditorStore.getState().undo()}>
            <Undo2 size={17} />
          </IconButton>
          <IconButton label="Redo (⇧⌘Z)" disabled={!canRedo} onClick={() => useEditorStore.getState().redo()}>
            <Redo2 size={17} />
          </IconButton>
          <button
            type="button"
            onClick={() => void saveNow()}
            disabled={saveState === "saved" || saveState === "saving"}
            title="Save draft (⌘S)"
            className={cn(
              "flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-input border px-3 text-sm font-semibold disabled:opacity-50",
              saveState === "error"
                ? "border-danger bg-danger-soft text-danger-text hover:opacity-90"
                : "border-border bg-surface text-text hover:bg-surface-muted",
            )}
          >
            {saveState === "saved" ? <Check size={15} /> : <Save size={15} />}
            {saveState === "saving" ? "Saving…" : saveState === "saved" ? "Saved" : "Save"}
          </button>
          <button
            type="button"
            onClick={() => setTuneOpen(true)}
            className="flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-input border border-border px-3 text-sm font-semibold hover:bg-surface-muted"
            title="Refine site archetype, prompt instructions, and generation parameters"
          >
            <SlidersHorizontal size={15} /> Tune AI
          </button>
          <button
            type="button"
            onClick={() => setAiOpen(true)}
            className="flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-input border border-border px-3 text-sm font-semibold hover:bg-surface-muted"
          >
            <Sparkles size={15} /> Generate
          </button>
          <button
            type="button"
            onClick={() => void navigateWithSave(`/dashboard/projects/${projectId}/publish`)}
            disabled={navigatingTo !== null}
            className="flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-input bg-primary px-3 text-sm font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-50"
          >
            <Rocket size={15} /> {navigatingTo ? "Saving…" : "Publish"}
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 gap-3 overflow-hidden">
        <div className="flex min-w-0 flex-1 overflow-hidden rounded-card border border-border bg-surface">
          <LeftPanel
            projectId={projectId}
            activePlugins={activePlugins}
            subscribeDefaults={subscribeDefaults}
            promptTuning={tuningState}
            onOpenTuning={() => setTuneOpen(true)}
          />
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex min-h-12 flex-wrap items-center gap-2 border-b border-border px-2">
              <div className="flex h-9 items-center rounded-input border border-border p-0.5">
                <button
                  type="button"
                  onClick={() => useEditorStore.getState().setMode("edit")}
                  aria-pressed={mode === "edit"}
                  className={cn(
                    "flex h-8 items-center gap-1 rounded px-2 text-xs font-semibold",
                    mode === "edit" ? "bg-surface-muted text-text" : "text-text-muted",
                  )}
                >
                  <Pencil size={13} /> Edit
                </button>
                <button
                  type="button"
                  onClick={() => useEditorStore.getState().setMode("preview")}
                  aria-pressed={mode === "preview"}
                  className={cn(
                    "flex h-8 items-center gap-1 rounded px-2 text-xs font-semibold",
                    mode === "preview" ? "bg-surface-muted text-text" : "text-text-muted",
                  )}
                >
                  <Eye size={13} /> Preview
                </button>
              </div>
              <div className="ml-auto flex items-center gap-1">
                {DEVICES.map((item) => {
                  const Icon = item.icon;
                  return (
                    <IconButton
                      key={item.id}
                      label={item.label}
                      active={device === item.id}
                      onClick={() => useEditorStore.getState().setDevice(item.id)}
                    >
                      <Icon size={16} />
                    </IconButton>
                  );
                })}
                <input
                  type="number"
                  min={320}
                  max={1920}
                  value={width}
                  onChange={(event) => useEditorStore.getState().setWidth(Number(event.target.value))}
                  aria-label="Frame width in pixels"
                  className="h-8 w-[72px] rounded-input border border-border bg-surface px-2 text-xs"
                />
                <select
                  aria-label="Zoom"
                  value={String(zoom)}
                  onChange={(event) =>
                    useEditorStore.getState().setZoom(event.target.value === "fit" ? "fit" : (Number(event.target.value) as Zoom))
                  }
                  className="h-8 rounded-input border border-border bg-surface px-1 text-xs"
                >
                  <option value="fit">Fit</option>
                  {[50, 75, 100, 125, 150, 200].map((value) => (
                    <option key={value} value={value}>
                      {value}%
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <EditorCanvas
              content={content}
              theme={themeState}
              business={businessState}
              media={mediaState}
              nav={navState}
              protect={protect}
              activePlugins={activePlugins}
              subscribeDefaults={subscribeDefaults}
              reportHref={`/report-site?host=${encodeURIComponent(businessState.name)}`}
              onSelectChrome={handleSelectChrome}
            />
            <div className="flex min-h-8 items-center gap-2 border-t border-border px-3 text-[11px] text-text-muted">
              {mode === "preview"
                ? "Preview mode. Switch to Edit to make changes."
                : "Click any block, header, or footer on the page to edit it. Double-click headings or text to type directly."}
            </div>
          </div>
        </div>
        <Inspector
          projectId={projectId}
          pageId={pageId}
          pageTitle={pageTitle}
          pagePath={pagePath}
          initialShowInMenu={showInMenu}
          initialSeoTitle={seoTitle}
          initialSeoDescription={seoDescription}
          navPages={navState}
          theme={themeState}
          business={businessState}
          chromeFocus={chromeFocus}
          onMediaUploaded={handleMediaUploaded}
          onPageBasicsUpdated={handlePageBasicsUpdated}
          onThemeChange={setThemeState}
          onBusinessChange={setBusinessState}
        />
      </div>

      {conflict ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-4" role="alertdialog" aria-modal="true" aria-labelledby="save-conflict-title">
          <div className="w-full max-w-md rounded-card border border-border bg-surface p-5 shadow-card">
            <h2 id="save-conflict-title" className="text-h2">This page changed somewhere else</h2>
            <p className="mt-2 text-sm text-text-muted">
              Another tab or person saved this page after you opened it. Reload to get their latest version. Your
              unsaved changes on this screen will be lost.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConflict(false)}
                className="h-10 rounded-input border border-border px-4 text-sm font-semibold text-text hover:bg-surface-muted"
              >
                Keep looking
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="h-10 rounded-input bg-primary px-4 text-sm font-semibold text-on-primary"
              >
                Reload page
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {aiOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-4" role="dialog" aria-modal="true" aria-labelledby="generate-page-title">
          <div className="w-full max-w-lg rounded-card border border-border bg-surface p-5 shadow-card">
            <h2 id="generate-page-title" className="text-h2">Generate a page with AI</h2>
            <p className="mt-1 text-sm text-text-muted">
              Describe the page in your own words. AI adds a draft you can change. Nothing goes live until you publish.
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-input border border-border bg-surface-muted/60 px-3 py-2 text-xs">
              <span className="text-text-muted">
                Tuning:{" "}
                <strong className="font-semibold text-text">
                  {findArchetypeCatalogItem(tuningState.archetype)?.name ?? "Auto"}
                </strong>
                {" · "}
                <span className="tabular-nums">
                  {tuningState.temperatureMode === "custom"
                    ? `temp ${tuningState.temperature.toFixed(2)}`
                    : tuningState.preset}
                </span>
              </span>
              <button
                type="button"
                onClick={() => {
                  setAiOpen(false);
                  setTuneOpen(true);
                }}
                className="flex items-center gap-1 font-semibold text-primary hover:underline"
              >
                <SlidersHorizontal size={12} aria-hidden />
                Tune AI
              </button>
            </div>
            <textarea
              value={aiBrief}
              onChange={(event) => setAiBrief(event.target.value)}
              rows={4}
              autoFocus
              placeholder="For example: a page for a family plumbing business in Nairobi, with services, reviews and a contact form"
              className="mt-3 w-full rounded-input border border-border bg-surface p-3 text-sm text-text outline-none focus:border-primary"
            />
            {aiMessage ? <p className="mt-2 text-sm text-danger-text">{aiMessage}</p> : null}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAiOpen(false)}
                className="h-10 rounded-input border border-border px-4 text-sm font-semibold text-text hover:bg-surface-muted"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void generatePage()}
                disabled={aiBusy || aiBrief.trim().length === 0}
                className="h-10 rounded-input bg-primary px-4 text-sm font-semibold text-on-primary disabled:opacity-50"
              >
                {aiBusy ? "Writing…" : "Generate page"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {tuneOpen ? (
        <PromptTuningDialog
          projectId={projectId}
          savedTuning={tuningState}
          currentTheme={themeState}
          businessName={businessState.name}
          onClose={() => setTuneOpen(false)}
          onSaved={(next) => setTuningState(next)}
          onApplyArchetypeTheme={handleApplyArchetypeTheme}
          onInsertNodes={(nodes) => useEditorStore.getState().insertNodesAt(nodes)}
        />
      ) : null}
    </div>
  );
}

function saveStatus(state: string): string {
  switch (state) {
    case "saving":
      return "Saving…";
    case "unsaved":
      return "Unsaved changes…";
    case "error":
      return "Not saved. Try again.";
    case "offline":
      return "Offline. Changes stay here until you reconnect.";
    default:
      return "Saved as draft";
  }
}

function IconButton({
  label,
  onClick,
  disabled,
  active,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      aria-pressed={active}
      className={cn(
        "flex h-8 w-8 items-center justify-center rounded-input border border-border text-text hover:bg-surface-muted disabled:opacity-40",
        active && "border-primary bg-primary-soft",
      )}
    >
      {children}
    </button>
  );
}
