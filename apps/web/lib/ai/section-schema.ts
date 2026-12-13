import { z } from "zod";
import {
  SHOWCASE_LAYOUT_IDS,
  blockSchema,
  createBlock,
  normalizeShowcaseLayout,
} from "@get-on/blocks";
import type { SubscribeSettings } from "@/lib/subscribe/types";
import {
  normalizeSubscribeFieldConfig,
  parseSubscribeDesign,
  parseSubscribeLayout,
} from "@/lib/subscribe/validation";

export const SECTION_TYPES = [
  "hero",
  "heading",
  "text",
  "features",
  "faq",
  "cta",
  "testimonials",
  "pricing",
  "steps",
  "stats",
  "contact-form",
] as const;

export const SUBSCRIBE_SECTION_TYPES = [
  ...SECTION_TYPES,
  "subscribe-form",
] as const;

export const SUBSCRIBE_LAYOUTS = [
  "inline-bar",
  "stacked",
  "split-card",
  "centered-banner",
  "minimal-strip",
] as const;

export const SUBSCRIBE_DESIGNS = [
  "surface",
  "soft",
  "accent",
  "outline",
  "dark",
] as const;

export const SHOWCASE_SECTION_TYPES = [
  ...SECTION_TYPES,
  "showcase",
] as const;

export const SHOWCASE_LAYOUTS = SHOWCASE_LAYOUT_IDS;

const itemSchema = z.object({
  title: z.string().min(1).max(60),
  text: z.string().max(200),
});

const baseSectionBlockSchema = z.object({
  type: z.enum([...SECTION_TYPES]),
  eyebrow: z.string().max(40),
  heading: z.string().min(1).max(120),
  text: z.string().max(300),
  items: z.array(itemSchema).max(6),
});

const subscribeEnabledBlockSchema = z.object({
  type: z.enum([...SUBSCRIBE_SECTION_TYPES]),
  eyebrow: z.string().max(40),
  heading: z.string().min(1).max(120),
  text: z.string().max(300),
  items: z.array(itemSchema).max(6),
  subscribeLayout: z.enum([...SUBSCRIBE_LAYOUTS]).optional(),
  subscribeDesign: z.enum([...SUBSCRIBE_DESIGNS]).optional(),
  showName: z.boolean().optional(),
  showEmail: z.boolean().optional(),
  showPhone: z.boolean().optional(),
});

export function dynamicDraftSchemaForPlugins(options: {
  subscribeEnabled?: boolean;
  showcaseEnabled?: boolean;
  maxBlocks: number;
}): z.ZodType<DynamicSectionDraft> {
  const allowed: string[] = [...SECTION_TYPES];
  if (options.subscribeEnabled) allowed.push("subscribe-form");
  if (options.showcaseEnabled) allowed.push("showcase");
  const typeEnum = z.enum(allowed as [string, ...string[]]);
  const blockObj = z.object({
    type: typeEnum,
    eyebrow: z.string().max(40),
    heading: z.string().min(1).max(120),
    text: z.string().max(300),
    items: z.array(itemSchema).max(6),
    ...(options.subscribeEnabled
      ? {
          subscribeLayout: z.enum([...SUBSCRIBE_LAYOUTS]).optional(),
          subscribeDesign: z.enum([...SUBSCRIBE_DESIGNS]).optional(),
          showName: z.boolean().optional(),
          showEmail: z.boolean().optional(),
          showPhone: z.boolean().optional(),
        }
      : {}),
    ...(options.showcaseEnabled
      ? {
          showcaseLayout: z.enum([...SHOWCASE_LAYOUTS]).optional(),
        }
      : {}),
  });
  return z.object({
    blocks: z.array(blockObj).min(1).max(options.maxBlocks),
  }) as unknown as z.ZodType<DynamicSectionDraft>;
}

export const sectionDraftSchema = z.object({
  blocks: z.array(baseSectionBlockSchema).min(1).max(3),
});

export type SectionDraft = z.infer<typeof sectionDraftSchema>;
export type SubscribeSectionDraft = z.infer<typeof sectionWithSubscribeDraftSchema>;
export type DynamicSectionDraft = {
  blocks: Array<{
    type: string;
    eyebrow: string;
    heading: string;
    text: string;
    items: Array<{ title: string; text: string }>;
    subscribeLayout?: (typeof SUBSCRIBE_LAYOUTS)[number];
    subscribeDesign?: (typeof SUBSCRIBE_DESIGNS)[number];
    showName?: boolean;
    showEmail?: boolean;
    showPhone?: boolean;
    showcaseLayout?: (typeof SHOWCASE_LAYOUTS)[number];
  }>;
};
export type SectionBlock = z.infer<typeof blockSchema> & { id: string };

