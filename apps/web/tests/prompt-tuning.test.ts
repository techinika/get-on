import { describe, expect, it } from "vitest";
import { composePrompt, modelFor, type AiModel } from "@get-on/ai";
import { EMPTY_DESIGN_PREFS } from "@/lib/ai/design-prefs";
import {
  DEFAULT_PROMPT_TUNING,
  applyPresetToTuning,
  buildThemeFromArchetypeTuning,
  compileTuningInstructions,
  extractRawPromptTuning,
  mergePromptTuning,
  parsePromptTuning,
  resolveGenerationParams,
} from "@/lib/ai/prompt-tuning";
import { STRUCTURED_TASKS, TEXT_TASKS } from "@/lib/ai/tasks";

describe("AI prompt tuning config and helpers", () => {
  it("normalizes values, clamps numeric ranges, and deduplicates mutually exclusive sections", () => {
    const parsed = parsePromptTuning({
      preset: "custom",
      archetype: "software-company",
      heroLayout: "product-shot",
      headerStyle: "split",
      footerStyle: "columns",
      rhythm: "bold",
      density: "compact",
      includeSections: ["Pricing", "FAQ", "pricing", "UnknownSection"],
      excludeSections: ["Pricing", "Gallery", "Team"],
      archetypeNotes: "  Keep CTAs clear\u0007 and focused. ",
      modelPreference: "quality",
      temperatureMode: "custom",
      temperature: 2.5,
      maxOutputScale: 0.1,
      reasoningDepth: "high",
      copyLength: "concise",
      systemInstructions: " Write in British English. ",
      negativeConstraints: " No hype claims. ",
    });

    expect(parsed.archetype).toBe("software-company");
    expect(parsed.heroLayout).toBe("product-shot");
    expect(parsed.headerStyle).toBe("split");
    expect(parsed.footerStyle).toBe("columns");
    expect(parsed.rhythm).toBe("bold");
    expect(parsed.density).toBe("compact");
    expect(parsed.includeSections).toEqual(["Pricing", "FAQ"]);
    expect(parsed.excludeSections).toEqual(["Gallery", "Team"]);
    expect(parsed.archetypeNotes).toBe("Keep CTAs clear and focused.");
    expect(parsed.temperature).toBe(1.2);
    expect(parsed.maxOutputScale).toBe(0.5);
    expect(parsed.systemInstructions).toBe("Write in British English.");
    expect(parsed.negativeConstraints).toBe("No hype claims.");
  });

  it("falls back to designPrefs and templateSlug when uninitialized, but respects explicit auto override", () => {
    const seeded = parsePromptTuning(null, {
      templateSlug: "law-firm",
      designPrefs: {
        ...EMPTY_DESIGN_PREFS,
        hero: "statement",
        density: "airy",
        include: ["Team", "FAQ"],
        exclude: ["Pricing"],
      },
    });
    expect(seeded.archetype).toBe("law-firm");
    expect(seeded.heroLayout).toBe("statement");
    expect(seeded.density).toBe("airy");
    expect(seeded.includeSections).toEqual(["Team", "FAQ"]);
    expect(seeded.excludeSections).toEqual(["Pricing"]);

    const explicitAuto = parsePromptTuning(
      { archetype: "auto", heroLayout: null },
      { templateSlug: "law-firm", designPrefs: { ...EMPTY_DESIGN_PREFS, hero: "statement" } },
    );
    expect(explicitAuto.archetype).toBe("auto");
    expect(explicitAuto.heroLayout).toBeNull();
  });

  it("applies presets without clearing archetype or custom instructions", () => {
    const start = parsePromptTuning({
      archetype: "restaurant",
      systemInstructions: "Highlight seasonal local ingredients.",
    });
    const creative = applyPresetToTuning(start, "creative");
    expect(creative.preset).toBe("creative");
    expect(creative.archetype).toBe("restaurant");
    expect(creative.systemInstructions).toBe("Highlight seasonal local ingredients.");
    expect(creative.temperatureMode).toBe("custom");
    expect(creative.temperature).toBe(0.9);
    expect(creative.maxOutputScale).toBe(1.25);
    expect(creative.modelPreference).toBe("quality");
  });

  it("resolves generation params and clamps structured interpretation temperature safely", () => {
    const customCreative = parsePromptTuning({
      temperatureMode: "custom",
      temperature: 1.1,
      maxOutputScale: 1.4,
      modelPreference: "quality",
    });

    const pageTask = STRUCTURED_TASKS["page.generate"]!;
    const pageParams = resolveGenerationParams(customCreative, pageTask);
    expect(pageParams.temperature).toBe(1.1);
    expect(pageParams.maxOutputTokens).toBe(Math.round(pageTask.maxOutputTokens * 1.4));
    expect(pageParams.requirement.preferQuality).toBe(true);
    expect(pageParams.requirement.preferCheap).toBe(false);
    expect(pageParams.structuredClampApplied).toBe(false);

    const interpretTask = STRUCTURED_TASKS["design.interpret"]!;
    const interpretParams = resolveGenerationParams(customCreative, interpretTask);
    expect(interpretParams.temperature).toBe(0.55);
    expect(interpretParams.structuredClampApplied).toBe(true);

    const defaultAuto = resolveGenerationParams(DEFAULT_PROMPT_TUNING, TEXT_TASKS["text.improve"]!);
    expect(defaultAuto.temperature).toBe(TEXT_TASKS["text.improve"]!.temperature);
  });

  it("strips promptTuning from brandVoice JSON and compiles clear prompt directives", () => {
    const tuning = parsePromptTuning({
      archetype: "creative-studio",
      heroLayout: "editorial",
      headerStyle: "minimal",
      includeSections: ["Gallery", "Testimonials"],
      excludeSections: ["Pricing"],
      copyLength: "concise",
      reasoningDepth: "high",
      systemInstructions: "Use short editorial sentences.",
      negativeConstraints: "Superlatives or emoji",
    });
    const rawVoice = {
      tones: ["Editorial"],
      audience: "Architectural clients",
      promptTuning: tuning,
    };

    const { cleanBrandVoice, rawTuning } = extractRawPromptTuning(rawVoice);
    expect(cleanBrandVoice).toEqual({
      tones: ["Editorial"],
      audience: "Architectural clients",
    });
    expect(rawTuning).toEqual(tuning);

    const addendum = compileTuningInstructions(tuning);
    expect(addendum).toContain('Site archetype: "Frame" (creative-studio)');
    expect(addendum).toContain('hero layout "editorial"');
    expect(addendum).toContain('header "minimal"');
    expect(addendum).toContain("Prioritize including these sections when relevant: Gallery, Testimonials.");
    expect(addendum).toContain("Avoid creating these sections: Pricing.");
    expect(addendum).toContain("Use short editorial sentences.");
    expect(addendum).toContain("Never include or use: Superlatives or emoji");

    const prompt = composePrompt({
      taskId: "section.generate",
      taskRules: `Base rules.\n\n${addendum}`,
      taskVersion: "section.generate@1",
      brandVoice: cleanBrandVoice,
      userInput: "Make an intro section",
    });
    expect(prompt.messages[0]?.content).not.toContain("promptTuning");
    expect(prompt.messages[0]?.content).toContain("Custom prompt instructions: Use short editorial sentences.");
  });

  it("selects quality vs fast models cleanly via modelFor", () => {
    const models: AiModel[] = [
      {
        id: "writer-fast",
        provider: "workers-ai",
        modelId: "@cf/meta/llama-3.2-3b-instruct",
        purposes: ["writer", "brief"],
        neuronsPerMInput: 250,
        neuronsPerMOutput: 750,
        neuronsPerImage: null,
        contextTokens: 32000,
        maxOutputTokens: 4096,
        supportsJson: true,
        supportsVision: false,
        enabled: true,
        fallbackId: null,
        notes: null,
        verifiedAt: null,
      },
      {
        id: "writer-quality",
        provider: "workers-ai",
        modelId: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
        purposes: ["writer", "brief"],
        neuronsPerMInput: 1000,
        neuronsPerMOutput: 2500,
        neuronsPerImage: null,
        contextTokens: 128000,
        maxOutputTokens: 8192,
        supportsJson: true,
        supportsVision: false,
        enabled: true,
        fallbackId: "writer-fast",
        notes: null,
        verifiedAt: null,
      },
    ];

    expect(modelFor(models, "writer", { needsJson: true, preferQuality: true })?.id).toBe(
      "writer-quality",
    );
    expect(modelFor(models, "writer", { needsJson: true, preferCheap: true })?.id).toBe(
      "writer-fast",
    );
  });

  it("builds a complete theme patch when applying an archetype and structural refinements", () => {
    const tuning = parsePromptTuning({
      archetype: "software-company",
      headerStyle: "overlay",
      footerStyle: "minimal",
      rhythm: "alternate",
      density: "airy",
    });

    const { theme, templateSlug } = buildThemeFromArchetypeTuning(tuning, {});
    expect(templateSlug).toBe("software-company");
    expect(theme.presetId).toBe("software-company");
    expect(theme.colorMode).toBe("dark");
    expect(theme.colors?.primary).toBe("#6847F5");
    expect(theme.fonts?.heading?.id).toBe("Space Grotesk");
    expect(theme.header?.style).toBe("overlay");
    expect(theme.footer?.style).toBe("minimal");
    expect(theme.design?.rhythm).toBe("alternate");
    expect(theme.density).toBe("airy");
  });

  it("merges partial tuning overrides without clobbering existing site directives", () => {
    const base = parsePromptTuning({
      archetype: "restaurant",
      heroLayout: "editorial",
      systemInstructions: "Mention farm-to-table ingredients.",
      negativeConstraints: "No generic slogans.",
      temperatureMode: "custom",
      temperature: 0.7,
    });

    const merged = mergePromptTuning(base, {
      copyLength: "concise",
      reasoningDepth: "high",
    });

    expect(merged.archetype).toBe("restaurant");
    expect(merged.heroLayout).toBe("editorial");
    expect(merged.systemInstructions).toBe("Mention farm-to-table ingredients.");
    expect(merged.negativeConstraints).toBe("No generic slogans.");
    expect(merged.temperatureMode).toBe("custom");
    expect(merged.temperature).toBe(0.7);
    expect(merged.copyLength).toBe("concise");
    expect(merged.reasoningDepth).toBe("high");
  });
});
