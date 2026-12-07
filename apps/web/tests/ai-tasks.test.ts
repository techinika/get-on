import { describe, expect, it } from "vitest";
import { STRUCTURED_TASKS, TEXT_TASKS, VISION_TASKS, structuredTask, textTask, visionTask } from "@/lib/ai/tasks";

describe("AI text task definitions", () => {
  it("covers the editor text actions", () => {
    for (const id of [
      "text.write",
      "text.improve",
      "list.expand",
      "seo.write",
      "profile.write",
      "design.suggest",
    ] as const) {
      expect(textTask(id)?.taskId).toBe(id);
    }
  });

  it("keeps tips.fix deterministic and out of the model path", () => {
    expect(textTask("tips.fix")).toBeNull();
  });

  it("uses the brief model for design suggestions", () => {
    expect(TEXT_TASKS["design.suggest"]?.purpose).toBe("brief");
  });

  it("has an assistant chat text task", () => {
    const task = textTask("agent.chat");
    expect(task?.taskId).toBe("agent.chat");
    expect(task?.purpose).toBe("writer");
    expect(task?.maxChars).toBe(4000);
  });

  it("has a character limit and a task version for every task", () => {
    for (const task of Object.values(TEXT_TASKS)) {
      expect(task?.maxChars).toBeGreaterThan(0);
      expect(task?.version).toContain("@");
    }
  });

  it("has a template fill structured task", () => {
    const task = structuredTask("template.fill");
    expect(task?.schemaName).toBe("template_fill");
    expect(STRUCTURED_TASKS["template.fill"]?.version).toBe("template.fill@1");
    expect(task?.validate({ slots: [{ id: "hero:heading", text: "New heading" }] })).toEqual({
      ok: true,
      data: { slots: [{ id: "hero:heading", text: "New heading" }] },
    });
  });

  it("has a full site generation task", () => {
    const task = structuredTask("site.generate");
    expect(task?.schemaName).toBe("site_generation");
    expect(STRUCTURED_TASKS["site.generate"]?.version).toBe("site.generate@1");
    expect(task?.validate({ slots: [{ id: "hero:heading", text: "New heading" }] })).toEqual({
      ok: true,
      data: { slots: [{ id: "hero:heading", text: "New heading" }] },
    });
  });

  it("uses a vision model for picture descriptions", () => {
    const task = visionTask("alt.describe");
    expect(task?.requirement.needsVision).toBe(true);
    expect(task?.maxChars).toBeLessThanOrEqual(160);
    expect(VISION_TASKS["alt.describe"]?.version).toBe("alt.describe@1");
  });

  it("supports expanded section types including testimonials, pricing, steps, stats, and contact-form", async () => {
    const { SECTION_TYPES, blocksFromDraft } = await import("@/lib/ai/section-schema");
    for (const expected of ["testimonials", "pricing", "steps", "stats", "contact-form"] as const) {
      expect(SECTION_TYPES).toContain(expected);
    }
    const built = blocksFromDraft({
      blocks: [
        {
          type: "pricing",
          eyebrow: "Plans",
          heading: "Simple pricing",
          text: "Pick a plan.",
          items: [{ title: "Starter — $29/mo", text: "Everything to launch." }],
        },
        {
          type: "testimonials",
          eyebrow: "Reviews",
          heading: "Loved locally",
          text: "Real stories",
          items: [{ title: "Jane D.", text: "Fast and friendly service." }],
        },
        {
          type: "stats",
          eyebrow: "Proof",
          heading: "Results",
          text: "",
          items: [{ title: "99.9% — Uptime", text: "Measured year-round." }],
        },
        {
          type: "steps",
          eyebrow: "",
          heading: "How it works",
          text: "",
          items: [{ title: "Book a call", text: "Pick your time." }],
        },
        {
          type: "contact-form",
          eyebrow: "Reach out",
          heading: "Message us",
          text: "We reply in one business day.",
          items: [],
        },
      ],
    });
    expect(built.ok).toBe(true);
    if (built.ok) {
      expect(built.data.map((b) => b.type)).toEqual([
        "pricing",
        "testimonials",
        "stats",
        "steps",
        "contact-form",
      ]);
      expect((built.data[0]!.props.items as Array<{ price?: string }>)[0]?.price).toBe("$29/mo");
      expect((built.data[1]!.props.items as Array<{ quote?: string; author?: string }>)[0]).toEqual({
        quote: "Fast and friendly service.",
        author: "Jane D.",
      });
      expect((built.data[2]!.props.items as Array<{ value?: string }>)[0]?.value).toBe("99.9%");
      expect((built.data[3]!.props.items as Array<{ number?: string }>)[0]?.number).toBe("01");
    }
  });

  it("parses AI SEO title and description lines safely", async () => {
    const { parseSeoSuggestion } = await import("@/lib/ai/seo");
    const parsed = parseSeoSuggestion(
      'Title: "Artisan Sourdough Bakery | Nairobi"\nDescription: Fresh daily loaves and pastries baked in small batches.',
    );
    expect(parsed.title).toBe("Artisan Sourdough Bakery | Nairobi");
    expect(parsed.description).toBe("Fresh daily loaves and pastries baked in small batches.");
  });
});
