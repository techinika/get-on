import {
  DESIGN_OPTIONS,
  HERO_LAYOUTS,
  resolveThemeColors,
  type Theme,
} from "@get-on/blocks";
import type { ModelRequirement } from "@get-on/ai";
import { TEMPLATE_CATALOG, type TemplateCatalogItem } from "@get-on/templates/catalog";
import { z } from "zod";
import { DESIGN_SECTIONS, type DesignPrefs } from "./design-prefs";

export const PROMPT_PRESET_IDS = [
  "balanced",
  "precise",
  "creative",
  "concise",
  "custom",
] as const;
export type PromptPresetId = (typeof PROMPT_PRESET_IDS)[number];

export const MODEL_PREFERENCE_IDS = ["auto", "fast", "quality"] as const;
export type ModelPreference = (typeof MODEL_PREFERENCE_IDS)[number];

export const REASONING_DEPTH_IDS = ["low", "medium", "high"] as const;
export type ReasoningDepth = (typeof REASONING_DEPTH_IDS)[number];

export const COPY_LENGTH_IDS = ["concise", "balanced", "detailed"] as const;
export type CopyLength = (typeof COPY_LENGTH_IDS)[number];

export const HEADER_STYLES = [
  { id: "classic", label: "Classic" },
  { id: "centered", label: "Centered" },
  { id: "split", label: "Split bar" },
  { id: "minimal", label: "Minimal" },
  { id: "overlay", label: "Frosted overlay" },
] as const;
export type HeaderStyleId = (typeof HEADER_STYLES)[number]["id"];

export const FOOTER_STYLES = [
  { id: "columns", label: "Multi-column" },
  { id: "simple", label: "Simple strip" },
  { id: "centered", label: "Centered stack" },
  { id: "minimal", label: "Minimal line" },
] as const;
export type FooterStyleId = (typeof FOOTER_STYLES)[number]["id"];

export type RhythmId = "even" | "alternate" | "tinted" | "bold";
export type DensityId = "compact" | "comfortable" | "airy";

export type PromptPresetDefinition = {
  id: Exclude<PromptPresetId, "custom">;
  label: string;
  description: string;
  modelPreference: ModelPreference;
  temperatureMode: "auto" | "custom";
  temperature: number;
  maxOutputScale: number;
  reasoningDepth: ReasoningDepth;
  copyLength: CopyLength;
};

export const PROMPT_PRESET_DEFINITIONS: Record<
  Exclude<PromptPresetId, "custom">,
  PromptPresetDefinition
> = {
  balanced: {
    id: "balanced",
    label: "Balanced",
    description: "Reliable structure with natural website copy.",
    modelPreference: "auto",
    temperatureMode: "auto",
    temperature: 0.6,
    maxOutputScale: 1.0,
    reasoningDepth: "medium",
    copyLength: "balanced",
  },
  precise: {
    id: "precise",
    label: "Precise",
    description: "Strict factual adherence and consistent layout predictability.",
    modelPreference: "quality",
    temperatureMode: "custom",
    temperature: 0.25,
    maxOutputScale: 0.9,
    reasoningDepth: "high",
    copyLength: "concise",
  },
  creative: {
    id: "creative",
    label: "Creative",
    description: "Expressive headlines, richer variation, and fuller section depth.",
    modelPreference: "quality",
    temperatureMode: "custom",
    temperature: 0.9,
    maxOutputScale: 1.25,
    reasoningDepth: "high",
    copyLength: "detailed",
  },
  concise: {
    id: "concise",
    label: "Concise",
    description: "Fast, punchy sections tuned for scannable landing pages.",
    modelPreference: "fast",
    temperatureMode: "custom",
    temperature: 0.4,
    maxOutputScale: 0.75,
    reasoningDepth: "low",
    copyLength: "concise",
  },
};

export type ArchetypeVisualSpec = {
  slug: string;
  hero: string;
  header: HeaderStyleId;
  footer: FooterStyleId;
  headingFont: string;
  bodyFont: string;
  corners: "sharp" | "soft" | "round";
  density: DensityId;
  buttonShape: "square" | "soft" | "round" | "pill";
  rhythm: RhythmId;
  colorMode: "light" | "dark";
};

