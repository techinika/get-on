"use client";

import {
  AlignLeft,
  Box,
  Columns3,
  Copy,
  CreditCard,
  FileCode2,
  GalleryHorizontal,
  Grid3X3,
  Heading,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  LayoutPanelTop,
  List,
  ListChecks,
  MailPlus,
  MessageSquare,
  Minus,
  MousePointerClick,
  Play,
  Quote,
  Rows3,
  Sparkles,
  Star,
  Tag,
  Text,
  Users,
  type LucideIcon,
} from "lucide-react";
import {
  SHOWCASE_LAYOUTS,
  SHOWCASE_PRESETS,
  type ContentNode,
  type NodeType,
} from "@get-on/blocks";
import { SUBSCRIBE_LAYOUT_OPTIONS } from "@/lib/subscribe/types";

export const NODE_ICONS: Record<string, LucideIcon> = {
  page: LayoutPanelTop,
  section: LayoutPanelTop,
  container: Box,
  stack: Rows3,
  columns: Columns3,
  column: Columns3,
  grid: Grid3X3,
  heading: Heading,
  text: Text,
  richtext: Text,
  list: List,
  image: ImageIcon,
  button: MousePointerClick,
  divider: Minus,
  spacer: Minus,
  video: Play,
  icon: Star,
  accordion: ListChecks,
  "accordion-item": ListChecks,
  form: MessageSquare,
  html: FileCode2,
  field: Sparkles,
  smart: Sparkles,
  reference: Copy,
};

export type ElementGroup = "Layout" | "Text" | "Media" | "Actions" | "Extras";

export type ElementDef = {
  type: NodeType;
  label: string;
  description: string;
  icon: LucideIcon;
  group: ElementGroup;
  props?: Record<string, unknown>;
};

export const ELEMENTS: ElementDef[] = [
  {
    type: "section",
    label: "Page section",
    description: "Full-width band to group a topic",
    icon: LayoutPanelTop,
    group: "Layout",
  },
  {
    type: "container",
    label: "Content box",
    description: "Keeps blocks centered and tidy",
    icon: Box,
    group: "Layout",
  },
  {
    type: "stack",
    label: "Vertical stack",
    description: "Places items one below another",
    icon: Rows3,
    group: "Layout",
  },
  {
    type: "columns",
    label: "Side-by-side",
    description: "Two columns next to each other",
    icon: Columns3,
    group: "Layout",
  },
  {
    type: "grid",
    label: "Card grid",
    description: "Rows of evenly spaced cards",
    icon: Grid3X3,
    group: "Layout",
  },
  {
    type: "spacer",
    label: "Blank space",
    description: "Breathing room between blocks",
    icon: Minus,
    group: "Layout",
  },
  {
    type: "divider",
    label: "Divider line",
    description: "Thin line separating sections",
    icon: Minus,
    group: "Layout",
  },
  {
    type: "heading",
    label: "Heading",
    description: "Large bold title for a section",
    icon: Heading,
    group: "Text",
  },
  {
    type: "text",
    label: "Paragraph",
    description: "Regular body text for stories",
    icon: Text,
    group: "Text",
  },
  {
    type: "list",
    label: "Bullet list",
    description: "Easy-to-scan list of points",
    icon: List,
    group: "Text",
  },
  {
    type: "text",
    label: "Quote",
    description: "Highlighted sentence or review",
    icon: Quote,
    group: "Text",
    props: { text: "“A short quote.”" },
  },
  {
    type: "image",
    label: "Picture",
    description: "Photo from your library",
    icon: ImageIcon,
    group: "Media",
  },
  {
    type: "icon",
    label: "Icon",
    description: "Small decorative symbol",
    icon: Star,
    group: "Media",
  },
  {
    type: "video",
    label: "Video",
    description: "YouTube or Vimeo video link",
    icon: Play,
    group: "Media",
  },
  {
    type: "button",
    label: "Button",
    description: "Clickable link or call to action",
    icon: MousePointerClick,
    group: "Actions",
  },
  {
    type: "accordion",
    label: "Q&A list",
    description: "Expandable questions and answers",
    icon: ListChecks,
    group: "Actions",
  },
  {
    type: "html",
    label: "Embed code",
    description: "Custom widget or embed snippet",
    icon: FileCode2,
    group: "Extras",
  },
];