export const pageDraftSchema = z.object({
  blocks: sectionDraftSchema.shape.blocks.max(6),
});

export const sectionWithSubscribeDraftSchema = z.object({
  blocks: z.array(subscribeEnabledBlockSchema).min(1).max(3),
});

export const pageWithSubscribeDraftSchema = z.object({
  blocks: sectionWithSubscribeDraftSchema.shape.blocks.max(6),
});

export type PageDraft = z.infer<typeof pageDraftSchema>;

export const sectionJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["blocks"],
  properties: {
    blocks: {
      type: "array",
      minItems: 1,
      maxItems: 3,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["type", "eyebrow", "heading", "text", "items"],
        properties: {
          type: { type: "string", enum: SECTION_TYPES },
          eyebrow: { type: "string", maxLength: 40 },
          heading: { type: "string", minLength: 1, maxLength: 120 },
          text: { type: "string", maxLength: 300 },
          items: {
            type: "array",
            maxItems: 6,
            items: {
              type: "object",
              additionalProperties: false,
              required: ["title", "text"],
              properties: {
                title: { type: "string", minLength: 1, maxLength: 60 },
                text: { type: "string", maxLength: 200 },
              },
            },
          },
        },
      },
    },
  },
};

export const pageJsonSchema = {
  ...sectionJsonSchema,
  properties: {
    blocks: {
      ...sectionJsonSchema.properties.blocks,
      maxItems: 6,
    },
  },
};

export const sectionWithSubscribeJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["blocks"],
  properties: {
    blocks: {
      type: "array",
      minItems: 1,
      maxItems: 3,
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "type",
          "eyebrow",
          "heading",
          "text",
          "items",
          "subscribeLayout",
          "subscribeDesign",
          "showName",
          "showEmail",
          "showPhone",
        ],
        properties: {
          type: { type: "string", enum: SUBSCRIBE_SECTION_TYPES },
          eyebrow: { type: "string", maxLength: 40 },
          heading: { type: "string", minLength: 1, maxLength: 120 },
          text: { type: "string", maxLength: 300 },
          subscribeLayout: { type: "string", enum: SUBSCRIBE_LAYOUTS },
          subscribeDesign: { type: "string", enum: SUBSCRIBE_DESIGNS },
          showName: { type: "boolean" },
          showEmail: { type: "boolean" },
          showPhone: { type: "boolean" },
          items: {
            type: "array",
            maxItems: 6,
            items: {
              type: "object",
              additionalProperties: false,
              required: ["title", "text"],
              properties: {
                title: { type: "string", minLength: 1, maxLength: 60 },
                text: { type: "string", maxLength: 200 },
              },
            },
          },
        },
      },
    },
  },
};

export const pageWithSubscribeJsonSchema = {
  ...sectionWithSubscribeJsonSchema,
  properties: {
    blocks: {
      ...sectionWithSubscribeJsonSchema.properties.blocks,
      maxItems: 6,
    },
  },
};

export function dynamicJsonSchemaForPlugins(options: {
  subscribeEnabled?: boolean;
  showcaseEnabled?: boolean;
  maxBlocks: number;
}): Record<string, unknown> {
  const allowed: string[] = [...SECTION_TYPES];
  const required = ["type", "eyebrow", "heading", "text", "items"];
  const props: Record<string, unknown> = {
    type: { type: "string", enum: allowed },
    eyebrow: { type: "string", maxLength: 40 },
    heading: { type: "string", minLength: 1, maxLength: 120 },
    text: { type: "string", maxLength: 300 },
    items: {
      type: "array",
      maxItems: 6,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "text"],
        properties: {
          title: { type: "string", minLength: 1, maxLength: 60 },
          text: { type: "string", maxLength: 200 },
        },
      },
    },
  };
  if (options.subscribeEnabled) {
    allowed.push("subscribe-form");
    required.push(
      "subscribeLayout",
      "subscribeDesign",
      "showName",
      "showEmail",
      "showPhone",
    );
    props.subscribeLayout = { type: "string", enum: [...SUBSCRIBE_LAYOUTS] };
    props.subscribeDesign = { type: "string", enum: [...SUBSCRIBE_DESIGNS] };
    props.showName = { type: "boolean" };
    props.showEmail = { type: "boolean" };
    props.showPhone = { type: "boolean" };
  }
  if (options.showcaseEnabled) {
    allowed.push("showcase");
    required.push("showcaseLayout");
    props.showcaseLayout = { type: "string", enum: [...SHOWCASE_LAYOUTS] };
  }
  return {
    type: "object",
    additionalProperties: false,
    required: ["blocks"],
    properties: {
      blocks: {
        type: "array",
        minItems: 1,
        maxItems: options.maxBlocks,
        items: {
          type: "object",
          additionalProperties: false,
          required,
          properties: props,
        },
      },
    },
  };
}