export const ARCHETYPE_VISUAL_SPECS: Record<string, ArchetypeVisualSpec> = {
  starter: {
    slug: "starter",
    hero: "offset-frame",
    header: "classic",
    footer: "columns",
    headingFont: "Bricolage Grotesque",
    bodyFont: "Figtree",
    corners: "soft",
    density: "comfortable",
    buttonShape: "soft",
    rhythm: "even",
    colorMode: "light",
  },
  "software-company": {
    slug: "software-company",
    hero: "product-shot",
    header: "split",
    footer: "columns",
    headingFont: "Space Grotesk",
    bodyFont: "Inter",
    corners: "soft",
    density: "compact",
    buttonShape: "round",
    rhythm: "bold",
    colorMode: "dark",
  },
  "law-firm": {
    slug: "law-firm",
    hero: "statement",
    header: "centered",
    footer: "columns",
    headingFont: "Libre Caslon Text",
    bodyFont: "Source Sans 3",
    corners: "sharp",
    density: "airy",
    buttonShape: "square",
    rhythm: "tinted",
    colorMode: "light",
  },
  restaurant: {
    slug: "restaurant",
    hero: "fullbleed",
    header: "overlay",
    footer: "centered",
    headingFont: "DM Serif Display",
    bodyFont: "Nunito Sans",
    corners: "round",
    density: "comfortable",
    buttonShape: "pill",
    rhythm: "alternate",
    colorMode: "dark",
  },
  "developer-portfolio": {
    slug: "developer-portfolio",
    hero: "minimal",
    header: "minimal",
    footer: "minimal",
    headingFont: "Anton",
    bodyFont: "IBM Plex Mono",
    corners: "sharp",
    density: "airy",
    buttonShape: "square",
    rhythm: "bold",
    colorMode: "light",
  },
  "salon-beauty": {
    slug: "salon-beauty",
    hero: "arch",
    header: "centered",
    footer: "centered",
    headingFont: "Fraunces",
    bodyFont: "Manrope",
    corners: "round",
    density: "airy",
    buttonShape: "pill",
    rhythm: "alternate",
    colorMode: "light",
  },
  "boutique-shop": {
    slug: "boutique-shop",
    hero: "card-over-image",
    header: "split",
    footer: "columns",
    headingFont: "Bodoni Moda",
    bodyFont: "Montserrat",
    corners: "soft",
    density: "comfortable",
    buttonShape: "soft",
    rhythm: "tinted",
    colorMode: "light",
  },
  "home-services": {
    slug: "home-services",
    hero: "split",
    header: "classic",
    footer: "columns",
    headingFont: "Poppins",
    bodyFont: "Nunito",
    corners: "round",
    density: "comfortable",
    buttonShape: "round",
    rhythm: "even",
    colorMode: "light",
  },
  "community-church": {
    slug: "community-church",
    hero: "centered",
    header: "classic",
    footer: "simple",
    headingFont: "Baloo 2",
    bodyFont: "Quicksand",
    corners: "round",
    density: "airy",
    buttonShape: "pill",
    rhythm: "alternate",
    colorMode: "light",
  },
  "creative-studio": {
    slug: "creative-studio",
    hero: "editorial",
    header: "minimal",
    footer: "minimal",
    headingFont: "Cormorant Garamond",
    bodyFont: "Inter",
    corners: "sharp",
    density: "airy",
    buttonShape: "square",
    rhythm: "even",
    colorMode: "light",
  },
};

export type PromptTuningConfig = {
  preset: PromptPresetId;
  archetype: string;
  heroLayout: string | null;
  headerStyle: HeaderStyleId | null;
  footerStyle: FooterStyleId | null;
  rhythm: RhythmId | null;
  density: DensityId | null;
  includeSections: string[];
  excludeSections: string[];
  archetypeNotes: string;
  modelPreference: ModelPreference;
  temperatureMode: "auto" | "custom";
  temperature: number;
  maxOutputScale: number;
  reasoningDepth: ReasoningDepth;
  copyLength: CopyLength;
  systemInstructions: string;
  negativeConstraints: string;
};

