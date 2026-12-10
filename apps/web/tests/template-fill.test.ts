import { describe, expect, it } from "vitest";
import { createBlock } from "@get-on/blocks";
import {
  applyTemplateSlots,
  collectTemplateSlots,
} from "@/lib/ai/template-slots";

function hero() {
  const block = createBlock("hero");
  block.props = {
    ...block.props,
    eyebrow: "Welcome",
    heading: "Sample heading",
    subheading: "Sample subheading",
    buttonLabel: "Get in touch",
    buttonLink: { type: "url", url: "https://example.com" },
    highlights: ["Fast", "Friendly"],
    imageId: null,
  };
  return block;
}

describe("template fill slots", () => {
  it("collects text and skips links, ids and layout values", () => {
    const block = hero();
    const plan = collectTemplateSlots([{ id: "page-1", blocks: [block] }]);
    const texts = plan.slots.map((slot) => slot.text);

    expect(texts).toContain("Welcome");
    expect(texts).toContain("Sample heading");
    expect(texts).toContain("Sample subheading");
    expect(texts).toContain("Get in touch");
    expect(texts).toContain("Fast");
    expect(texts).not.toContain("https://example.com");
    expect(texts).not.toContain("text-only");
    expect(plan.slots.every((slot) => slot.id.includes(block.id))).toBe(true);
  });

  it("applies replacements and keeps the block valid", () => {
    const block = hero();
    const pages = [{ id: "page-1", blocks: [block] }];
    const plan = collectTemplateSlots(pages);
    const heading = plan.slots.find((slot) => slot.text === "Sample heading");
    const subheading = plan.slots.find((slot) => slot.text === "Sample subheading");
    expect(heading).toBeDefined();
    expect(subheading).toBeDefined();

    const applied = applyTemplateSlots(
      pages,
      plan,
      new Map([
        [heading!.id, "A much better headline for the business"],
        [subheading!.id, "We help local teams get online quickly."],
      ]),
    );

    expect(applied.changed).toBe(2);
    const updated = (applied.pages[0]!.blocks as Array<typeof block>)[0]!;
    expect(updated.props.heading).toBe("A much better headline for the business");
    expect(updated.props.subheading).toBe("We help local teams get online quickly.");
    expect(updated.props.buttonLabel).toBe("Get in touch");
    expect(updated.props.highlights).toEqual(["Fast", "Friendly"]);
  });

  it("clamps text that is too long for the field", () => {
    const block = hero();
    const pages = [{ id: "page-1", blocks: [block] }];
    const plan = collectTemplateSlots(pages);
    const heading = plan.slots.find((slot) => slot.text === "Sample heading");
    expect(heading).toBeDefined();

    const applied = applyTemplateSlots(
      pages,
      plan,
      new Map([[heading!.id, "x".repeat(200)]]),
    );

    const updated = (applied.pages[0]!.blocks as Array<typeof block>)[0]!;
    expect(updated.props.heading).toHaveLength(120);
  });

  it("ignores unknown slot ids", () => {
    const block = hero();
    const pages = [{ id: "page-1", blocks: [block] }];
    const plan = collectTemplateSlots(pages);
    const applied = applyTemplateSlots(
      pages,
      plan,
      new Map([["missing-slot", "Should not be used"]]),
    );

    expect(applied.changed).toBe(0);
    const unchanged = (applied.pages[0]!.blocks as Array<typeof block>)[0]!;
    expect(unchanged.props.heading).toBe("Sample heading");
  });

  it("collects more than 80 slots across multiple pages and chunks them into batches", async () => {
    const { batchTemplateSlots } = await import("@/lib/ai/template-slots");
    const blocks = Array.from({ length: 30 }, (_, i) => {
      const b = hero();
      b.id = `blk_${i + 1}`;
      return b;
    });
    const pages = [
      { id: "page-1", blocks: blocks.slice(0, 15) },
      { id: "page-2", blocks: blocks.slice(15, 30) },
    ];
    const plan = collectTemplateSlots(pages);
    expect(plan.slots.length).toBeGreaterThan(80);
    const batches = batchTemplateSlots(plan.slots, { maxSlotsPerBatch: 45 });
    expect(batches.length).toBeGreaterThan(1);
    expect(batches.flat().length).toBe(plan.slots.length);
  });

  it("extracts and replaces slots inside PageContentV5 node trees including richtext and list nodes", async () => {
    const { isPageContentV5, pageFromBlocks, richTextToPlain } = await import("@get-on/blocks");
    const v5 = pageFromBlocks([hero()]);
    v5.root.children!.push(
      {
        id: "hd_v5",
        type: "heading",
        props: { text: "Our story", level: 2 },
      },
      {
        id: "rt_v5",
        type: "richtext",
        props: {
          doc: {
            type: "doc",
            content: [{ type: "paragraph", content: [{ type: "text", text: "Sample story body." }] }],
          },
        },
      },
      {
        id: "ls_v5",
        type: "list",
        props: { items: ["Fresh daily", "Local grains"] },
      },
    );

    const pages = [{ id: "page-v5", blocks: v5 }];
    const plan = collectTemplateSlots(pages);
    const headingSlot = plan.slots.find((s) => s.text === "Sample heading");
    const nodeHeadingSlot = plan.slots.find((s) => s.text === "Our story");
    const richSlot = plan.slots.find((s) => s.text === "Sample story body.");
    const listSlot = plan.slots.find((s) => s.text === "Fresh daily");

    expect(headingSlot).toBeDefined();
    expect(nodeHeadingSlot).toBeDefined();
    expect(richSlot).toBeDefined();
    expect(listSlot).toBeDefined();

    const applied = applyTemplateSlots(
      pages,
      plan,
      new Map([
        [headingSlot!.id, "Handcrafted sourdough"],
        [nodeHeadingSlot!.id, "Why locals love us"],
        [richSlot!.id, "Baked every morning at 5am."],
        [listSlot!.id, "Organic stone-milled flour"],
      ]),
    );

    expect(applied.changed).toBe(4);
    const out = applied.pages[0]!.blocks;
    expect(isPageContentV5(out)).toBe(true);
    if (isPageContentV5(out)) {
      const smartHero = out.root.children![0]!;
      expect(smartHero.props?.heading).toBe("Handcrafted sourdough");
      expect(out.root.children![1]!.props?.text).toBe("Why locals love us");
      const doc = out.root.children![2]!.props?.doc as Parameters<typeof richTextToPlain>[0];
      expect(richTextToPlain(doc)).toBe("Baked every morning at 5am.");
      expect(out.root.children![3]!.props?.items).toEqual([
        "Organic stone-milled flour",
        "Local grains",
      ]);
    }
  });
});