export type SmartSectionDef = {
  kind: string;
  label: string;
  icon: LucideIcon;
  description: string;
  requiresPlugin?: string;
};

export const SMART_SECTIONS: SmartSectionDef[] = [
  { kind: "hero", label: "Hero banner", icon: Sparkles, description: "A big opening with a clear next step." },
  { kind: "features", label: "Features", icon: AlignLeft, description: "What you offer, in a tidy grid." },
  { kind: "image-text", label: "Picture and text", icon: ImageIcon, description: "A picture beside a short story." },
  { kind: "services", label: "Services", icon: List, description: "Your services with short descriptions." },
  { kind: "testimonials", label: "Reviews", icon: Quote, description: "What happy customers say." },
  { kind: "faq", label: "Questions", icon: MessageSquare, description: "Answers to common questions." },
  { kind: "cta", label: "Call to action", icon: MousePointerClick, description: "One clear ask at the end." },
  { kind: "gallery", label: "Gallery", icon: GalleryHorizontal, description: "A set of pictures." },
  { kind: "pricing", label: "Prices", icon: CreditCard, description: "Plans side by side." },
  { kind: "team", label: "Team", icon: Users, description: "The people behind the business." },
  { kind: "stats", label: "Numbers", icon: ListChecks, description: "A few numbers worth showing." },
  { kind: "steps", label: "Steps", icon: ListChecks, description: "Numbered step-by-step guide." },
  { kind: "contact-form", label: "Contact form", icon: MessageSquare, description: "Let people send a message." },
  {
    kind: "subscribe-form",
    label: "Subscribe form",
    icon: MailPlus,
    description: "Collect name, email, or phone subscribers.",
    requiresPlugin: "subscribe",
  },
  {
    kind: "showcase",
    label: "Showcase & Lists",
    icon: LayoutGrid,
    description: "Portfolios, products, services, or companies in 12 layouts.",
    requiresPlugin: "showcase",
  },
];

export type PatternSectionDef = {
  kind: string;
  props?: Record<string, unknown>;
};

export type PatternDef = {
  id: string;
  label: string;
  description: string;
  category: string;
  kinds: string[];
  sections?: PatternSectionDef[];
  requiresPlugin?: string;
};

export function isPluginRequirementMet(
  requiresPlugin: string | undefined,
  activePlugins: readonly string[],
): boolean {
  return !requiresPlugin || activePlugins.includes(requiresPlugin);
}