export const DEFAULT_PROMPT_TUNING: PromptTuningConfig = {
  preset: "balanced",
  archetype: "auto",
  heroLayout: null,
  headerStyle: null,
  footerStyle: null,
  rhythm: null,
  density: null,
  includeSections: [],
  excludeSections: [],
  archetypeNotes: "",
  modelPreference: "auto",
  temperatureMode: "auto",
  temperature: 0.6,
  maxOutputScale: 1.0,
  reasoningDepth: "medium",
  copyLength: "balanced",
  systemInstructions: "",
  negativeConstraints: "",
};

const VALID_ARCHETYPES = new Set<string>(["auto", ...TEMPLATE_CATALOG.map((item) => item.slug)]);
const VALID_HERO_IDS = new Set<string>(HERO_LAYOUTS.map((item) => item.id));
const VALID_HEADER_IDS = new Set<string>(HEADER_STYLES.map((item) => item.id));
const VALID_FOOTER_IDS = new Set<string>(FOOTER_STYLES.map((item) => item.id));
const VALID_RHYTHM_IDS = new Set<string>(DESIGN_OPTIONS.rhythm.map((item) => item.id));
const VALID_DENSITY_IDS = new Set<string>(DESIGN_OPTIONS.density.map((item) => item.id));
const VALID_SECTION_IDS = new Set<string>(DESIGN_SECTIONS);

export const promptTuningSchema = z.object({
  preset: z.enum(PROMPT_PRESET_IDS).optional(),
  archetype: z.string().optional(),
  heroLayout: z.string().nullable().optional(),
  headerStyle: z.string().nullable().optional(),
  footerStyle: z.string().nullable().optional(),
  rhythm: z.string().nullable().optional(),
  density: z.string().nullable().optional(),
  includeSections: z.array(z.string()).optional(),
  excludeSections: z.array(z.string()).optional(),
  archetypeNotes: z.string().optional(),
  modelPreference: z.enum(MODEL_PREFERENCE_IDS).optional(),
  temperatureMode: z.enum(["auto", "custom"]).optional(),
  temperature: z.number().optional(),
  maxOutputScale: z.number().optional(),
  reasoningDepth: z.enum(REASONING_DEPTH_IDS).optional(),
  copyLength: z.enum(COPY_LENGTH_IDS).optional(),
  systemInstructions: z.string().optional(),
  negativeConstraints: z.string().optional(),
});

function clampFloat(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  const clamped = Math.min(max, Math.max(min, num));
  return Math.round(clamped * 100) / 100;
}

function cleanText(value: unknown, maxLen: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, maxLen);
}

function cleanSectionList(value: unknown, limit = 8): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const matched = DESIGN_SECTIONS.find((s) => s.toLowerCase() === item.trim().toLowerCase());
    if (!matched || out.includes(matched)) continue;
    out.push(matched);
    if (out.length >= limit) break;
  }
  return out;
}

function pickOne<T extends string>(value: unknown, allowed: Set<string>): T | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return allowed.has(trimmed) ? (trimmed as T) : null;
}

