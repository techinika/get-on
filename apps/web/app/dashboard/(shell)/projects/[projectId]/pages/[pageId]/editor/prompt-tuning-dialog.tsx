"use client";

import * as React from "react";
import {
  Check,
  Copy,
  Layers,
  Play,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sparkles,
  Wand2,
  X,
} from "lucide-react";
import {
  DESIGN_OPTIONS,
  HERO_LAYOUTS,
  type ContentNode,
  type Theme,
} from "@get-on/blocks";
import { TEMPLATE_CATALOG } from "@get-on/templates/catalog";
import { cn } from "@/lib/utils";
import { DESIGN_SECTIONS } from "@/lib/ai/design-prefs";
import {
  COPY_LENGTH_IDS,
  DEFAULT_PROMPT_TUNING,
  FOOTER_STYLES,
  HEADER_STYLES,
  MODEL_PREFERENCE_IDS,
  PROMPT_PRESET_DEFINITIONS,
  REASONING_DEPTH_IDS,
  applyPresetToTuning,
  buildThemeFromArchetypeTuning,
  compileTuningInstructions,
  findArchetypeCatalogItem,
  type CopyLength,
  type DensityId,
  type FooterStyleId,
  type HeaderStyleId,
  type ModelPreference,
  type PromptTuningConfig,
  type ReasoningDepth,
  type RhythmId,
} from "@/lib/ai/prompt-tuning";
import {
  saveEditorPromptTuning,
  testEditorPromptTuning,
  type TestPromptTuningResult,
} from "./actions";

const PRESET_ORDER = ["balanced", "precise", "creative", "concise"] as const;

const MODEL_PREF_META: Record<
  ModelPreference,
  { label: string; hint: string }
> = {
  auto: { label: "Auto", hint: "Match task default" },
  fast: { label: "Fast", hint: "Lower cost & latency" },
  quality: { label: "Quality", hint: "Higher capacity model" },
};

const REASONING_LABELS: Record<ReasoningDepth, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
};

const COPY_LENGTH_LABELS: Record<CopyLength, string> = {
  concise: "Concise",
  balanced: "Balanced",
  detailed: "Detailed",
};

function configsEqual(a: PromptTuningConfig, b: PromptTuningConfig): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function summarizeBlockNode(node: ContentNode): {
  typeLabel: string;
  heading: string;
  body: string;
  itemCount: number;
} {
  const props = (node.props ?? {}) as Record<string, unknown>;
  const rawType =
    node.type === "smart" && typeof props.kind === "string"
      ? props.kind
      : node.type;
  const typeLabel = rawType.replace(/-/g, " ");
  const heading =
    typeof props.heading === "string" && props.heading.trim()
      ? props.heading.trim()
      : typeof props.title === "string" && props.title.trim()
        ? props.title.trim()
        : "(Untitled section)";
  const body =
    typeof props.text === "string" && props.text.trim()
      ? props.text.trim()
      : typeof props.subheading === "string" && props.subheading.trim()
        ? props.subheading.trim()
        : "";
  const itemCount = Array.isArray(props.items) ? props.items.length : 0;
  return { typeLabel, heading, body, itemCount };
}