export const PATTERNS: PatternDef[] = [
  {
    id: "landing",
    label: "Simple landing page",
    description: "A clear opening, what you offer, and one ask.",
    category: "Pages",
    kinds: ["hero", "features", "cta"],
  },
  {
    id: "landing-subscribe",
    label: "Landing page with newsletter signup",
    description: "Hero showcase, core features, and an inline subscriber bar.",
    category: "Pages",
    kinds: ["hero", "features", "subscribe-form"],
    requiresPlugin: "subscribe",
    sections: [
      { kind: "hero" },
      { kind: "features" },
      {
        kind: "subscribe-form",
        props: {
          layout: "inline-bar",
          design: "soft",
          eyebrow: "Updates",
          heading: "Get updates from our team",
          subheading: "New launches, stories, and subscriber-first perks.",
        },
      },
    ],
  },
  {
    id: "about",
    label: "About page",
    description: "Your story, a few numbers, and the people behind it.",
    category: "Pages",
    kinds: ["image-text", "stats", "team", "cta"],
  },
  {
    id: "services",
    label: "Services page",
    description: "Services, proof from customers, and common questions.",
    category: "Pages",
    kinds: ["hero", "services", "testimonials", "faq", "cta"],
  },
  {
    id: "contact",
    label: "Contact page",
    description: "A short welcome and a form people can send.",
    category: "Pages",
    kinds: ["hero", "contact-form"],
  },
  {
    id: "pricing",
    label: "Prices page",
    description: "Plans side by side, with answers to worries.",
    category: "Pages",
    kinds: ["hero", "pricing", "faq", "cta"],
  },
  {
    id: "portfolio",
    label: "Work gallery",
    description: "Show pictures of your work and how to reach you.",
    category: "Sections",
    kinds: ["hero", "gallery", "cta"],
  },
  {
    id: "subscribe-inline-bar",
    label: "Inline newsletter bar",
    description: "Clean horizontal bar with soft tint and quick signup.",
    category: "Subscribe",
    kinds: ["subscribe-form"],
    requiresPlugin: "subscribe",
    sections: [
      {
        kind: "subscribe-form",
        props: {
          layout: "inline-bar",
          design: "soft",
          eyebrow: "Stay updated",
          heading: "Join our newsletter",
          subheading: "Weekly stories, helpful resources, and new releases.",
          showName: false,
          showEmail: true,
          showPhone: false,
          submitLabel: "Subscribe",
        },
      },
    ],
  },
  {
    id: "subscribe-split-card",
    label: "Split feature signup",
    description: "Structured 2-column layout with framed border for name & email.",
    category: "Subscribe",
    kinds: ["subscribe-form"],
    requiresPlugin: "subscribe",
    sections: [
      {
        kind: "subscribe-form",
        props: {
          layout: "split-card",
          design: "outline",
          eyebrow: "Community",
          heading: "Get updates straight from us",
          subheading: "Be first to hear about openings, releases, and seasonal specials.",
          showName: true,
          showEmail: true,
          showPhone: false,
          submitLabel: "Join the list",
        },
      },
    ],
  },
  {
    id: "subscribe-centered-dark",
    label: "Dark VIP waitlist banner",
    description: "High-contrast centered banner collecting name, email, and phone.",
    category: "Subscribe",
    kinds: ["subscribe-form"],
    requiresPlugin: "subscribe",
    sections: [
      {
        kind: "subscribe-form",
        props: {
          layout: "centered-banner",
          design: "dark",
          eyebrow: "VIP Access",
          heading: "Join our insider list",
          subheading: "Early access to drops, private invitations, and subscriber perks.",
          showName: true,
          showEmail: true,
          showPhone: true,
          submitLabel: "Count me in",
        },
      },
    ],
  },
  {
    id: "subscribe-sms-club",
    label: "Phone alerts signup",
    description: "Brand-accented stacked form tailored for SMS or phone lists.",
    category: "Subscribe",
    kinds: ["subscribe-form"],
    requiresPlugin: "subscribe",
    sections: [
      {
        kind: "subscribe-form",
        props: {
          layout: "stacked",
          design: "accent",
          eyebrow: "Text alerts",
          heading: "Get timely updates by phone",
          subheading: "Drop your name and mobile number for same-day news and perks.",
          showName: true,
          showEmail: false,
          showPhone: true,
          submitLabel: "Send me alerts",
        },
      },
    ],
  },
  {
    id: "subscribe-minimal-strip",
    label: "Minimal footer signup strip",
    description: "Architectural hairline strip ideal right above your footer.",
    category: "Subscribe",
    kinds: ["subscribe-form"],
    requiresPlugin: "subscribe",
    sections: [
      {
        kind: "subscribe-form",
        props: {
          layout: "minimal-strip",
          design: "surface",
          eyebrow: "",
          heading: "Stay in the loop",
          subheading: "Occasional notes when it matters. Unsubscribe anytime.",
          showName: false,
          showEmail: true,
          showPhone: false,
          submitLabel: "Sign up",
        },
      },
    ],
  },
  ...SHOWCASE_PRESETS.map((preset) => ({
    id: `showcase-${preset.id}`,
    label: preset.label,
    description: preset.description,
    category: "Showcase",
    kinds: ["showcase"],
    requiresPlugin: "showcase",
    sections: [
      {
        kind: "showcase",
        props: {
          preset: preset.id,
          layout: preset.defaultLayout,
          eyebrow: preset.eyebrow,
          heading: preset.heading,
          subheading: preset.subheading,
          showFilters: true,
          showDetails: true,
          columns: "auto",
          aspect: "landscape",
          items: preset.items.map((item) => ({ ...item })),
        },
      },
    ],
  })),
];

export const ELEMENT_GROUPS: readonly ElementGroup[] = ["Layout", "Text", "Media", "Actions", "Extras"];