export function parsePromptTuning(
  raw: unknown,
  fallback?: {
    designPrefs?: DesignPrefs | null;
    templateSlug?: string | null;
  },
): PromptTuningConfig {
  const obj =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const hasExplicitData = Object.keys(obj).length > 0;

  const fallbackArchetype =
    fallback?.templateSlug && VALID_ARCHETYPES.has(fallback.templateSlug)
      ? fallback.templateSlug
      : DEFAULT_PROMPT_TUNING.archetype;

  const archetype =
    typeof obj.archetype === "string" && VALID_ARCHETYPES.has(obj.archetype.trim())
      ? obj.archetype.trim()
      : fallbackArchetype;

  const design = fallback?.designPrefs;

  const preset =
    typeof obj.preset === "string" && (PROMPT_PRESET_IDS as readonly string[]).includes(obj.preset)
      ? (obj.preset as PromptPresetId)
      : DEFAULT_PROMPT_TUNING.preset;

  const modelPreference =
    typeof obj.modelPreference === "string" &&
    (MODEL_PREFERENCE_IDS as readonly string[]).includes(obj.modelPreference)
      ? (obj.modelPreference as ModelPreference)
      : DEFAULT_PROMPT_TUNING.modelPreference;

  const temperatureMode =
    obj.temperatureMode === "custom" ? "custom" : "auto";

  const reasoningDepth =
    typeof obj.reasoningDepth === "string" &&
    (REASONING_DEPTH_IDS as readonly string[]).includes(obj.reasoningDepth)
      ? (obj.reasoningDepth as ReasoningDepth)
      : DEFAULT_PROMPT_TUNING.reasoningDepth;

  const copyLength =
    typeof obj.copyLength === "string" &&
    (COPY_LENGTH_IDS as readonly string[]).includes(obj.copyLength)
      ? (obj.copyLength as CopyLength)
      : DEFAULT_PROMPT_TUNING.copyLength;

  const includeSections =
    Array.isArray(obj.includeSections)
      ? cleanSectionList(obj.includeSections)
      : !hasExplicitData && design?.include?.length
        ? cleanSectionList(design.include)
        : [];

  const includeSet = new Set(includeSections);
  const excludeSections = (
    Array.isArray(obj.excludeSections)
      ? cleanSectionList(obj.excludeSections)
      : !hasExplicitData && design?.exclude?.length
        ? cleanSectionList(design.exclude)
        : []
  ).filter((s) => !includeSet.has(s) && VALID_SECTION_IDS.has(s));

  return {
    preset,
    archetype,
    heroLayout:
      "heroLayout" in obj
        ? pickOne(obj.heroLayout, VALID_HERO_IDS)
        : !hasExplicitData && design?.hero && VALID_HERO_IDS.has(design.hero)
          ? design.hero
          : null,
    headerStyle: pickOne<HeaderStyleId>(obj.headerStyle, VALID_HEADER_IDS),
    footerStyle: pickOne<FooterStyleId>(obj.footerStyle, VALID_FOOTER_IDS),
    rhythm: pickOne<RhythmId>(obj.rhythm, VALID_RHYTHM_IDS),
    density:
      "density" in obj
        ? pickOne<DensityId>(obj.density, VALID_DENSITY_IDS)
        : !hasExplicitData && design?.density && VALID_DENSITY_IDS.has(design.density)
          ? design.density
          : null,
    includeSections,
    excludeSections,
    archetypeNotes: cleanText(obj.archetypeNotes, 300),
    modelPreference,
    temperatureMode,
    temperature: clampFloat(obj.temperature, 0, 1.2, DEFAULT_PROMPT_TUNING.temperature),
    maxOutputScale: clampFloat(obj.maxOutputScale, 0.5, 1.5, DEFAULT_PROMPT_TUNING.maxOutputScale),
    reasoningDepth,
    copyLength,
    systemInstructions: cleanText(obj.systemInstructions, 800),
    negativeConstraints: cleanText(obj.negativeConstraints, 400),
  };
}

export function mergePromptTuning(
  base: PromptTuningConfig,
  override: Partial<PromptTuningConfig> | null | undefined,
  fallback?: {
    designPrefs?: DesignPrefs | null;
    templateSlug?: string | null;
  },
): PromptTuningConfig {
  if (!override || typeof override !== "object") {
    return parsePromptTuning(base, fallback);
  }
  const definedEntries = Object.entries(override).filter(
    ([, value]) => value !== undefined,
  );
  return parsePromptTuning(
    {
      ...base,
      ...Object.fromEntries(definedEntries),
    },
    fallback,
  );
}

export function applyPresetToTuning(
  current: PromptTuningConfig,
  presetId: Exclude<PromptPresetId, "custom">,
): PromptTuningConfig {
  const def = PROMPT_PRESET_DEFINITIONS[presetId];
  return {
    ...current,
    preset: def.id,
    modelPreference: def.modelPreference,
    temperatureMode: def.temperatureMode,
    temperature: def.temperature,
    maxOutputScale: def.maxOutputScale,
    reasoningDepth: def.reasoningDepth,
    copyLength: def.copyLength,
  };
}

