import {
  blockWithIdSchema,
  isPageContentV5,
  migrateContent,
  replaceNode,
  richTextFromPlain,
  richTextToPlain,
  validateContentV5,
  type ContentNode,
  type RichNode,
} from "@get-on/blocks";

export type PageRow = { id: string; blocks: unknown };
export type SlotRef = {
  id: string;
  pageId: string;
  blockId: string;
  path: Array<string | number>;
  maxLength: number;
  richDoc?: boolean;
};
export type TemplateSlot = { id: string; text: string };
export type TemplateFillPlan = {
  slots: TemplateSlot[];
  refs: Map<string, SlotRef>;
};

const SKIP_KEYS = new Set([
  "type",
  "id",
  "kind",
  "patternId",
  "doc",
  "rich",
  "sharedId",
  "imageId",
  "photoId",
  "posterId",
  "beforeId",
  "afterId",
  "fileId",
  "pageId",
  "url",
  "href",
  "link",
  "buttonLink",
  "button2Link",
  "secondaryLink",
  "primaryLink",
  "icon",
  "network",
  "platform",
  "layout",
  "tone",
  "design",
  "annualPrice",
  "preset",
  "aspect",
  "variant",
  "alignment",
  "columns",
  "align",
  "background",
  "size",
  "ratio",
  "style",
  "level",
  "variation",
  "source",
  "from",
  "to",
  "period",
  "color",
  "color2",
  "themeColor",
  "imagePosition",
  "imageStyle",
  "photoStyle",
  "orderMode",
  "phone",
  "email",
  "address",
  "whatsapp",
  "tags",
  "social",
  "socialLinks",
  "customHours",
  "hours",
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
  "value",
  "result",
  "badge",
  "price",
  "oldPrice",
  "rating",
  "openFirst",
  "leaders",
  "zoom",
  "rounded",
  "grayscale",
  "showCaptions",
  "showHours",
  "showMapLink",
  "showSocial",
  "showName",
  "showPhone",
  "phoneRequired",
  "compactDays",
  "hidden",
  "hideOn",
  "anchor",
]);

const MAX_BY_KEY: Record<string, number> = {
  eyebrow: 40,
  heading: 120,
  subheading: 300,
  text: 300,
  title: 80,
  name: 80,
  description: 200,
  intro: 300,
  question: 150,
  answer: 600,
  quote: 400,
  role: 60,
  bio: 160,
  caption: 100,
  label: 60,
  primaryLabel: 30,
  secondaryLabel: 30,
  buttonLabel: 30,
  button2Label: 30,
  submitLabel: 30,
  consentText: 160,
  note: 160,
  hoursNote: 300,
  linkLabel: 24,
  orderLabel: 24,
  fileLabel: 40,
  category: 30,
  doc: 1200,
};

const DEFAULT_MAX_SLOTS = 500;
const DEFAULT_MAX_TOTAL_CHARS = 100000;
export const DEFAULT_BATCH_MAX_SLOTS = 45;
export const DEFAULT_BATCH_MAX_CHARS = 12000;

function maxFor(key: string): number {
  return MAX_BY_KEY[key] ?? 300;
}

function isText(value: string, includeEmpty: boolean): boolean {
  const trimmed = value.trim();
  if (!trimmed) return includeEmpty;
  if (trimmed.length > 1200) return false;
  if (!/\p{L}/u.test(trimmed)) return false;
  if (trimmed.startsWith("{{")) return false;
  return true;
}

function walk(
  value: unknown,
  path: Array<string | number>,
  key: string,
  pageId: string,
  blockId: string,
  plan: TemplateFillPlan,
  total: { chars: number },
  includeEmpty: boolean,
  limits: { maxSlots: number; maxTotalChars: number },
): void {
  if (SKIP_KEYS.has(key)) return;
  if (typeof value === "string") {
    if (plan.slots.length >= limits.maxSlots) return;
    if (!isText(value, includeEmpty)) return;
    const text = value.trim();
    if (total.chars + text.length > limits.maxTotalChars) return;
    const id = `${blockId}:${path.join(".")}`;
    if (plan.refs.has(id)) return;
    plan.slots.push({ id, text });
    plan.refs.set(id, {
      id,
      pageId,
      blockId,
      path,
      maxLength: maxFor(key),
    });
    total.chars += text.length;
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) =>
      walk(item, [...path, index], key, pageId, blockId, plan, total, includeEmpty, limits),
    );
    return;
  }
  if (value && typeof value === "object") {
    for (const [childKey, child] of Object.entries(value)) {
      walk(child, [...path, childKey], childKey, pageId, blockId, plan, total, includeEmpty, limits);
    }
  }
}