function textDoc(text: string) {
  return {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: text ? [{ type: "text", text }] : [],
      },
    ],
  };
}

function build(
  type: string,
  props: Record<string, unknown>,
): { block?: SectionBlock; issue?: string } {
  const base = createBlock(type);
  const parsed = blockSchema.safeParse({
    ...base,
    props: { ...base.props, ...props },
  });
  if (!parsed.success) {
    const issue = parsed.error.issues
      .slice(0, 3)
      .map((item) => `${item.path.join(".")}: ${item.message}`)
      .join("; ");
    return { issue: `${type}: ${issue}` };
  }
  return { block: { id: base.id, ...parsed.data } };
}

function parsePricingTitle(title: string, text: string): { title: string; price: string; text: string } {
  const titleMatch = title.match(/^(.*?)\s*(?:—|--|\||:)\s*([$€£]\s*\d[\d,.]*(?:\s*\/\s*[a-z]+|\+)?)$/i);
  if (titleMatch?.[1] && titleMatch[2]) {
    return { title: titleMatch[1].trim(), price: titleMatch[2].trim(), text };
  }
  const textMatch = text.match(/^([$€£]\s*\d[\d,.]*(?:\s*\/\s*[a-z]+|\+)?)\s*(?:—|--|\||:|-)\s*(.+)$/i);
  if (textMatch?.[1] && textMatch[2]) {
    return { title, price: textMatch[1].trim(), text: textMatch[2].trim() };
  }
  return { title, price: "", text };
}

function parseStatTitle(title: string): { value: string; title: string } {
  const sepMatch = title.match(/^([^\s—|:]{1,24}(?:\s*[+%kKmMbB])?)\s*(?:—|--|\||:)\s*(.+)$/);
  if (sepMatch?.[1] && sepMatch[2]) {
    return { value: sepMatch[1].trim(), title: sepMatch[2].trim() };
  }
  const leadMatch = title.match(/^([+\-$€£]?\d[\d.,]*(?:[+%kKmMbB]|\s*(?:min|hrs?|days?|yrs?|years?|\/7))?)\s+(.+)$/i);
  if (leadMatch?.[1] && leadMatch[2]) {
    return { value: leadMatch[1].trim(), title: leadMatch[2].trim() };
  }
  return { value: title, title: "" };
}