export function extractRawPromptTuning(
  brandVoice: Record<string, unknown> | null | undefined,
): { cleanBrandVoice: Record<string, unknown>; rawTuning: unknown } {
  if (!brandVoice || typeof brandVoice !== "object") {
    return { cleanBrandVoice: {}, rawTuning: null };
  }
  const { promptTuning, ...rest } = brandVoice;
  return {
    cleanBrandVoice: rest,
    rawTuning: promptTuning ?? null,
  };
}

const STRUCTURED_STRICT_TASKS = new Set([
  "design.interpret",
  "design.options",
  "design.restyle",
]);

export function resolveGenerationParams(
  tuning: PromptTuningConfig,
  task: {
    taskId: string;
    temperature?: number;
    maxOutputTokens: number;
    expectedOutputTokens: number;
    requirement: ModelRequirement;
  },
): {
  temperature: number;
  maxOutputTokens: number;
  expectedOutputTokens: number;
  requirement: ModelRequirement;
  structuredClampApplied: boolean;
} {
  const baseTemp = typeof task.temperature === "number" ? task.temperature : 0.6;
  const rawTemp = tuning.temperatureMode === "custom" ? tuning.temperature : baseTemp;
  const isStrict = STRUCTURED_STRICT_TASKS.has(task.taskId);
  const clampedTemp = isStrict ? Math.min(rawTemp, 0.55) : Math.min(1.2, Math.max(0, rawTemp));
  const structuredClampApplied = isStrict && tuning.temperatureMode === "custom" && tuning.temperature > 0.55;

  const scale = clampFloat(tuning.maxOutputScale, 0.5, 1.5, 1.0);
  const maxOutputTokens = Math.max(120, Math.round(task.maxOutputTokens * scale));
  const expectedOutputTokens = Math.max(60, Math.round(task.expectedOutputTokens * scale));

  const requirement: ModelRequirement = { ...task.requirement };
  if (tuning.modelPreference === "fast") {
    requirement.preferCheap = true;
    requirement.preferQuality = false;
  } else if (tuning.modelPreference === "quality") {
    requirement.preferCheap = false;
    requirement.preferQuality = true;
  }

  return {
    temperature: Math.round(clampedTemp * 100) / 100,
    maxOutputTokens,
    expectedOutputTokens,
    requirement,
    structuredClampApplied,
  };
}

export function findArchetypeCatalogItem(slug: string): TemplateCatalogItem | null {
  if (!slug || slug === "auto") return null;
  return TEMPLATE_CATALOG.find((item) => item.slug === slug) ?? null;
}

export function compileTuningInstructions(tuning: PromptTuningConfig): string {
  const lines: string[] = [];
  const archetypeItem = findArchetypeCatalogItem(tuning.archetype);

  if (archetypeItem) {
    lines.push(
      `Site archetype: "${archetypeItem.name}" (${archetypeItem.slug}) — ${archetypeItem.tagline}`,
    );
  }

  const layoutParts: string[] = [];
  if (tuning.heroLayout) layoutParts.push(`hero layout "${tuning.heroLayout}"`);
  if (tuning.headerStyle) layoutParts.push(`header "${tuning.headerStyle}"`);
  if (tuning.footerStyle) layoutParts.push(`footer "${tuning.footerStyle}"`);
  if (tuning.rhythm) layoutParts.push(`section rhythm "${tuning.rhythm}"`);
  if (tuning.density) layoutParts.push(`spacing density "${tuning.density}"`);
  if (layoutParts.length > 0) {
    lines.push(`Structural targets: ${layoutParts.join(", ")}.`);
  }

  if (tuning.includeSections.length > 0) {
    lines.push(`Prioritize including these sections when relevant: ${tuning.includeSections.join(", ")}.`);
  }
  if (tuning.excludeSections.length > 0) {
    lines.push(`Avoid creating these sections: ${tuning.excludeSections.join(", ")}.`);
  }
  if (tuning.archetypeNotes) {
    lines.push(`Archetype framing notes: ${tuning.archetypeNotes}`);
  }

  if (tuning.reasoningDepth === "high") {
    lines.push("Plan structure carefully before writing so every section connects coherently to the visitor journey.");
  } else if (tuning.reasoningDepth === "low") {
    lines.push("Keep section hierarchy straightforward and direct.");
  }

  if (tuning.copyLength === "concise") {
    lines.push("Keep copy extra crisp, short sentences, minimal filler.");
  } else if (tuning.copyLength === "detailed") {
    lines.push("Provide richer, informative descriptions and supporting context within allowed lengths.");
  }

  if (tuning.systemInstructions) {
    lines.push(`Custom prompt instructions: ${tuning.systemInstructions}`);
  }
  if (tuning.negativeConstraints) {
    lines.push(`Never include or use: ${tuning.negativeConstraints}`);
  }

  if (lines.length === 0) return "";
  return `Prompt tuning configuration:\n${lines.join("\n")}`;
}