function collectV5NodeSlots(
  node: ContentNode,
  pageId: string,
  plan: TemplateFillPlan,
  total: { chars: number },
  includeEmpty: boolean,
  limits: { maxSlots: number; maxTotalChars: number },
): void {
  if (
    node.hidden === true ||
    (typeof node.hidden === "object" && node.hidden !== null && node.hidden.all === true)
  ) {
    return;
  }
  if (node.id && node.type !== "page" && node.type !== "reference") {
    if (node.type === "richtext") {
      if (plan.slots.length < limits.maxSlots) {
        const plain = richTextToPlain(node.props?.doc as RichNode | undefined).trim();
        if (isText(plain, includeEmpty) && total.chars + plain.length <= limits.maxTotalChars) {
          const id = `${node.id}:props.doc`;
          if (!plan.refs.has(id)) {
            plan.slots.push({ id, text: plain });
            plan.refs.set(id, {
              id,
              pageId,
              blockId: node.id,
              path: ["props", "doc"],
              maxLength: maxFor("doc"),
              richDoc: true,
            });
            total.chars += plain.length;
          }
        }
      }
    } else if (node.props && typeof node.props === "object") {
      walk(
        node.props,
        ["props"],
        "props",
        pageId,
        node.id,
        plan,
        total,
        includeEmpty,
        limits,
      );
    }
  }
  for (const child of node.children ?? []) {
    collectV5NodeSlots(child, pageId, plan, total, includeEmpty, limits);
  }
}

export function collectTemplateSlots(
  pages: PageRow[],
  options: { includeEmpty?: boolean; maxSlots?: number; maxTotalChars?: number } = {},
): TemplateFillPlan {
  const plan: TemplateFillPlan = { slots: [], refs: new Map() };
  const total = { chars: 0 };
  const limits = {
    maxSlots: options.maxSlots ?? DEFAULT_MAX_SLOTS,
    maxTotalChars: options.maxTotalChars ?? DEFAULT_MAX_TOTAL_CHARS,
  };
  for (const page of pages) {
    if (isPageContentV5(page.blocks)) {
      collectV5NodeSlots(
        page.blocks.root,
        page.id,
        plan,
        total,
        options.includeEmpty === true,
        limits,
      );
      continue;
    }
    const content = migrateContent(page.blocks);
    for (const block of content.blocks) {
      const id =
        block && typeof block === "object" && typeof (block as { id?: unknown }).id === "string"
          ? (block as { id: string }).id
          : null;
      if (!id) continue;
      const props =
        block && typeof block === "object"
          ? (block as { props?: unknown }).props
          : null;
      walk(
        props,
        ["props"],
        "props",
        page.id,
        id,
        plan,
        total,
        options.includeEmpty === true,
        limits,
      );
    }
  }
  return plan;
}

export function batchTemplateSlots(
  slots: TemplateSlot[],
  options: {
    compact?: boolean;
    maxSlotsPerBatch?: number;
    maxCharsPerBatch?: number;
  } = {},
): TemplateSlot[][] {
  const maxSlots = Math.max(1, options.maxSlotsPerBatch ?? DEFAULT_BATCH_MAX_SLOTS);
  const maxChars = Math.max(500, options.maxCharsPerBatch ?? DEFAULT_BATCH_MAX_CHARS);
  const batches: TemplateSlot[][] = [];
  let current: TemplateSlot[] = [];
  let currentChars = 0;

  for (const slot of slots) {
    const prepared: TemplateSlot = options.compact
      ? { id: slot.id, text: slot.text.slice(0, 80) }
      : slot;
    const approxEntryChars = prepared.id.length + prepared.text.length + 16;
    if (
      current.length > 0 &&
      (current.length >= maxSlots || currentChars + approxEntryChars > maxChars)
    ) {
      batches.push(current);
      current = [];
      currentChars = 0;
    }
    current.push(prepared);
    currentChars += approxEntryChars;
  }
  if (current.length > 0) {
    batches.push(current);
  }
  return batches;
}