export function elementIcon(type: NodeType): LucideIcon {
  return NODE_ICONS[type] ?? Box;
}

const FRIENDLY_NODE_TYPES: Record<string, string> = {
  page: "Whole page",
  section: "Page section",
  "section-item": "Section item",
  container: "Content box",
  columns: "Side-by-side columns",
  column: "Column",
  stack: "Vertical stack",
  grid: "Card grid",
  list: "Bullet list",
  heading: "Heading",
  text: "Paragraph",
  richtext: "Formatted text",
  image: "Picture",
  video: "Video",
  icon: "Icon",
  button: "Button",
  divider: "Divider line",
  spacer: "Blank space",
  accordion: "Q&A list",
  "accordion-item": "Question & answer",
  html: "Embed code",
  smart: "Ready-made section",
  reference: "Saved pattern",
};

export function nodeTypeLabel(type: NodeType | string, props?: Record<string, unknown>): string {
  if (type === "smart") {
    const kind = String(props?.kind ?? "");
    return SMART_SECTIONS.find((item) => item.kind === kind)?.label ?? FRIENDLY_NODE_TYPES.smart!;
  }
  return FRIENDLY_NODE_TYPES[type] ?? type;
}

export function nodeLabel(node: { type: NodeType; props?: Record<string, unknown> }): string {
  if (node.type === "smart") {
    const kind = String(node.props?.kind ?? "");
    const base = SMART_SECTIONS.find((item) => item.kind === kind)?.label ?? "Ready-made section";
    const heading = String(node.props?.heading ?? "").trim();
    if (heading) {
      const short = heading.length > 24 ? `${heading.slice(0, 24)}…` : heading;
      return `${base}: ${short}`;
    }
    return base;
  }
  if (node.type === "section") {
    const name = String(node.props?.name ?? "").trim();
    if (name) return name;
  }
  if (node.type === "heading" || node.type === "text") {
    const text = String(node.props?.text ?? "").trim();
    if (text) return text.length > 32 ? `${text.slice(0, 32)}…` : text;
  }
  if (node.type === "button") {
    const label = String(node.props?.label ?? "").trim();
    if (label) return label;
  }
  if (node.type === "accordion-item") {
    const title = String(node.props?.title ?? "").trim();
    if (title) return title.length > 28 ? `${title.slice(0, 28)}…` : title;
  }
  if (node.type === "image") {
    const alt = String(node.props?.alt ?? "").trim();
    if (alt && alt !== "Image description") return alt.length > 28 ? `${alt.slice(0, 28)}…` : alt;
  }
  return nodeTypeLabel(node.type, node.props);
}

export const SMART_PROP_LABELS: Record<string, { label: string; help?: string; multiline?: boolean }> = {
  eyebrow: { label: "Small badge above title" },
  heading: { label: "Main headline" },
  subheading: { label: "Subtitle", multiline: true },
  text: { label: "Body text", multiline: true },
  buttonLabel: { label: "Primary button text" },
  button2Label: { label: "Second button text" },
  submitLabel: { label: "Send button text" },
  placeholder: { label: "Email box hint text" },
  layout: { label: "Layout style" },
  design: { label: "Visual design" },
  tone: { label: "Color style" },
  expandable: { label: "Let visitors open extra details" },
  showName: { label: "Ask for visitor's name" },
  showEmail: { label: "Ask for email address" },
  showPhone: { label: "Ask for phone number" },
  phoneRequired: { label: "Require phone number" },
  namePlaceholder: { label: "Name field hint" },
  emailPlaceholder: { label: "Email field hint" },
  phonePlaceholder: { label: "Phone field hint" },
  successMessage: { label: "Confirmation message" },
  showFilters: { label: "Show category filter tabs" },
  showDetails: { label: "Let visitors open item details" },
  columns: { label: "Columns per row" },
  aspect: { label: "Image frame proportion" },
  preset: { label: "Showcase preset" },
  badge: { label: "Highlight tag" },
  details: { label: "Expanded details", multiline: true },
};