export function PromptTuningDialog({
  projectId,
  savedTuning,
  currentTheme,
  businessName,
  onClose,
  onSaved,
  onApplyArchetypeTheme,
  onInsertNodes,
}: {
  projectId: string;
  savedTuning: PromptTuningConfig;
  currentTheme: Theme;
  businessName: string;
  onClose: () => void;
  onSaved: (next: PromptTuningConfig) => void;
  onApplyArchetypeTheme: (theme: Theme) => Promise<boolean>;
  onInsertNodes: (nodes: ContentNode[]) => void;
}) {
  const [draft, setDraft] = React.useState<PromptTuningConfig>(savedTuning);
  const [saving, setSaving] = React.useState(false);
  const [applyingTheme, setApplyingTheme] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const [testMode, setTestMode] = React.useState<"section" | "page" | "copy">(
    "section",
  );
  const [testBrief, setTestBrief] = React.useState("");
  const [testing, setTesting] = React.useState(false);
  const [testResult, setTestResult] = React.useState<TestPromptTuningResult | null>(
    null,
  );
  const [copiedText, setCopiedText] = React.useState(false);

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const isDirty = !configsEqual(draft, savedTuning);
  const selectedArchetype = findArchetypeCatalogItem(draft.archetype);
  const compiledDirectives = compileTuningInstructions(draft);
  const baseMaxTokens =
    testMode === "page" ? 3000 : testMode === "section" ? 2000 : 500;
  const scaledTokenBudget = Math.max(
    120,
    Math.round(baseMaxTokens * draft.maxOutputScale),
  );

  function updateDraft(patch: Partial<PromptTuningConfig>, markCustom = false) {
    setDraft((prev) => ({
      ...prev,
      ...patch,
      ...(markCustom ? { preset: "custom" } : {}),
    }));
    setFeedback(null);
  }

  function handleToggleInclude(section: string) {
    setDraft((prev) => {
      const exists = prev.includeSections.includes(section);
      const nextInclude = exists
        ? prev.includeSections.filter((s) => s !== section)
        : [...prev.includeSections, section].slice(0, 8);
      const nextExclude = prev.excludeSections.filter((s) => s !== section);
      return {
        ...prev,
        includeSections: nextInclude,
        excludeSections: nextExclude,
      };
    });
    setFeedback(null);
  }

  function handleToggleAvoid(section: string) {
    setDraft((prev) => {
      const exists = prev.excludeSections.includes(section);
      const nextExclude = exists
        ? prev.excludeSections.filter((s) => s !== section)
        : [...prev.excludeSections, section].slice(0, 8);
      const nextInclude = prev.includeSections.filter((s) => s !== section);
      return {
        ...prev,
        includeSections: nextInclude,
        excludeSections: nextExclude,
      };
    });
    setFeedback(null);
  }

  async function handleSave() {
    if (saving) return;
    setSaving(true);
    setFeedback(null);
    const res = await saveEditorPromptTuning({ projectId, tuning: draft });
    setSaving(false);
    if (!res.ok) {
      setFeedback({ ok: false, text: res.message });
      return;
    }
    setDraft(res.tuning);
    onSaved(res.tuning);
    setFeedback({
      ok: true,
      text: "Prompt tuning saved for this website.",
    });
  }

  async function handleApplyArchetypeLook() {
    if (applyingTheme) return;
    setApplyingTheme(true);
    setFeedback(null);
    const { theme: nextTheme } = buildThemeFromArchetypeTuning(
      draft,
      currentTheme,
    );
    const ok = await onApplyArchetypeTheme(nextTheme);
    setApplyingTheme(false);
    setFeedback(
      ok
        ? {
            ok: true,
            text: selectedArchetype
              ? `Applied ${selectedArchetype.name} palette, typography & layout to site.`
              : "Applied structural look settings to site.",
          }
        : { ok: false, text: "Could not apply site look. Try again." },
    );
  }

  async function handleRunTest() {
    const clean = testBrief.trim();
    if (testing || clean.length === 0) return;
    setTesting(true);
    setCopiedText(false);
    const res = await testEditorPromptTuning({
      projectId,
      mode: testMode,
      brief: clean,
      tuning: draft,
    });
    setTesting(false);
    setTestResult(res);
  }

  async function handleCopyTestText(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedText(true);
      setTimeout(() => setCopiedText(false), 2000);
    } catch {
      setCopiedText(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="prompt-tuning-title"
    >
      <div className="flex h-[min(92dvh,860px)] w-full max-w-6xl flex-col overflow-hidden rounded-card border border-border bg-surface shadow-card">
        {/* Studio Header */}
        <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-border px-5 py-3.5">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-input border border-border bg-surface-muted text-primary">
              <SlidersHorizontal size={16} strokeWidth={1.75} aria-hidden />
            </span>
            <div className="min-w-0">
              <h2
                id="prompt-tuning-title"
                className="truncate text-base font-semibold text-text"
              >
                AI prompt & archetype tuning
              </h2>
              <p className="truncate text-xs text-text-muted">
                Refine archetypes, generation temperature, token budget, and directives for {businessName}.
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {feedback ? (
              <span
                className={cn(
                  "text-xs font-medium",
                  feedback.ok ? "text-primary" : "text-danger-text",
                )}
                role="status"
              >
                {feedback.text}
              </span>
            ) : null}
            <button
              type="button"
              onClick={() => {
                setDraft(DEFAULT_PROMPT_TUNING);
                setFeedback(null);
              }}
              className="flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-input border border-border bg-surface px-3 text-xs font-semibold text-text hover:bg-surface-muted"
            >
              <RotateCcw size={13} aria-hidden />
              Reset
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving || !isDirty}
              className="flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-input bg-primary px-3.5 text-xs font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-50"
            >
              <Save size={13} aria-hidden />
              {saving ? "Saving…" : isDirty ? "Save tuning" : "Saved"}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close prompt tuning"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-input border border-border text-text-muted hover:bg-surface-muted hover:text-text"
            >
              <X size={16} aria-hidden />
            </button>
          </div>
        </div>

        {/* Studio Workspace */}
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          {/* Left Configuration Workbench */}
          <div className="min-h-0 overflow-y-auto divide-y divide-border">
            {/* Presets */}
            <section className="p-5">
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-text">
                    Generation preset
                  </h3>
                  <p className="text-xs text-text-muted">
                    Start from a tuning profile or adjust parameters below.
                  </p>
                </div>
                {draft.preset === "custom" ? (
                  <span className="text-xs font-medium text-text-muted">
                    Custom parameters
                  </span>
                ) : null}
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {PRESET_ORDER.map((presetId) => {
                  const def = PROMPT_PRESET_DEFINITIONS[presetId];
                  const active = draft.preset === presetId;
                  return (
                    <button
                      key={presetId}
                      type="button"
                      onClick={() => {
                        setDraft((prev) => applyPresetToTuning(prev, presetId));
                        setFeedback(null);
                      }}
                      className={cn(
                        "flex flex-col items-start rounded-input border p-2.5 text-left transition-colors",
                        active
                          ? "border-primary bg-primary-soft/25"
                          : "border-border bg-surface hover:bg-surface-muted",
                      )}
                    >
                      <span className="text-xs font-semibold text-text">
                        {def.label}
                      </span>
                      <span className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-text-muted">
                        {def.description}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Archetype Refinement */}
            <section className="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-text">
                    Archetype refinement
                  </h3>
                  <p className="text-xs text-text-muted">
                    Guide structural framing, section cadence, and visual character.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleApplyArchetypeLook()}
                  disabled={applyingTheme}
                  className="flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-input border border-border bg-surface px-3 text-xs font-semibold text-text hover:bg-surface-muted disabled:opacity-50"
                >
                  <Wand2 size={13} aria-hidden />
                  {applyingTheme ? "Applying…" : "Apply archetype look to site"}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => updateDraft({ archetype: "auto" })}
                  className={cn(
                    "flex flex-col justify-between rounded-input border p-2.5 text-left transition-colors",
                    draft.archetype === "auto"
                      ? "border-primary bg-primary-soft/25"
                      : "border-border bg-surface hover:bg-surface-muted",
                  )}
                >
                  <span className="text-xs font-semibold text-text">
                    Auto-match site
                  </span>
                  <span className="mt-1 text-[11px] text-text-muted">
                    Infer from business profile
                  </span>
                </button>

                {TEMPLATE_CATALOG.map((item) => {
                  const active = draft.archetype === item.slug;
                  return (
                    <button
                      key={item.slug}
                      type="button"
                      onClick={() => updateDraft({ archetype: item.slug })}
                      title={item.tagline}
                      className={cn(
                        "flex flex-col justify-between rounded-input border p-2.5 text-left transition-colors",
                        active
                          ? "border-primary bg-primary-soft/25"
                          : "border-border bg-surface hover:bg-surface-muted",
                      )}
                    >
                      <div className="flex w-full items-center justify-between gap-1.5">
                        <span className="truncate text-xs font-semibold text-text">
                          {item.name}
                        </span>
                        <span
                          className="flex shrink-0 items-center gap-0.5"
                          aria-hidden
                        >
                          {[
                            item.colors.background,
                            item.colors.primary,
                            item.colors.accent,
                          ].map((hex, i) => (
                            <span
                              key={i}
                              className="h-2.5 w-2.5 rounded-full border border-border/70"
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </span>
                      </div>
                      <span className="mt-1 truncate font-mono text-[10px] text-text-muted">
                        {item.slug}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Structural refinements */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <label className="space-y-1">
                  <span className="block text-xs font-medium text-text-muted">
                    Hero framing
                  </span>
                  <select
                    value={draft.heroLayout ?? ""}
                    onChange={(e) =>
                      updateDraft({ heroLayout: e.target.value || null })
                    }
                    className="h-9 w-full rounded-input border border-border bg-surface px-2.5 text-xs text-text outline-none focus:border-primary"
                  >
                    <option value="">Default / auto</option>
                    {HERO_LAYOUTS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="block text-xs font-medium text-text-muted">
                    Header bar
                  </span>
                  <select
                    value={draft.headerStyle ?? ""}
                    onChange={(e) =>
                      updateDraft({
                        headerStyle: (e.target.value || null) as HeaderStyleId | null,
                      })
                    }
                    className="h-9 w-full rounded-input border border-border bg-surface px-2.5 text-xs text-text outline-none focus:border-primary"
                  >
                    <option value="">Default / auto</option>
                    {HEADER_STYLES.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="block text-xs font-medium text-text-muted">
                    Footer style
                  </span>
                  <select
                    value={draft.footerStyle ?? ""}
                    onChange={(e) =>
                      updateDraft({
                        footerStyle: (e.target.value || null) as FooterStyleId | null,
                      })
                    }
                    className="h-9 w-full rounded-input border border-border bg-surface px-2.5 text-xs text-text outline-none focus:border-primary"
                  >
                    <option value="">Default / auto</option>
                    {FOOTER_STYLES.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="block text-xs font-medium text-text-muted">
                    Section rhythm
                  </span>
                  <select
                    value={draft.rhythm ?? ""}
                    onChange={(e) =>
                      updateDraft({
                        rhythm: (e.target.value || null) as RhythmId | null,
                      })
                    }
                    className="h-9 w-full rounded-input border border-border bg-surface px-2.5 text-xs text-text outline-none focus:border-primary"
                  >
                    <option value="">Default / auto</option>
                    {DESIGN_OPTIONS.rhythm.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="block text-xs font-medium text-text-muted">
                    Spacing density
                  </span>
                  <select
                    value={draft.density ?? ""}
                    onChange={(e) =>
                      updateDraft({
                        density: (e.target.value || null) as DensityId | null,
                      })
                    }
                    className="h-9 w-full rounded-input border border-border bg-surface px-2.5 text-xs text-text outline-none focus:border-primary"
                  >
                    <option value="">Default / auto</option>
                    {DESIGN_OPTIONS.density.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {/* Section Focus / Avoid */}
              <div className="space-y-2.5 pt-1">
                <div>
                  <span className="block text-xs font-medium text-text-muted">
                    Prioritize sections
                  </span>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {DESIGN_SECTIONS.map((sec) => {
                      const active = draft.includeSections.includes(sec);
                      return (
                        <button
                          key={`inc-${sec}`}
                          type="button"
                          onClick={() => handleToggleInclude(sec)}
                          aria-pressed={active}
                          className={cn(
                            "h-7 rounded-input border px-2.5 text-xs font-medium transition-colors",
                            active
                              ? "border-primary bg-primary text-on-primary"
                              : "border-border bg-surface text-text hover:bg-surface-muted",
                          )}
                        >
                          {sec}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-medium text-text-muted">
                    Avoid sections
                  </span>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {DESIGN_SECTIONS.map((sec) => {
                      const active = draft.excludeSections.includes(sec);
                      return (
                        <button
                          key={`exc-${sec}`}
                          type="button"
                          onClick={() => handleToggleAvoid(sec)}
                          aria-pressed={active}
                          className={cn(
                            "h-7 rounded-input border px-2.5 text-xs font-medium transition-colors",
                            active
                              ? "border-danger bg-danger-soft text-danger-text"
                              : "border-border bg-surface text-text-muted hover:bg-surface-muted hover:text-text",
                          )}
                        >
                          {sec}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <label className="block space-y-1">
                <span className="flex items-center justify-between text-xs font-medium text-text-muted">
                  <span>Archetype layout notes</span>
                  <span className="font-mono tabular-nums">
                    {draft.archetypeNotes.length}/300
                  </span>
                </span>
                <textarea
                  rows={2}
                  maxLength={300}
                  value={draft.archetypeNotes}
                  onChange={(e) =>
                    updateDraft({ archetypeNotes: e.target.value })
                  }
                  placeholder="e.g. Open with a single focused consultation CTA and emphasize local proof above pricing."
                  className="w-full rounded-input border border-border bg-surface px-3 py-2 text-xs text-text outline-none focus:border-primary"
                />
              </label>
            </section>

            {/* Model Parameters */}
            <section className="p-5 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-text">
                  Model generation parameters
                </h3>
                <p className="text-xs text-text-muted">
                  Fine-tune randomness, token allocation, reasoning depth, and verbosity.
                </p>
              </div>

              {/* Model tier */}
              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-text-muted">
                  Model selection tier
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {MODEL_PREFERENCE_IDS.map((pref) => {
                    const active = draft.modelPreference === pref;
                    const meta = MODEL_PREF_META[pref];
                    return (
                      <button
                        key={pref}
                        type="button"
                        onClick={() =>
                          updateDraft({ modelPreference: pref }, true)
                        }
                        aria-pressed={active}
                        className={cn(
                          "rounded-input border p-2 text-left transition-colors",
                          active
                            ? "border-primary bg-primary-soft/25"
                            : "border-border bg-surface hover:bg-surface-muted",
                        )}
                      >
                        <div className="text-xs font-semibold text-text">
                          {meta.label}
                        </div>
                        <div className="text-[11px] text-text-muted">
                          {meta.hint}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Temperature slider + mode */}
              <div className="space-y-2 rounded-input border border-border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-semibold text-text">
                      Temperature
                    </span>
                    <span className="ml-2 font-mono text-xs tabular-nums text-primary">
                      {draft.temperatureMode === "auto"
                        ? "Auto (task default)"
                        : draft.temperature.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 rounded-input border border-border p-0.5">
                    {(["auto", "custom"] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() =>
                          updateDraft({ temperatureMode: mode }, true)
                        }
                        className={cn(
                          "h-6 rounded px-2 text-[11px] font-semibold capitalize",
                          draft.temperatureMode === mode
                            ? "bg-surface-muted text-text"
                            : "text-text-muted hover:text-text",
                        )}
                      >
                        {mode === "auto" ? "Task auto" : "Custom"}
                      </button>
                    ))}
                  </div>
                </div>

                <input
                  type="range"
                  min={0}
                  max={1.2}
                  step={0.05}
                  disabled={draft.temperatureMode === "auto"}
                  value={draft.temperature}
                  onChange={(e) =>
                    updateDraft(
                      {
                        temperatureMode: "custom",
                        temperature: Number(e.target.value),
                      },
                      true,
                    )
                  }
                  aria-label="Temperature"
                  className="w-full accent-primary disabled:opacity-40"
                />
                <div className="flex justify-between text-[11px] tabular-nums text-text-muted">
                  <span>0.00 Deterministic</span>
                  <span>0.60 Balanced</span>
                  <span>1.20 Expressive</span>
                </div>
              </div>

              {/* Output token scale */}
              <div className="space-y-2 rounded-input border border-border p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-text">
                    Output length scale
                  </span>
                  <span className="font-mono text-xs tabular-nums text-primary">
                    {draft.maxOutputScale.toFixed(2)}× (max {scaledTokenBudget.toLocaleString()} tokens)
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={1.5}
                  step={0.05}
                  value={draft.maxOutputScale}
                  onChange={(e) =>
                    updateDraft(
                      { maxOutputScale: Number(e.target.value) },
                      true,
                    )
                  }
                  aria-label="Output length scale"
                  className="w-full accent-primary"
                />
                <div className="flex justify-between text-[11px] tabular-nums text-text-muted">
                  <span>0.50× Compact</span>
                  <span>1.00× Standard</span>
                  <span>1.50× Extended</span>
                </div>
              </div>

              {/* Reasoning depth & Copy length */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-text-muted">
                    Reasoning depth
                  </span>
                  <div className="grid grid-cols-3 gap-1 rounded-input border border-border p-0.5">
                    {REASONING_DEPTH_IDS.map((depth) => (
                      <button
                        key={depth}
                        type="button"
                        onClick={() =>
                          updateDraft({ reasoningDepth: depth }, true)
                        }
                        aria-pressed={draft.reasoningDepth === depth}
                        className={cn(
                          "h-8 rounded text-xs font-semibold",
                          draft.reasoningDepth === depth
                            ? "bg-surface-muted text-text"
                            : "text-text-muted hover:text-text",
                        )}
                      >
                        {REASONING_LABELS[depth]}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-text-muted">
                    Copy verbosity
                  </span>
                  <div className="grid grid-cols-3 gap-1 rounded-input border border-border p-0.5">
                    {COPY_LENGTH_IDS.map((len) => (
                      <button
                        key={len}
                        type="button"
                        onClick={() => updateDraft({ copyLength: len }, true)}
                        aria-pressed={draft.copyLength === len}
                        className={cn(
                          "h-8 rounded text-xs font-semibold",
                          draft.copyLength === len
                            ? "bg-surface-muted text-text"
                            : "text-text-muted hover:text-text",
                        )}
                      >
                        {COPY_LENGTH_LABELS[len]}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </section>

            {/* System directives & negative constraints */}
            <section className="p-5 space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-text">
                  Custom prompt directives
                </h3>
                <p className="text-xs text-text-muted">
                  Appended to every generation prompt for copy, sections, and pages.
                </p>
              </div>

              <label className="block space-y-1">
                <span className="flex items-center justify-between text-xs font-medium text-text-muted">
                  <span>System instructions</span>
                  <span className="font-mono tabular-nums">
                    {draft.systemInstructions.length}/800
                  </span>
                </span>
                <textarea
                  rows={3}
                  maxLength={800}
                  value={draft.systemInstructions}
                  onChange={(e) =>
                    updateDraft({ systemInstructions: e.target.value })
                  }
                  placeholder="e.g. Write in plain UK English, use active verbs, and address local homeowners directly."
                  className="w-full rounded-input border border-border bg-surface px-3 py-2 text-xs text-text outline-none focus:border-primary"
                />
              </label>

              <label className="block space-y-1">
                <span className="flex items-center justify-between text-xs font-medium text-text-muted">
                  <span>Negative constraints (avoid)</span>
                  <span className="font-mono tabular-nums">
                    {draft.negativeConstraints.length}/400
                  </span>
                </span>
                <textarea
                  rows={2}
                  maxLength={400}
                  value={draft.negativeConstraints}
                  onChange={(e) =>
                    updateDraft({ negativeConstraints: e.target.value })
                  }
                  placeholder="e.g. Exclamation marks, hype buzzwords like 'revolutionary', fabricated stats."
                  className="w-full rounded-input border border-border bg-surface px-3 py-2 text-xs text-text outline-none focus:border-primary"
                />
              </label>
            </section>
          </div>

          {/* Right Live Inspector & Sandbox */}
          <div className="flex min-h-0 flex-col border-t border-border bg-surface-muted/40 lg:border-l lg:border-t-0">
            <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-border">
              {/* Effective Parameter Table */}
              <div className="p-4">
                <h3 className="text-xs font-bold uppercase tracking-wide text-text-muted">
                  Effective generation profile
                </h3>
                <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                  <div>
                    <dt className="text-text-muted">Archetype</dt>
                    <dd className="font-semibold text-text">
                      {selectedArchetype ? `${selectedArchetype.name} (${selectedArchetype.slug})` : "Auto-match"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-text-muted">Model tier</dt>
                    <dd className="font-semibold text-text">
                      {MODEL_PREF_META[draft.modelPreference].label}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-text-muted">Temperature</dt>
                    <dd className="font-mono font-semibold tabular-nums text-text">
                      {draft.temperatureMode === "auto"
                        ? "Auto (task)"
                        : draft.temperature.toFixed(2)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-text-muted">Output scale</dt>
                    <dd className="font-mono font-semibold tabular-nums text-text">
                      {draft.maxOutputScale.toFixed(2)}× · {scaledTokenBudget.toLocaleString()} tok
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Compiled Prompt Directives */}
              <div className="p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-text-muted">
                    Compiled prompt addendum
                  </h3>
                  <span className="font-mono text-[11px] tabular-nums text-text-muted">
                    {compiledDirectives.length} chars
                  </span>
                </div>
                <pre className="mt-2 max-h-44 overflow-auto whitespace-pre-wrap rounded-input border border-border bg-surface p-2.5 font-mono text-[11px] leading-relaxed text-text">
                  {compiledDirectives ||
                    "Using platform baseline prompt rules with no overrides."}
                </pre>
              </div>

              {/* Sandbox Runner */}
              <div className="p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-text-muted">
                    <Sparkles size={13} className="text-primary" aria-hidden />
                    Test prompt sandbox
                  </h3>
                  <div className="flex items-center gap-1 rounded-input border border-border bg-surface p-0.5">
                    {(
                      [
                        { id: "section", label: "Section" },
                        { id: "page", label: "Page" },
                        { id: "copy", label: "Copy" },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setTestMode(m.id);
                          setTestResult(null);
                        }}
                        className={cn(
                          "h-6 rounded px-2 text-[11px] font-semibold",
                          testMode === m.id
                            ? "bg-surface-muted text-text"
                            : "text-text-muted hover:text-text",
                        )}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                <textarea
                  rows={3}
                  maxLength={4000}
                  value={testBrief}
                  onChange={(e) => setTestBrief(e.target.value)}
                  placeholder={
                    testMode === "section"
                      ? "e.g. A 3-card services overview highlighting maintenance plans and transparent pricing"
                      : testMode === "page"
                        ? "e.g. About page introducing our team, experience, and simple booking steps"
                        : "e.g. A short hero headline and subheading inviting visitors to book an intro call"
                  }
                  className="w-full rounded-input border border-border bg-surface px-3 py-2 text-xs text-text outline-none focus:border-primary"
                />

                <button
                  type="button"
                  onClick={() => void handleRunTest()}
                  disabled={testing || testBrief.trim().length === 0}
                  className="flex h-9 w-full items-center justify-center gap-1.5 rounded-input bg-primary text-xs font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-50"
                >
                  <Play size={13} aria-hidden />
                  {testing ? "Testing with current draft…" : "Run sandbox test"}
                </button>

                {testResult ? (
                  !testResult.ok ? (
                    <div className="rounded-input border border-danger bg-danger-soft p-3 text-xs text-danger-text">
                      {testResult.message}
                    </div>
                  ) : (
                    <div className="space-y-2.5 rounded-input border border-border bg-surface p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2 text-[11px] tabular-nums text-text-muted">
                        <span>
                          temp {testResult.effectiveParams.temperature.toFixed(2)} · max {testResult.effectiveParams.maxOutputTokens.toLocaleString()} tok
                        </span>
                        <span>{testResult.credits} credits</span>
                      </div>

                      {testResult.mode === "copy" ? (
                        <>
                          <p className="whitespace-pre-wrap text-xs leading-relaxed text-text">
                            {testResult.text}
                          </p>
                          <button
                            type="button"
                            onClick={() => void handleCopyTestText(testResult.text)}
                            className="flex h-8 w-full items-center justify-center gap-1.5 rounded-input border border-border text-xs font-semibold text-text hover:bg-surface-muted"
                          >
                            {copiedText ? <Check size={13} /> : <Copy size={13} />}
                            {copiedText ? "Copied" : "Copy generated text"}
                          </button>
                        </>
                      ) : (
                        <>
                          <div className="space-y-2">
                            {testResult.nodes.map((node, index) => {
                              const summary = summarizeBlockNode(node);
                              return (
                                <div
                                  key={`${node.id}-${index}`}
                                  className="rounded-input border border-border bg-surface-muted/50 p-2.5"
                                >
                                  <div className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wide text-text-muted">
                                    <span>{summary.typeLabel}</span>
                                    {summary.itemCount > 0 ? (
                                      <span className="tabular-nums">
                                        {summary.itemCount} items
                                      </span>
                                    ) : null}
                                  </div>
                                  <p className="mt-1 text-xs font-semibold text-text">
                                    {summary.heading}
                                  </p>
                                  {summary.body ? (
                                    <p className="mt-0.5 line-clamp-2 text-[11px] text-text-muted">
                                      {summary.body}
                                    </p>
                                  ) : null}
                                </div>
                              );
                            })}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              onInsertNodes(testResult.nodes);
                              onClose();
                            }}
                            className="flex h-8 w-full items-center justify-center gap-1.5 rounded-input bg-primary text-xs font-semibold text-on-primary hover:bg-primary-hover"
                          >
                            <Layers size={13} aria-hidden />
                            Insert onto page ({testResult.nodes.length}{" "}
                            {testResult.nodes.length === 1 ? "section" : "sections"})
                          </button>
                        </>
                      )}
                    </div>
                  )
                ) : null}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
