import type { LinkTarget } from "./types";

export const SHOWCASE_LAYOUT_IDS = [
  "cards-grid",
  "bento",
  "masonry",
  "editorial-list",
  "directory-table",
  "carousel-strip",
  "overlay-gallery",
  "split-spotlight",
  "logo-wall",
  "comparison-tiers",
  "alternating-rows",
  "timeline-milestones",
] as const;

export type ShowcaseLayoutId = (typeof SHOWCASE_LAYOUT_IDS)[number];

export type ShowcaseLayoutMeta = {
  id: ShowcaseLayoutId;
  label: string;
  description: string;
  bestFor: string;
};

export const SHOWCASE_LAYOUTS: ShowcaseLayoutMeta[] = [
  {
    id: "cards-grid",
    label: "Cards grid",
    description: "Balanced architectural columns with crisp metadata, copy, and links.",
    bestFor: "Portfolios, products, and general lists",
  },
  {
    id: "bento",
    label: "Bento spotlight grid",
    description: "Featured hero card spanning two columns alongside supporting cards.",
    bestFor: "Flagship work and featured collections",
  },
  {
    id: "masonry",
    label: "Editorial masonry",
    description: "Staggered visual gallery cadence with varying focal proportions.",
    bestFor: "Design studios, photography, and architecture",
  },
  {
    id: "editorial-list",
    label: "Editorial index rows",
    description: "Numbered monograph rows with thumbnail, metadata, summary, and CTA.",
    bestFor: "Case studies and curated reading/work lists",
  },
  {
    id: "directory-table",
    label: "Structured directory",
    description: "Clean ledger rows displaying title, sector/category, key metric, and link.",
    bestFor: "Portfolio companies, catalogs, and partners",
  },
  {
    id: "carousel-strip",
    label: "Horizontal carousel",
    description: "Scroll-snap horizontal track with prev/next controls and smooth scrolling.",
    bestFor: "Featured drops, screenshots, and compact bands",
  },
  {
    id: "overlay-gallery",
    label: "Visual cover tiles",
    description: "Visual tiles with high-contrast bottom scrim captions.",
    bestFor: "Visual showcases and lookbooks",
  },
  {
    id: "split-spotlight",
    label: "Interactive spotlight",
    description: "Selectable index on the left paired with an interactive detail stage.",
    bestFor: "Deep-dive portfolio projects and key offerings",
  },
  {
    id: "logo-wall",
    label: "Companies & brand wall",
    description: "Minimalist brand/logo frames with sector, stage, and one-line summaries.",
    bestFor: "Venture funds, holding companies, and sponsors",
  },
  {
    id: "comparison-tiers",
    label: "Spec & offering cards",
    description: "Structured cards highlighting rates, featured deliverables, and action buttons.",
    bestFor: "Products, packages, and service tiers",
  },
  {
    id: "alternating-rows",
    label: "Alternating stories",
    description: "Left-right alternating case study stories with generous breathing room.",
    bestFor: "High-impact stories and flagship products",
  },
  {
    id: "timeline-milestones",
    label: "Milestone timeline",
    description: "Chronological spine layout highlighting years, releases, or stages.",
    bestFor: "Portfolio history, roadmaps, and achievements",
  },
];

export type ShowcasePresetId = "portfolio" | "products" | "services" | "companies";

export type ShowcaseItemInput = {
  title: string;
  category?: string;
  badge?: string;
  role?: string;
  price?: string;
  year?: string;
  text: string;
  details?: string;
  features?: string[];
  imageId?: string | null;
  buttonLabel?: string;
  buttonLink?: LinkTarget;
  highlighted?: boolean;
};

export type ShowcasePreset = {
  id: ShowcasePresetId;
  label: string;
  description: string;
  eyebrow: string;
  heading: string;
  subheading: string;
  defaultLayout: ShowcaseLayoutId;
  items: ShowcaseItemInput[];
};