export const SMART_LAYOUT_OPTIONS: Record<string, { value: string; label: string }[]> = {
  hero: [
    { value: "split", label: "Side by side (text & photo)" },
    { value: "centered", label: "Centered text" },
    { value: "minimal", label: "Clean & minimal" },
    { value: "editorial", label: "Magazine headline" },
    { value: "statement", label: "Bold brand banner" },
    { value: "card-over-image", label: "Text card over photo" },
    { value: "fullbleed", label: "Full width" },
    { value: "arch", label: "Arched photo frame" },
    { value: "diagonal", label: "Diagonal split" },
  ],
  features: [
    { value: "rows", label: "Clean grid" },
    { value: "bento", label: "Featured wide + cards" },
    { value: "three-col", label: "Three columns" },
    { value: "index-list", label: "Numbered list" },
    { value: "alternating", label: "Single column stack" },
  ],
  services: [
    { value: "rows", label: "Clean grid" },
    { value: "three-col", label: "Three columns" },
    { value: "index-list", label: "Numbered list" },
    { value: "table-list", label: "Tidy rows" },
  ],
  testimonials: [
    { value: "grid", label: "Review cards grid" },
    { value: "strip", label: "Side-scrolling strip" },
    { value: "stacked", label: "Stacked list" },
  ],
  cta: [
    { value: "split", label: "Left aligned" },
    { value: "centered", label: "Centered banner" },
  ],
  "image-text": [
    { value: "split", label: "Picture on the left" },
    { value: "split-reverse", label: "Picture on the right" },
  ],
  pricing: [
    { value: "three-col", label: "Plans side by side" },
    { value: "compact", label: "Compact cards" },
  ],
  gallery: [
    { value: "grid", label: "Balanced photo grid" },
    { value: "mosaic", label: "Large lead photo" },
    { value: "masonry", label: "Editorial collage" },
    { value: "compact", label: "Small thumbnails" },
  ],
  stats: [
    { value: "compact", label: "Compact row" },
    { value: "three-col", label: "Three columns" },
    { value: "index-list", label: "Numbered rows" },
  ],
  team: [
    { value: "three-col", label: "People cards" },
    { value: "compact", label: "Compact grid" },
  ],
  menu: [
    { value: "menu-list", label: "Menu rows with dashed dividers" },
    { value: "grid", label: "Card grid" },
  ],
  steps: [
    { value: "index-list", label: "Numbered steps" },
    { value: "three-col", label: "Three columns" },
    { value: "rows", label: "Clean grid" },
  ],
  "subscribe-form": SUBSCRIBE_LAYOUT_OPTIONS.map((item) => ({
    value: item.value,
    label: item.label,
  })),
  showcase: SHOWCASE_LAYOUTS.map((item) => ({
    value: item.id,
    label: item.label,
  })),
};

export type SmartSubLayer = {
  id: string;
  label: string;
  preview?: string;
  partKey: string;
  fieldKey?: string;
  itemIndex?: number;
  tabIndex?: number;
  icon: LucideIcon;
  children?: SmartSubLayer[];
};