export function buildThemeFromArchetypeTuning(
  tuning: PromptTuningConfig,
  currentTheme: Theme,
): { theme: Theme; templateSlug: string | null } {
  const catalogItem = findArchetypeCatalogItem(tuning.archetype);
  const archetypeSpec =
    catalogItem && ARCHETYPE_VISUAL_SPECS[catalogItem.slug]
      ? ARCHETYPE_VISUAL_SPECS[catalogItem.slug]
      : null;

  const baseColors = resolveThemeColors(currentTheme);
  const nextColors = catalogItem
    ? {
        primary: catalogItem.colors.primary,
        accent: catalogItem.colors.accent,
        background: catalogItem.colors.background,
        text: catalogItem.colors.text,
        soft: catalogItem.colors.soft,
      }
    : {
        primary: baseColors.primary,
        accent: baseColors.accent,
        background: baseColors.background,
        text: baseColors.text,
        soft: baseColors.soft,
      };

  const nextTheme: Theme = {
    ...currentTheme,
    version: 2,
    presetId: catalogItem?.slug ?? currentTheme.presetId ?? null,
    colorMode: archetypeSpec?.colorMode ?? currentTheme.colorMode ?? "light",
    colors: nextColors,
    fonts: {
      heading: archetypeSpec
        ? { id: archetypeSpec.headingFont, weight: 700 }
        : (currentTheme.fonts?.heading ?? { id: "Bricolage Grotesque", weight: 700 }),
      body: archetypeSpec
        ? { id: archetypeSpec.bodyFont, weight: 400 }
        : (currentTheme.fonts?.body ?? { id: "Figtree", weight: 400 }),
      scale: currentTheme.fonts?.scale ?? "comfortable",
    },
    corners: archetypeSpec?.corners ?? currentTheme.corners ?? "soft",
    density: tuning.density ?? archetypeSpec?.density ?? currentTheme.density ?? "comfortable",
    header: {
      ...currentTheme.header,
      ...(tuning.headerStyle
        ? { style: tuning.headerStyle }
        : archetypeSpec
          ? { style: archetypeSpec.header }
          : {}),
    },
    ...(tuning.footerStyle || archetypeSpec
      ? {
          footer: {
            ...currentTheme.footer,
            style: tuning.footerStyle ?? archetypeSpec?.footer ?? currentTheme.footer?.style ?? "columns",
          },
        }
      : {}),
    design: {
      ...currentTheme.design,
      rhythm: tuning.rhythm ?? archetypeSpec?.rhythm ?? currentTheme.design?.rhythm ?? "even",
      buttonShape:
        archetypeSpec?.buttonShape ??
        currentTheme.design?.buttonShape ??
        currentTheme.buttons?.shape ??
        "soft",
    },
    buttons: {
      ...currentTheme.buttons,
      shape:
        archetypeSpec?.buttonShape ??
        currentTheme.buttons?.shape ??
        currentTheme.design?.buttonShape ??
        "soft",
    },
  };

  return {
    theme: nextTheme,
    templateSlug: catalogItem?.slug ?? null,
  };
}

export function mergeDesignPrefsWithTuning(
  existing: DesignPrefs,
  tuning: PromptTuningConfig,
): DesignPrefs {
  return {
    ...existing,
    hero: tuning.heroLayout ?? null,
    density: tuning.density ?? null,
    include: tuning.includeSections,
    exclude: tuning.excludeSections,
  };
}