export function blocksFromDraft(
  draft: SectionDraft | SubscribeSectionDraft | DynamicSectionDraft,
  options?: {
    subscribeEnabled?: boolean;
    subscribeDefaults?: Partial<SubscribeSettings>;
    showcaseEnabled?: boolean;
  },
): { ok: true; data: SectionBlock[] } | { ok: false; issues: string[] } {
  const blocks: SectionBlock[] = [];
  const issues: string[] = [];
  const hasContactForm = draft.blocks.some((entry) => entry.type === "contact-form");
  const contactActionLink = hasContactForm
    ? ({ type: "anchor", anchor: "contact" } as const)
    : ({ type: "url", url: "/contact" } as const);

  for (const item of draft.blocks) {
    let result: { block?: SectionBlock; issue?: string } = {
      issue: `unknown section type: ${item.type}`,
    };
    switch (item.type) {
      case "hero":
        result = build("hero", {
          eyebrow: item.eyebrow,
          heading: item.heading,
          subheading: item.text,
          buttonLabel: "Get in touch",
          buttonLink: contactActionLink,
          highlights: [],
          layout: "centered",
          height: "auto",
          align: "center",
          background: "soft",
        });
        break;
      case "heading":
        result = build("heading", {
          eyebrow: item.eyebrow,
          text: item.heading,
          level: "h2",
          align: "left",
          background: "plain",
        });
        break;
      case "text":
        result = build("text", {
          content: textDoc(item.text || item.heading),
          columns: 1,
          size: "normal",
          align: "left",
          background: "plain",
        });
        break;
      case "features":
        result = build("features", {
          heading: item.heading,
          intro: item.text,
          items: item.items.map((entry) => ({
            icon: "star",
            title: entry.title,
            text: entry.text,
            imageId: null,
            link: { type: "none" },
          })),
          layout: "cards",
          columns: 3,
          background: "plain",
        });
        break;
      case "faq":
        result = build("faq", {
          heading: item.heading,
          items: item.items.map((entry) => ({
            question: entry.title,
            answer: entry.text,
          })),
          columns: 1,
          openFirst: false,
          background: "plain",
        });
        break;
      case "cta":
        result = build("cta", {
          eyebrow: item.eyebrow,
          heading: item.heading,
          text: item.text,
          buttonLabel: "Contact us",
          buttonLink: contactActionLink,
          primaryLabel: "Contact us",
          primaryLink: contactActionLink,
          secondaryLabel: "",
          secondaryLink: { type: "none" },
          layout: "strip",
          align: "center",
          background: "soft",
        });
        break;
      case "testimonials":
        result = build("testimonials", {
          eyebrow: item.eyebrow,
          heading: item.heading,
          subheading: item.text,
          items: item.items.map((entry) => ({
            quote: entry.text || entry.title,
            author: entry.text ? entry.title : "Customer",
          })),
          layout: "grid",
          columns: 3,
          background: "soft",
        });
        break;
      case "pricing":
        result = build("pricing", {
          eyebrow: item.eyebrow,
          heading: item.heading,
          subheading: item.text,
          items: item.items.map((entry) => {
            const parsed = parsePricingTitle(entry.title, entry.text);
            return {
              title: parsed.title,
              ...(parsed.price ? { price: parsed.price } : {}),
              text: parsed.text,
            };
          }),
          layout: "cards",
          columns: 3,
          background: "plain",
        });
        break;
      case "steps":
        result = build("steps", {
          eyebrow: item.eyebrow || "How it works",
          heading: item.heading,
          subheading: item.text,
          items: item.items.map((entry, idx) => ({
            number: String(idx + 1).padStart(2, "0"),
            title: entry.title,
            text: entry.text,
          })),
          layout: "index-list",
          background: "plain",
        });
        break;
      case "stats":
        result = build("stats", {
          eyebrow: item.eyebrow,
          heading: item.heading,
          subheading: item.text,
          items: item.items.map((entry) => {
            const parsed = parseStatTitle(entry.title);
            return {
              value: parsed.value,
              ...(parsed.title ? { title: parsed.title } : {}),
              text: entry.text,
            };
          }),
          layout: "compact",
          background: "soft",
        });
        break;
      case "contact-form":
        result = build("contact-form", {
          eyebrow: item.eyebrow,
          heading: item.heading,
          subheading: item.text,
          showName: true,
          showPhone: false,
          phoneRequired: false,
        });
        break;
      case "subscribe-form": {
        if (!options?.subscribeEnabled) {
          result = { issue: "subscribe-form: Subscriptions plugin is not enabled on this project." };
          break;
        }
        const subItem = item as SubscribeSectionDraft["blocks"][number];
        const defaults = options.subscribeDefaults;
        const fields = normalizeSubscribeFieldConfig({
          showName:
            typeof subItem.showName === "boolean"
              ? subItem.showName
              : defaults?.showName ?? false,
          showEmail:
            typeof subItem.showEmail === "boolean"
              ? subItem.showEmail
              : defaults?.showEmail ?? true,
          showPhone:
            typeof subItem.showPhone === "boolean"
              ? subItem.showPhone
              : defaults?.showPhone ?? false,
        });
        result = build("subscribe-form", {
          eyebrow: subItem.eyebrow || "Newsletter",
          heading: subItem.heading,
          subheading: subItem.text,
          layout: parseSubscribeLayout(
            subItem.subscribeLayout,
            defaults?.defaultLayout ?? "inline-bar",
          ),
          design: parseSubscribeDesign(
            subItem.subscribeDesign,
            defaults?.defaultDesign ?? "soft",
          ),
          ...fields,
          submitLabel: defaults?.submitLabel ?? "Subscribe",
          successMessage:
            defaults?.successMessage ?? "You're subscribed! Thanks for joining.",
        });
        break;
      }
      case "showcase": {
        if (!options?.showcaseEnabled) {
          result = { issue: "showcase: Showcase & Lists plugin is not enabled on this project." };
          break;
        }
        const scItem = item as DynamicSectionDraft["blocks"][number];
        result = build("showcase", {
          eyebrow: scItem.eyebrow || "Showcase",
          heading: scItem.heading,
          subheading: scItem.text,
          layout: normalizeShowcaseLayout(scItem.showcaseLayout),
          showFilters: true,
          showDetails: true,
          columns: "auto",
          aspect: "landscape",
          items: scItem.items.map((entry) => ({
            title: entry.title,
            text: entry.text,
            category: "Featured",
            buttonLabel: "Learn more",
            buttonLink: contactActionLink,
          })),
        });
        break;
      }
    }
    if (result.block) blocks.push(result.block);
    if (result.issue) issues.push(result.issue);
  }

  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, data: blocks };
}