function trimPreview(raw: unknown, max = 28): string | undefined {
  if (typeof raw !== "string") return undefined;
  const clean = raw.trim();
  if (!clean) return undefined;
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

function itemGroupLabel(kind: string): string {
  switch (kind) {
    case "faq":
      return "Questions & answers";
    case "pricing":
      return "Pricing plans";
    case "testimonials":
      return "Customer reviews";
    case "team":
      return "Team members";
    case "stats":
      return "Key numbers";
    case "gallery":
      return "Pictures";
    case "menu":
      return "Menu items";
    case "services":
      return "Services";
    case "steps":
      return "Steps";
    case "showcase":
      return "Showcase items";
    default:
      return "Cards / Items";
  }
}

function itemSinglePrefix(kind: string): string {
  switch (kind) {
    case "faq":
      return "Question";
    case "pricing":
      return "Plan";
    case "testimonials":
      return "Review";
    case "team":
      return "Person";
    case "stats":
      return "Stat";
    case "gallery":
      return "Photo";
    case "menu":
      return "Item";
    case "steps":
      return "Step";
    case "showcase":
      return "Item";
    default:
      return "Card";
  }
}

function buildItemSubLayers(
  item: Record<string, unknown>,
  idx: number,
  kind: string,
  prefixPath: string,
  tabIndex?: number,
): SmartSubLayer {
  const partKey = `item-${idx}`;
  const prefix = itemSinglePrefix(kind);
  const titleText = trimPreview(item.title ?? item.name ?? item.question ?? item.author ?? item.value);
  const leaves: SmartSubLayer[] = [];

  if (typeof item.category === "string" && item.category.trim()) {
    leaves.push({
      id: `${prefixPath}:category`,
      label: "Category tag",
      preview: trimPreview(item.category),
      partKey,
      fieldKey: "category",
      itemIndex: idx,
      tabIndex,
      icon: Tag,
    });
  }
  if (typeof item.value === "string" && item.value.trim()) {
    leaves.push({
      id: `${prefixPath}:value`,
      label: "Big number",
      preview: trimPreview(item.value),
      partKey,
      fieldKey: "value",
      itemIndex: idx,
      tabIndex,
      icon: ListChecks,
    });
  }
  if (item.imageId || item.photoId) {
    leaves.push({
      id: `${prefixPath}:image`,
      label: "Picture",
      partKey,
      fieldKey: item.imageId ? "imageId" : "photoId",
      itemIndex: idx,
      tabIndex,
      icon: ImageIcon,
    });
  }
  if (typeof item.question === "string") {
    leaves.push({
      id: `${prefixPath}:question`,
      label: "Question",
      preview: trimPreview(item.question),
      partKey,
      fieldKey: "question",
      itemIndex: idx,
      tabIndex,
      icon: Heading,
    });
  } else if (typeof item.title === "string") {
    leaves.push({
      id: `${prefixPath}:title`,
      label: "Title",
      preview: trimPreview(item.title),
      partKey,
      fieldKey: "title",
      itemIndex: idx,
      tabIndex,
      icon: Heading,
    });
  } else if (typeof item.name === "string") {
    leaves.push({
      id: `${prefixPath}:name`,
      label: "Name",
      preview: trimPreview(item.name),
      partKey,
      fieldKey: "name",
      itemIndex: idx,
      tabIndex,
      icon: Heading,
    });
  }
  if (typeof item.role === "string" && item.role.trim()) {
    leaves.push({
      id: `${prefixPath}:role`,
      label: "Role",
      preview: trimPreview(item.role),
      partKey,
      fieldKey: "role",
      itemIndex: idx,
      tabIndex,
      icon: Text,
    });
  }
  if (typeof item.price === "string" && item.price.trim()) {
    leaves.push({
      id: `${prefixPath}:price`,
      label: "Price",
      preview: trimPreview(item.price),
      partKey,
      fieldKey: "price",
      itemIndex: idx,
      tabIndex,
      icon: CreditCard,
    });
  }
  if (typeof item.answer === "string") {
    leaves.push({
      id: `${prefixPath}:answer`,
      label: "Answer",
      preview: trimPreview(item.answer),
      partKey,
      fieldKey: "answer",
      itemIndex: idx,
      tabIndex,
      icon: Text,
    });
  } else if (typeof item.text === "string" && item.text.trim()) {
    leaves.push({
      id: `${prefixPath}:text`,
      label: "Description",
      preview: trimPreview(item.text),
      partKey,
      fieldKey: "text",
      itemIndex: idx,
      tabIndex,
      icon: Text,
    });
  }
  if (typeof item.description === "string" && item.description.trim()) {
    leaves.push({
      id: `${prefixPath}:description`,
      label: "Details",
      preview: trimPreview(item.description),
      partKey,
      fieldKey: "description",
      itemIndex: idx,
      tabIndex,
      icon: Text,
    });
  }
  if (typeof item.details === "string" && item.details.trim()) {
    leaves.push({
      id: `${prefixPath}:details`,
      label: "More details",
      preview: trimPreview(item.details),
      partKey,
      fieldKey: "details",
      itemIndex: idx,
      tabIndex,
      icon: Text,
    });
  }
  if (typeof item.quote === "string" && item.quote.trim()) {
    leaves.push({
      id: `${prefixPath}:quote`,
      label: "Quote",
      preview: trimPreview(item.quote),
      partKey,
      fieldKey: "quote",
      itemIndex: idx,
      tabIndex,
      icon: Quote,
    });
  }
  if (typeof item.author === "string" && item.author.trim()) {
    leaves.push({
      id: `${prefixPath}:author`,
      label: "Author",
      preview: trimPreview(item.author),
      partKey,
      fieldKey: "author",
      itemIndex: idx,
      tabIndex,
      icon: Users,
    });
  }
  if (Array.isArray(item.features) && item.features.length > 0) {
    leaves.push({
      id: `${prefixPath}:features`,
      label: "Included points",
      preview: `${item.features.length} items`,
      partKey,
      fieldKey: "features",
      itemIndex: idx,
      tabIndex,
      icon: List,
    });
  }
  if (typeof item.buttonLabel === "string" && item.buttonLabel.trim()) {
    leaves.push({
      id: `${prefixPath}:button`,
      label: "Button",
      preview: trimPreview(item.buttonLabel),
      partKey,
      fieldKey: "buttonLabel",
      itemIndex: idx,
      tabIndex,
      icon: MousePointerClick,
    });
  }

  return {
    id: prefixPath,
    label: titleText ? `${prefix} ${idx + 1}: ${titleText}` : `${prefix} ${idx + 1}`,
    partKey,
    fieldKey: "items",
    itemIndex: idx,
    tabIndex,
    icon: Box,
    children: leaves,
  };
}

/**
 * Produces the full hierarchical breakdown (children, sub-children, and low-level leaves)
 * for any `smart` section so users can inspect and jump directly to every low-level piece
 * in the Layers tree without breaking backward compatibility with smart-section JSON.
 */
export function getSmartSubLayers(node: ContentNode): SmartSubLayer[] {
  if (node.type !== "smart") return [];
  const props = node.props ?? {};
  const kind = String(props.kind ?? "");
  const layers: SmartSubLayer[] = [];

  if (typeof props.eyebrow === "string" && props.eyebrow.trim()) {
    layers.push({
      id: `${node.id}::eyebrow`,
      label: "Small badge",
      preview: trimPreview(props.eyebrow),
      partKey: "eyebrow",
      fieldKey: "eyebrow",
      icon: Tag,
    });
  }
  if (typeof props.heading === "string" && props.heading.trim()) {
    layers.push({
      id: `${node.id}::heading`,
      label: "Headline",
      preview: trimPreview(props.heading),
      partKey: "heading",
      fieldKey: "heading",
      icon: Heading,
    });
  }
  if (typeof props.subheading === "string" && props.subheading.trim()) {
    layers.push({
      id: `${node.id}::subheading`,
      label: "Subtitle",
      preview: trimPreview(props.subheading),
      partKey: "subheading",
      fieldKey: "subheading",
      icon: Text,
    });
  }
  if (typeof props.text === "string" && props.text.trim()) {
    layers.push({
      id: `${node.id}::text`,
      label: "Paragraph",
      preview: trimPreview(props.text),
      partKey: "text",
      fieldKey: "text",
      icon: Text,
    });
  }
  if (kind === "hero" || kind === "image-text" || (typeof props.imageId === "string" && props.imageId.trim())) {
    layers.push({
      id: `${node.id}::image`,
      label: "Picture",
      preview: typeof props.imageId === "string" && props.imageId ? "Chosen" : "Optional",
      partKey: "image",
      fieldKey: "imageId",
      icon: ImageIcon,
    });
  }
  if (typeof props.buttonLabel === "string" && props.buttonLabel.trim()) {
    layers.push({
      id: `${node.id}::button`,
      label: "Primary button",
      preview: trimPreview(props.buttonLabel),
      partKey: "button",
      fieldKey: "buttonLabel",
      icon: MousePointerClick,
    });
  }
  if (typeof props.button2Label === "string" && props.button2Label.trim()) {
    layers.push({
      id: `${node.id}::button2`,
      label: "Second button",
      preview: trimPreview(props.button2Label),
      partKey: "button2",
      fieldKey: "button2Label",
      icon: MousePointerClick,
    });
  }

  if (kind === "contact-form") {
    const formFields: SmartSubLayer[] = [];
    if (props.showName !== false) {
      formFields.push({
        id: `${node.id}::form-name`,
        label: "Name box",
        partKey: "items",
        fieldKey: "showName",
        icon: Text,
      });
    }
    formFields.push({
      id: `${node.id}::form-email`,
      label: "Email box (always included)",
      partKey: "items",
      fieldKey: "heading",
      icon: Text,
    });
    if (props.showPhone) {
      formFields.push({
        id: `${node.id}::form-phone`,
        label: "Phone box",
        partKey: "items",
        fieldKey: "showPhone",
        icon: Text,
      });
    }
    formFields.push({
      id: `${node.id}::form-message`,
      label: "Message box",
      partKey: "items",
      fieldKey: "submitLabel",
      icon: MessageSquare,
    });
    formFields.push({
      id: `${node.id}::form-submit`,
      label: "Send button",
      preview: trimPreview(props.submitLabel ?? props.buttonLabel ?? "Send message"),
      partKey: "items",
      fieldKey: "submitLabel",
      icon: MousePointerClick,
    });
    layers.push({
      id: `${node.id}::form-fields`,
      label: "Form fields",
      partKey: "items",
      fieldKey: "showName",
      icon: Layers,
      children: formFields,
    });
  }

  if (kind === "subscribe-form") {
    const subFields: SmartSubLayer[] = [];
    const showName = Boolean(props.showName);
    const showPhone = Boolean(props.showPhone);
    const showEmail =
      typeof props.showEmail === "boolean" ? props.showEmail || (!showName && !showPhone) : true;
    if (showName) {
      subFields.push({
        id: `${node.id}::sub-name`,
        label: "Name field",
        partKey: "items",
        fieldKey: "showName",
        icon: Text,
      });
    }
    if (showEmail) {
      subFields.push({
        id: `${node.id}::sub-email`,
        label: "Email field",
        partKey: "items",
        fieldKey: "showEmail",
        icon: Text,
      });
    }
    if (showPhone) {
      subFields.push({
        id: `${node.id}::sub-phone`,
        label: "Phone field",
        partKey: "items",
        fieldKey: "showPhone",
        icon: Text,
      });
    }
    subFields.push({
      id: `${node.id}::sub-submit`,
      label: "Subscribe button",
      preview: trimPreview(props.submitLabel ?? props.buttonLabel ?? "Subscribe"),
      partKey: "items",
      fieldKey: "submitLabel",
      icon: MousePointerClick,
    });
    layers.push({
      id: `${node.id}::subscribe-fields`,
      label: "Subscriber fields",
      partKey: "items",
      fieldKey: "showEmail",
      icon: MailPlus,
      children: subFields,
    });
  }

  if (Array.isArray(props.tabs) && props.tabs.length > 0) {
    const rawTabs = props.tabs as Array<Record<string, unknown>>;
    const tabChildren: SmartSubLayer[] = rawTabs.map((tab, tIdx) => {
      const tabItems = Array.isArray(tab.items) ? (tab.items as Array<Record<string, unknown>>) : [];
      return {
        id: `${node.id}::tab-${tIdx}`,
        label: `Tab ${tIdx + 1}: ${String(tab.label ?? `Category ${tIdx + 1}`)}`,
        partKey: `tab-${tIdx}`,
        fieldKey: "tabs",
        tabIndex: tIdx,
        icon: Layers,
        children: tabItems.map((item, idx) =>
          buildItemSubLayers(item, idx, kind, `${node.id}::tab-${tIdx}::item-${idx}`, tIdx),
        ),
      };
    });
    layers.push({
      id: `${node.id}::tabs`,
      label: "Category tabs",
      partKey: "tabs",
      fieldKey: "tabs",
      icon: Layers,
      children: tabChildren,
    });
  } else if (Array.isArray(props.items) && props.items.length > 0) {
    const rawItems = props.items as Array<Record<string, unknown>>;
    layers.push({
      id: `${node.id}::items`,
      label: itemGroupLabel(kind),
      preview: `${rawItems.length}`,
      partKey: "items",
      fieldKey: "items",
      icon: Layers,
      children: rawItems.map((item, idx) =>
        buildItemSubLayers(item, idx, kind, `${node.id}::item-${idx}`),
      ),
    });
  }

  return layers;
}