function setAtPath(
  root: Record<string, unknown>,
  path: Array<string | number>,
  value: string,
): void {
  let current: unknown = root;
  for (let index = 0; index < path.length - 1; index += 1) {
    if (!current || typeof current !== "object") return;
    current = (current as Record<string | number, unknown>)[path[index]!];
  }
  if (!current || typeof current !== "object") return;
  (current as Record<string | number, unknown>)[path[path.length - 1]!] = value;
}

export function applyTemplateSlots(
  pages: PageRow[],
  plan: TemplateFillPlan,
  replacements: Map<string, string>,
): { pages: Array<{ id: string; blocks: unknown; changed: number }>; changed: number } {
  const byPage = new Map<string, Array<{ ref: SlotRef; text: string }>>();
  for (const [id, text] of replacements) {
    const ref = plan.refs.get(id);
    if (!ref) continue;
    const list = byPage.get(ref.pageId) ?? [];
    list.push({ ref, text });
    byPage.set(ref.pageId, list);
  }

  let changed = 0;
  const updated = pages.map((page) => {
    const items = byPage.get(page.id) ?? [];

    if (isPageContentV5(page.blocks)) {
      if (items.length === 0) {
        return { id: page.id, blocks: page.blocks, changed: 0 };
      }
      const itemsByNode = new Map<string, Array<{ ref: SlotRef; text: string }>>();
      for (const item of items) {
        const list = itemsByNode.get(item.ref.blockId) ?? [];
        list.push(item);
        itemsByNode.set(item.ref.blockId, list);
      }
      let nextRoot: ContentNode = structuredClone(page.blocks.root);
      let pageChanged = 0;
      for (const [nodeId, nodeItems] of itemsByNode) {
        nextRoot = replaceNode(nextRoot, nodeId, (node) => {
          const clone = structuredClone(node) as ContentNode & Record<string, unknown>;
          for (const item of nodeItems) {
            const value = item.text.trim().slice(0, item.ref.maxLength);
            if (!value) continue;
            if (item.ref.richDoc) {
              clone.props = { ...(clone.props ?? {}), doc: richTextFromPlain(value) };
            } else {
              setAtPath(clone, item.ref.path, value);
              if (
                (clone.type === "heading" || clone.type === "text") &&
                item.ref.path.length === 2 &&
                item.ref.path[0] === "props" &&
                item.ref.path[1] === "text" &&
                clone.props?.rich
              ) {
                clone.props.rich = richTextFromPlain(value);
              }
            }
          }
          return clone;
        });
        pageChanged += nodeItems.length;
      }
      const candidate = { ...page.blocks, root: nextRoot };
      const validated = validateContentV5(candidate);
      if (!validated.ok) {
        return { id: page.id, blocks: page.blocks, changed: 0 };
      }
      changed += pageChanged;
      return { id: page.id, blocks: candidate, changed: pageChanged };
    }

    const content = migrateContent(page.blocks);
    if (items.length === 0) {
      return { id: page.id, blocks: content.blocks, changed: 0 };
    }
    let pageChanged = 0;
    const blocks = content.blocks.map((block) => {
      const blockId =
        block && typeof block === "object" && typeof (block as { id?: unknown }).id === "string"
          ? (block as { id: string }).id
          : null;
      const blockItems = blockId ? items.filter((item) => item.ref.blockId === blockId) : [];
      if (!blockId || blockItems.length === 0) return block;
      const clone = JSON.parse(JSON.stringify(block)) as Record<string, unknown>;
      for (const item of blockItems) {
        const value = item.text.trim().slice(0, item.ref.maxLength);
        if (value) setAtPath(clone, item.ref.path, value);
      }
      const parsed = blockWithIdSchema.safeParse(clone);
      if (!parsed.success) return block;
      pageChanged += blockItems.length;
      return parsed.data;
    });
    changed += pageChanged;
    return { id: page.id, blocks, changed: pageChanged };
  });

  return { pages: updated, changed };
}