export const SHOWCASE_PRESETS: ShowcasePreset[] = [
  {
    id: "portfolio",
    label: "Portfolio projects",
    description: "Showcase creative work, websites, or client case studies.",
    eyebrow: "Selected Work",
    heading: "Recent portfolio projects",
    subheading: "Architecture, brand systems, and digital flagship launches delivered for ambitious teams.",
    defaultLayout: "bento",
    items: [
      {
        title: "Kestrel Maritime Portal",
        category: "Web Platform",
        badge: "Featured",
        role: "Lead Design & Engineering",
        year: "2026",
        price: "+64% bookings",
        text: "End-to-end fleet reservation portal replacing legacy spreadsheets across 14 harbours.",
        details: "Delivered custom availability calendar, live vessel tracking embeds, and multilingual booking flows in 10 weeks.",
        features: ["Design system & UI", "Real-time berth availability", "Sub-second page loads"],
        imageId: "tpl-studio-1",
        buttonLabel: "View case study",
        buttonLink: { type: "anchor", anchor: "contact" },
        highlighted: true,
      },
      {
        title: "Solstice Roasters Rebrand",
        category: "Brand & Identity",
        role: "Identity & Packaging",
        year: "2025",
        price: "32 stockists",
        text: "Warm editorial packaging system and wholesale ordering site for a small-batch roastery.",
        details: "Unified retail bags, tasting cards, and recurring cafe wholesale portal.",
        features: ["Custom wordmark", "Print & tin system", "Wholesale catalogue"],
        imageId: "tpl-cafe-1",
        buttonLabel: "Explore project",
        buttonLink: { type: "anchor", anchor: "contact" },
      },
      {
        title: "Alder Architectural Pavilion",
        category: "Spatial Design",
        role: "Creative Direction",
        year: "2025",
        price: "AIA Shortlist",
        text: "Minimalist digital monograph and ticketing microsite for a timber waterfront exhibition.",
        details: "Crafted editorial long-form storytelling, architectural plates, and timed entry scheduler.",
        features: ["Editorial monograph", "Exhibition schedule", "Press kit archive"],
        imageId: "tpl-interior-1",
        buttonLabel: "Read story",
        buttonLink: { type: "anchor", anchor: "contact" },
      },
      {
        title: "PulseLab Clinical Intake",
        category: "Product UX",
        role: "Product Design",
        year: "2026",
        price: "4.9/5 CSAT",
        text: "Clear patient intake and lab report portal simplifying complex diagnostic results.",
        details: "Accessible typography hierarchy with plain-language guidance and zero-friction mobile check-in.",
        features: ["WCAG AA accessibility", "Mobile check-in", "Patient portal"],
        imageId: "tpl-saas-1",
        buttonLabel: "See details",
        buttonLink: { type: "anchor", anchor: "contact" },
      },
    ],
  },
  {
    id: "products",
    label: "Product catalog",
    description: "List physical goods, digital products, or hardware specs in cards.",
    eyebrow: "Catalog",
    heading: "Featured products & editions",
    subheading: "Thoughtfully engineered releases ready for studio, retail, or enterprise deployment.",
    defaultLayout: "cards-grid",
    items: [
      {
        title: "Fieldnote Desk Lamp",
        category: "Lighting",
        badge: "Best seller",
        role: "Anodized aluminum",
        price: "$240",
        text: "Warm 2700K directional brass & aluminum desk lamp with stepless tactile dimmer.",
        details: "Machined in small batches with replaceable high-CRI LED core and braided linen cord.",
        features: ["CRI 97+ warm glow", "Solid machined brass dial", "5-year studio warranty"],
        imageId: "tpl-store-1",
        buttonLabel: "Order edition",
        buttonLink: { type: "anchor", anchor: "contact" },
        highlighted: true,
      },
      {
        title: "Mono Drafting Tray",
        category: "Workspace",
        role: "Matte ceramic & cork",
        price: "$68",
        text: "Modular desk organizer keeping pens, cables, and field notebooks neatly anchored.",
        details: "Weighted ceramic base wrapped in sustainable cork footpad.",
        features: ["Weighted non-slip base", "Custom pen grooves", "Fits A5 notebooks"],
        imageId: "tpl-store-2",
        buttonLabel: "Inspect tray",
        buttonLink: { type: "anchor", anchor: "contact" },
      },
      {
        title: "Studio Acoustic Panels (Set of 4)",
        category: "Acoustics",
        badge: "New",
        role: "Recycled wool felt",
        price: "$390",
        text: "Modular wall tiles that soften room echo for call booths and listening rooms.",
        details: "Tool-free magnetic cleat mounting installs flush in under ten minutes.",
        features: ["NRC 0.85 sound absorption", "Zero-VOC merino blend", "Magnetic cleats included"],
        imageId: "tpl-interior-2",
        buttonLabel: "Configure set",
        buttonLink: { type: "anchor", anchor: "contact" },
      },
      {
        title: "Archive Canvas Weekender",
        category: "Carry",
        role: "Waxed cotton canvas",
        price: "$315",
        text: "Carry-on overnight bag with padded 16-inch sleeve and full-grain leather handles.",
        details: "Weather-resistant finish backed by solid brass hardware.",
        features: ["42L cabin-compliant size", "Padded laptop sleeve", "Lifetime seam repair"],
        imageId: "tpl-fashion-1",
        buttonLabel: "View specs",
        buttonLink: { type: "anchor", anchor: "contact" },
      },
    ],
  },
  {
    id: "services",
    label: "Services directory",
    description: "Present service offerings, deliverables, turnaround times, and pricing.",
    eyebrow: "Capabilities",
    heading: "Services & engagements",
    subheading: "Structured packages designed to move projects smoothly from discovery to launch.",
    defaultLayout: "comparison-tiers",
    items: [
      {
        title: "Brand Strategy Sprint",
        category: "Strategy",
        badge: "Popular",
        role: "2-week sprint",
        price: "$3,500",
        text: "Sharpen positioning, verbal voice, and visual direction before writing a single line of code.",
        details: "Includes stakeholder interviews, competitor teardown, messaging playbook, and identity moodboards.",
        features: ["Positioning workshop", "Messaging framework", "Visual direction deck"],
        buttonLabel: "Book sprint",
        buttonLink: { type: "anchor", anchor: "contact" },
        highlighted: true,
      },
      {
        title: "Flagship Website Build",
        category: "Design & Dev",
        role: "4–6 weeks",
        price: "$8,500",
        text: "Custom multi-page website engineered for editorial clarity, speed, and organic search.",
        details: "Covers copy polish, custom responsive layout system, SEO metadata, and team training.",
        features: ["Up to 10 bespoke pages", "Visual editor handoff", "Technical SEO setup"],
        buttonLabel: "Scope project",
        buttonLink: { type: "anchor", anchor: "contact" },
      },
      {
        title: "Quarterly Growth Retainer",
        category: "Ongoing Care",
        role: "Monthly partnership",
        price: "$2,200/mo",
        text: "Continuous landing page experiments, campaign graphics, and priority updates.",
        details: "Dedicated weekly design & engineering capacity with same-day Slack channel support.",
        features: ["2 new campaign pages/mo", "Performance & SEO audits", "48-hour SLA turnaround"],
        buttonLabel: "Request retainer",
        buttonLink: { type: "anchor", anchor: "contact" },
      },
    ],
  },
  {
    id: "companies",
    label: "Portfolio companies",
    description: "Display backed startups, venture investments, or holding-company brands.",
    eyebrow: "Portfolio Companies",
    heading: "Ventures we partner with",
    subheading: "Backing technical founders building climate infrastructure, industrial tools, and modern commerce.",
    defaultLayout: "logo-wall",
    items: [
      {
        title: "Northstar Grid",
        category: "Climate Tech",
        badge: "Series A",
        role: "Grid storage orchestration",
        year: "2024",
        price: "First check",
        text: "Autonomous battery dispatch software balancing renewable substations across Northern Europe.",
        details: "Led $4.2M seed round alongside municipal utility partners.",
        features: ["180+ MW dispatched", "24 utility operators", "Copenhagen & Munich"],
        buttonLabel: "Visit company",
        buttonLink: { type: "url", url: "https://example.com" },
        highlighted: true,
      },
      {
        title: "FoundryPay",
        category: "Fintech",
        badge: "Series B",
        role: "Supply-chain treasury",
        year: "2023",
        price: "Co-lead",
        text: "Instant invoice financing and multi-currency payables built for mid-market manufacturers.",
        details: "Processing $1.4B annualized cross-border supplier volume.",
        features: ["38 currencies", "ERP native sync", "London & Toronto"],
        buttonLabel: "Visit company",
        buttonLink: { type: "url", url: "https://example.com" },
      },
      {
        title: "Loomworks Robotics",
        category: "Deep Tech",
        badge: "Seed",
        role: "Vision-guided sorting",
        year: "2025",
        price: "Lead investor",
        text: "High-speed textile sorting robotics turning post-consumer garments back into virgin yarn.",
        details: "98.4% fiber classification accuracy at commercial mill throughput.",
        features: ["3 pilot mills live", "Patented hyperspectral scan", "Zurich"],
        buttonLabel: "Visit company",
        buttonLink: { type: "url", url: "https://example.com" },
      },
      {
        title: "Canopy Labs",
        category: "Developer Tools",
        badge: "Acquired",
        role: "Edge observability",
        year: "2022",
        price: "Exit 2025",
        text: "Low-overhead distributed tracing and alert routing for globally replicated databases.",
        details: "Acquired after scaling to 4,200 engineering teams worldwide.",
        features: ["12B daily spans", "OpenTelemetry native", "San Francisco"],
        buttonLabel: "Read case note",
        buttonLink: { type: "url", url: "https://example.com" },
      },
    ],
  },
];

export function isValidShowcaseLayout(value: unknown): value is ShowcaseLayoutId {
  return (
    typeof value === "string" &&
    (SHOWCASE_LAYOUT_IDS as readonly string[]).includes(value)
  );
}

export function normalizeShowcaseLayout(value: unknown): ShowcaseLayoutId {
  return isValidShowcaseLayout(value) ? value : "cards-grid";
}

export function getShowcasePreset(presetId: ShowcasePresetId): ShowcasePreset {
  return SHOWCASE_PRESETS.find((preset) => preset.id === presetId) ?? SHOWCASE_PRESETS[0]!;
}

export function showcaseInitials(rawTitle: string): string {
  const words = rawTitle
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "SC";
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return `${words[0]![0] ?? ""}${words[1]![0] ?? ""}`.toUpperCase();
}
