"use client";

import { castDraft, produce } from "immer";
import { create } from "zustand";
import { useShallow } from "zustand/react/shallow";
import {
  acceptsChild,
  cloneNode,
  collectPageDiagnostics,
  compileStyles,
  createNode,
  customCodeLimits,
  defaultSmartProps,
  isContainerType,
  validateContentV5,
  type ContentNode,
  type Declarations,
  type NodeType,
  type PageContentV5,
  type PageDiagnostic,
  type StyleSet,
} from "@get-on/blocks";
import { nodeTypeLabel } from "./registry";

export { useShallow };

export type Device = "computer" | "tablet" | "phone";
export type StateKey = keyof StyleSet;
export type SaveState = "saved" | "unsaved" | "saving" | "offline" | "error";
export type EditorMode = "edit" | "preview";
export type LeftTab = "add" | "patterns" | "layers";
export type Zoom = "fit" | number;

export type SelectedPart = {
  nodeId: string;
  partKey: string;
  fieldKey?: string;
  itemIndex?: number;
  tabIndex?: number;
};

export type TreeIndex = {
  nodesById: Map<string, ContentNode>;
  parentById: Map<string, { parentId: string; index: number }>;
  childIdsById: Map<string, string[]>;
  nodeCount: number;
};

const EMPTY_IDS: string[] = [];
const CHILD_IDS_CACHE = new WeakMap<ContentNode[], string[]>();
const TREE_INDEX_CACHE = new WeakMap<ContentNode, TreeIndex>();

function getStableChildIds(children?: ContentNode[]): string[] {
  if (!children || children.length === 0) return EMPTY_IDS;
  let cached = CHILD_IDS_CACHE.get(children);
  if (!cached) {
    cached = children.map((child) => child.id);
    CHILD_IDS_CACHE.set(children, cached);
  }
  return cached;
}

export function buildTreeIndex(root: ContentNode): TreeIndex {
  const nodesById = new Map<string, ContentNode>();
  const parentById = new Map<string, { parentId: string; index: number }>();
  const childIdsById = new Map<string, string[]>();

  function visit(node: ContentNode) {
    nodesById.set(node.id, node);
    const children = node.children;
    childIdsById.set(node.id, getStableChildIds(children));
    if (children) {
      for (let i = 0; i < children.length; i += 1) {
        const child = children[i]!;
        parentById.set(child.id, { parentId: node.id, index: i });
        visit(child);
      }
    }
  }

  visit(root);
  return {
    nodesById,
    parentById,
    childIdsById,
    nodeCount: nodesById.size,
  };
}

export function getTreeIndex(root: ContentNode): TreeIndex {
  let cached = TREE_INDEX_CACHE.get(root);
  if (!cached) {
    cached = buildTreeIndex(root);
    TREE_INDEX_CACHE.set(root, cached);
  }
  return cached;
}

function findPathIndices(index: TreeIndex, id: string): number[] | null {
  if (!index.nodesById.has(id)) return null;
  const path: number[] = [];
  let cursor = id;
  while (true) {
    const parentInfo = index.parentById.get(cursor);
    if (!parentInfo) break;
    path.push(parentInfo.index);
    cursor = parentInfo.parentId;
  }
  path.reverse();
  return path;
}

function getDraftAtPath(draftRoot: ContentNode, path: number[]): ContentNode | null {
  let current: ContentNode = draftRoot;
  for (const idx of path) {
    const next = current.children?.[idx];
    if (!next) return null;
    current = next;
  }
  return current;
}

function replaceAtPathWithImmer(
  root: ContentNode,
  index: TreeIndex,
  id: string,
  updater: (node: ContentNode) => ContentNode,
): ContentNode {
  if (id === root.id) {
    return updater(root);
  }
  const path = findPathIndices(index, id);
  if (!path || path.length === 0) return root;
  const existing = index.nodesById.get(id);
  if (!existing) return root;
  const replacement = updater(existing);
  if (replacement === existing) return root;

  const parentPath = path.slice(0, -1);
  const childIdx = path[path.length - 1]!;
  return produce(root, (draftRoot) => {
    const parent = getDraftAtPath(draftRoot, parentPath);
    if (parent?.children) {
      parent.children[childIdx] = castDraft(replacement);
    }
  });
}

function insertAtPathWithImmer(
  root: ContentNode,
  index: TreeIndex,
  parentId: string,
  node: ContentNode,
  insertIndex?: number,
): ContentNode {
  const path = findPathIndices(index, parentId);
  if (!path) return root;
  return produce(root, (draftRoot) => {
    const parent = getDraftAtPath(draftRoot, path);
    if (!parent) return;
    if (!parent.children) parent.children = [];
    const pos =
      typeof insertIndex === "number"
        ? Math.max(0, Math.min(parent.children.length, insertIndex))
        : parent.children.length;
    parent.children.splice(pos, 0, castDraft(node));
  });
}

function removeAtPathWithImmer(root: ContentNode, index: TreeIndex, id: string): ContentNode {
  if (id === root.id) return root;
  const parentInfo = index.parentById.get(id);
  if (!parentInfo) return root;
  const parentPath = findPathIndices(index, parentInfo.parentId);
  if (!parentPath) return root;
  return produce(root, (draftRoot) => {
    const parent = getDraftAtPath(draftRoot, parentPath);
    if (!parent?.children) return;
    parent.children.splice(parentInfo.index, 1);
  });
}

function isDescendant(index: TreeIndex, ancestorId: string, candidateId: string): boolean {
  let cursor: string | undefined = candidateId;
  while (cursor) {
    if (cursor === ancestorId) return true;
    cursor = index.parentById.get(cursor)?.parentId;
  }
  return false;
}

const COMPILED_STYLE_CACHE = new WeakMap<ContentNode, Map<string, ReturnType<typeof compileStyles>>>();

export function selectCompiledStyles(
  root: ContentNode,
  customCss?: string,
): ReturnType<typeof compileStyles> {
  const key = customCss ?? "";
  let byCss = COMPILED_STYLE_CACHE.get(root);
  if (!byCss) {
    byCss = new Map();
    COMPILED_STYLE_CACHE.set(root, byCss);
  }
  let cached = byCss.get(key);
  if (!cached) {
    cached = compileStyles(root, { customCss });
    byCss.set(key, cached);
  }
  return cached;
}

const DIAGNOSTICS_CACHE = new WeakMap<ContentNode, Map<string, PageDiagnostic[]>>();

export function selectPageDiagnostics(
  content: PageContentV5,
  isHome: boolean,
): PageDiagnostic[] {
  const key = `${content.css ?? ""}::${isHome ? "1" : "0"}`;
  let byKey = DIAGNOSTICS_CACHE.get(content.root);
  if (!byKey) {
    byKey = new Map();
    DIAGNOSTICS_CACHE.set(content.root, byKey);
  }
  let cached = byKey.get(key);
  if (!cached) {
    cached = collectPageDiagnostics(content, { isHome });
    byKey.set(key, cached);
  }
  return cached;
}

export function smartNodeToContainerTree(node: ContentNode): ContentNode | null {
  if (node.type !== "smart") return null;
  const props = node.props ?? {};
  const kind = String(props.kind ?? "");
  if (kind === "contact-form" || kind === "subscribe-form" || kind === "newsletter") {
    return null;
  }

  const children: ContentNode[] = [];
  if (typeof props.eyebrow === "string" && props.eyebrow.trim()) {
    const eyebrowNode = createNode("text", { text: props.eyebrow.trim() });
    eyebrowNode.styles = {
      base: {
        "font-size": "0.8125rem",
        "font-weight": "700",
        "text-transform": "uppercase",
        "letter-spacing": "0.06em",
        color: "{primary}",
      },
    };
    children.push(eyebrowNode);
  }

  if (typeof props.heading === "string" && props.heading.trim()) {
    children.push(
      createNode("heading", {
        text: props.heading.trim(),
        level: kind === "hero" ? 1 : 2,
      }),
    );
  }

  if (typeof props.subheading === "string" && props.subheading.trim()) {
    children.push(createNode("text", { text: props.subheading.trim() }));
  }

  if (typeof props.text === "string" && props.text.trim()) {
    children.push(createNode("text", { text: props.text.trim() }));
  }

  if (typeof props.imageId === "string" && props.imageId.trim()) {
    children.push(
      createNode("image", {
        imageId: props.imageId.trim(),
        alt: String(props.heading ?? "Picture"),
      }),
    );
  }

  const hasBtn1 = typeof props.buttonLabel === "string" && props.buttonLabel.trim().length > 0;
  const hasBtn2 = typeof props.button2Label === "string" && props.button2Label.trim().length > 0;
  if (hasBtn1 || hasBtn2) {
    const btnRow = createNode("stack");
    btnRow.styles = {
      base: {
        display: "flex",
        "flex-wrap": "wrap",
        gap: "12px",
        "margin-top": "12px",
      },
    };
    if (hasBtn1) {
      btnRow.children!.push(
        createNode("button", {
          label: String(props.buttonLabel).trim(),
          link: props.buttonLink ?? { type: "none" },
          style: "solid",
        }),
      );
    }
    if (hasBtn2) {
      btnRow.children!.push(
        createNode("button", {
          label: String(props.button2Label).trim(),
          link: props.button2Link ?? { type: "none" },
          style: "outline",
        }),
      );
    }
    children.push(btnRow);
  }

  const rawItems = Array.isArray(props.items)
    ? (props.items as Array<Record<string, unknown>>)
    : [];

  if (kind === "faq" && rawItems.length > 0) {
    const accordion = createNode("accordion");
    accordion.children = rawItems.map((item, idx) =>
      createNode("accordion-item", {
        title: String(item.question ?? item.title ?? item.name ?? `Question ${idx + 1}`),
        text: String(item.answer ?? item.text ?? ""),
        open: idx === 0,
      }),
    );
    children.push(accordion);
  } else if (rawItems.length > 0) {
    const grid = createNode("grid");
    grid.styles = {
      base: {
        display: "grid",
        "grid-template-columns": "repeat(auto-fit, minmax(220px, 1fr))",
        gap: "20px",
        "margin-top": "20px",
      },
    };
    grid.children = rawItems.map((item) => {
      const card = createNode("container");
      card.styles = {
        base: {
          padding: "20px",
          "border-radius": "12px",
          "border-style": "solid",
          "border-width": "1px",
          "border-color": "{border}",
          "background-color": item.highlighted ? "{soft}" : "{bg}",
        },
      };
      const cardChildren: ContentNode[] = [];
      const imgId = item.imageId ?? item.photoId;
      if (typeof imgId === "string" && imgId.trim()) {
        cardChildren.push(
          createNode("image", {
            imageId: imgId.trim(),
            alt: String(item.alt ?? item.title ?? item.name ?? ""),
          }),
        );
      }
      if (typeof item.value === "string" && item.value.trim()) {
        const val = createNode("heading", { text: item.value.trim(), level: 3 });
        val.styles = { base: { color: "{primary}" } };
        cardChildren.push(val);
      }
      const cardTitle = item.title ?? item.name ?? item.question;
      if (typeof cardTitle === "string" && cardTitle.trim()) {
        cardChildren.push(createNode("heading", { text: cardTitle.trim(), level: 3 }));
      }
      if (typeof item.price === "string" && item.price.trim()) {
        const priceNode = createNode("text", { text: item.price.trim() });
        priceNode.styles = { base: { "font-weight": "700", color: "{primary}" } };
        cardChildren.push(priceNode);
      }
      if (typeof item.role === "string" && item.role.trim()) {
        cardChildren.push(createNode("text", { text: item.role.trim() }));
      }
      if (typeof item.year === "string" && item.year.trim()) {
        cardChildren.push(createNode("text", { text: item.year.trim() }));
      }
      const copy = item.text ?? item.description ?? item.quote ?? item.answer;
      if (typeof copy === "string" && copy.trim()) {
        cardChildren.push(createNode("text", { text: copy.trim() }));
      }
      if (typeof item.details === "string" && item.details.trim()) {
        cardChildren.push(createNode("text", { text: item.details.trim() }));
      }
      if (typeof item.author === "string" && item.author.trim()) {
        cardChildren.push(createNode("text", { text: `— ${item.author.trim()}` }));
      }
      if (Array.isArray(item.features) && item.features.length > 0) {
        cardChildren.push(
          createNode("list", {
            items: item.features.map((f) => String(f)).filter(Boolean),
          }),
        );
      }
      if (typeof item.buttonLabel === "string" && item.buttonLabel.trim()) {
        cardChildren.push(
          createNode("button", {
            label: item.buttonLabel.trim(),
            link: item.buttonLink ?? { type: "none" },
          }),
        );
      }
      card.children = cardChildren;
      return card;
    });
    children.push(grid);
  }

  const container = createNode("container");
  container.children = children;

  const section: ContentNode = {
    id: node.id,
    type: "section",
    props: { name: nodeTypeLabel("smart", props) },
    styles: node.styles ? structuredClone(node.styles) : undefined,
    classes: node.classes ? [...node.classes] : undefined,
    attrs: node.attrs ? { ...node.attrs } : undefined,
    locked: node.locked,
    hidden: node.hidden,
    note: node.note,
    children: [container],
  };

  const valid = validateContentV5({
    schemaVersion: 5,
    root: { id: "page", type: "page", props: {}, children: [section] },
  });
  if (!valid.ok) return null;
  return section;
}

function subtreeSize(node: ContentNode): number {
  let total = 1;
  for (const child of node.children ?? []) {
    total += subtreeSize(child);
  }
  return total;
}

type CommitOptions = { history?: boolean; group?: string };

type EditorState = {
  content: PageContentV5;
  savedContent: PageContentV5;
  selectedId: string | null;
  selectedPart: SelectedPart | null;
  hoveredId: string | null;
  draggingId: string | null;
  editingId: string | null;
  device: Device;
  stateKey: StateKey;
  width: number;
  zoom: Zoom;
  mode: EditorMode;
  leftTab: LeftTab;
  leftOpen: boolean;
  rightOpen: boolean;
  saveState: SaveState;
  revision: number;
  past: PageContentV5[];
  future: PageContentV5[];
  lastError: string | null;
  setContent: (next: PageContentV5, options?: CommitOptions) => void;
  updateNode: (id: string, patch: Partial<ContentNode>, options?: CommitOptions) => void;
  updateProps: (id: string, props: Record<string, unknown>, options?: CommitOptions) => void;
  updateStyles: (id: string, device: StateKey, prop: string, value: string | null, options?: CommitOptions) => void;
  insert: (type: NodeType, props?: Record<string, unknown>) => string | null;
  insertSmart: (kind: string) => string | null;
  insertNodeAt: (node: ContentNode, parentId?: string, index?: number) => string | null;
  insertNodesAt: (nodes: ContentNode[]) => string | null;
  unpackSmartSection: (id: string) => boolean;
  remove: (id: string) => void;
  duplicate: (id: string) => void;
  move: (id: string, parentId: string, index?: number) => void;
  moveSibling: (id: string, direction: -1 | 1) => void;
  select: (id: string | null) => void;
  selectPart: (
    nodeId: string,
    partKey: string,
    fieldKey?: string,
    itemIndex?: number,
    tabIndex?: number,
  ) => void;
  hover: (id: string | null) => void;
  setDragging: (id: string | null) => void;
  setEditing: (id: string | null) => void;
  setDevice: (device: Device) => void;
  setWidth: (width: number) => void;
  setZoom: (zoom: Zoom) => void;
  setMode: (mode: EditorMode) => void;
  setLeftTab: (tab: LeftTab) => void;
  toggleLeft: (open?: boolean) => void;
  toggleRight: (open?: boolean) => void;
  setStateKey: (key: StateKey) => void;
  undo: () => void;
  redo: () => void;
  setSaveState: (state: SaveState, error?: string | null) => void;
  clearError: () => void;
  markSaved: (content: PageContentV5, revision: number) => void;
  nodeCount: () => number;
};

function clearEmpty(value: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!value) return undefined;
  const entries = Object.entries(value).filter(([, item]) => item !== undefined && item !== null && item !== "");
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

function targetFor(
  root: ContentNode,
  index: TreeIndex,
  selectedId: string | null,
  type: NodeType,
): { parentId: string; index?: number } {
  if (type === "section" || type === "smart") return { parentId: root.id };
  if (selectedId) {
    const selected = index.nodesById.get(selectedId);
    if (
      selected &&
      isContainerType(selected.type) &&
      selected.type !== "page" &&
      (selected.children?.length ?? 0) === 0
    ) {
      const candidate = createNode(type);
      if (acceptsChild(selected, candidate)) return { parentId: selected.id };
    }
    const parentInfo = index.parentById.get(selectedId);
    if (parentInfo) return { parentId: parentInfo.parentId, index: parentInfo.index + 1 };
  }
  return { parentId: root.id };
}

let lastGroup = "";
let lastGroupAt = 0;

export const useEditorStore = create<EditorState>()((set, get) => {
  function commit(next: PageContentV5, options: CommitOptions = {}) {
    const state = get();
    if (next === state.content) return;
    getTreeIndex(next.root);
    const history = options.history !== false;
    const now = Date.now();
    const merge = history && options.group != null && options.group === lastGroup && now - lastGroupAt < 800;
    lastGroup = options.group ?? "";
    lastGroupAt = now;
    set({
      content: next,
      past: history && !merge ? [...state.past, state.content].slice(-100) : state.past,
      future: history ? [] : state.future,
      saveState: "unsaved",
      lastError: null,
    });
  }

  function mutate(id: string, fn: (node: ContentNode) => ContentNode, options?: CommitOptions) {
    const state = get();
    const index = getTreeIndex(state.content.root);
    if (!index.nodesById.has(id)) return;
    const nextRoot = replaceAtPathWithImmer(state.content.root, index, id, fn);
    if (nextRoot === state.content.root) return;
    commit({ ...state.content, root: nextRoot }, options);
  }

  return {
    content: { schemaVersion: 5, root: { id: "page", type: "page", props: {}, children: [] } },
    savedContent: { schemaVersion: 5, root: { id: "page", type: "page", props: {}, children: [] } },
    selectedId: "page",
    selectedPart: null,
    hoveredId: null,
    draggingId: null,
    editingId: null,
    device: "computer",
    stateKey: "base",
    width: 1280,
    zoom: "fit",
    mode: "edit",
    leftTab: "add",
    leftOpen: true,
    rightOpen: true,
    saveState: "saved",
    revision: 0,
    past: [],
    future: [],
    lastError: null,

    setContent: (next, options) => commit(next, options),

    updateNode: (id, patch, options) => mutate(id, (node) => ({ ...node, ...patch }), options),

    updateProps: (id, props, options) =>
      mutate(id, (node) => ({ ...node, props: { ...(node.props ?? {}), ...props } }), options),

    updateStyles: (id, device, prop, value, options) =>
      mutate(
        id,
        (node) => {
          const styles: StyleSet = { ...(node.styles ?? {}) };
          const declarations: Declarations = { ...(styles[device] ?? {}) };
          if (value === null || value === "") delete declarations[prop];
          else declarations[prop] = value;
          const clean = clearEmpty(declarations) as Declarations | undefined;
          if (clean) styles[device] = clean;
          else delete styles[device];
          return { ...node, styles: clearEmpty(styles) as StyleSet | undefined };
        },
        options ?? { group: `style:${id}:${device}:${prop}` },
      ),

    insert: (type, props) => {
      const node = createNode(type, props);
      if (type === "section" && !node.props?.name) node.props = { ...node.props, name: "Section" };
      if (type === "columns") {
        const currentCount = getTreeIndex(get().content.root).nodeCount;
        const maxNodes = customCodeLimits.maxNodes;
        if (currentCount + 5 <= maxNodes) {
          const col1 = createNode("column");
          col1.children = [createNode("text", { text: "Left column — click to edit." })];
          const col2 = createNode("column");
          col2.children = [createNode("text", { text: "Right column — click to edit." })];
          node.children = [col1, col2];
        } else if (currentCount + 3 <= maxNodes) {
          node.children = [createNode("column"), createNode("column")];
        }
      }
      return get().insertNodeAt(node);
    },

    insertSmart: (kind) => {
      const node = createNode("smart", defaultSmartProps(kind));
      return get().insertNodeAt(node);
    },

    insertNodeAt: (node, parentId, index) => {
      const state = get();
      const maxNodes = customCodeLimits.maxNodes;
      const treeIndex = getTreeIndex(state.content.root);
      if (treeIndex.nodeCount + subtreeSize(node) > maxNodes) {
        set({ lastError: `Page limit reached (${maxNodes} elements). Delete unused elements before adding more.` });
        return null;
      }
      const target = parentId ? { parentId, index } : targetFor(state.content.root, treeIndex, state.selectedId, node.type);
      const parent = treeIndex.nodesById.get(target.parentId);
      if (!parent || !acceptsChild(parent, node)) {
        set({ lastError: "That element cannot be placed inside the selected container." });
        return null;
      }
      const root = insertAtPathWithImmer(state.content.root, treeIndex, target.parentId, node, target.index);
      commit({ ...state.content, root });
      set({ selectedId: node.id, selectedPart: null });
      return node.id;
    },

    insertNodesAt: (nodes) => {
      if (nodes.length === 0) return null;
      const state = get();
      const maxNodes = customCodeLimits.maxNodes;
      const incoming = nodes.reduce((sum, item) => sum + subtreeSize(item), 0);
      const treeIndex = getTreeIndex(state.content.root);
      if (treeIndex.nodeCount + incoming > maxNodes) {
        set({ lastError: `Adding this pattern would exceed the ${maxNodes}-element limit per page.` });
        return null;
      }
      const target = targetFor(state.content.root, treeIndex, state.selectedId, nodes[0]!.type);
      const parent = treeIndex.nodesById.get(target.parentId);
      if (!parent) return null;
      let root = state.content.root;
      let idx = target.index;
      for (const node of nodes) {
        const latestIndex = getTreeIndex(root);
        const latestParent = latestIndex.nodesById.get(target.parentId) ?? parent;
        if (!acceptsChild(latestParent, node)) {
          set({ lastError: "These elements cannot be placed inside the selected container." });
          return null;
        }
        root = insertAtPathWithImmer(root, latestIndex, target.parentId, node, idx);
        if (idx != null) idx += 1;
      }
      commit({ ...state.content, root });
      set({ selectedId: nodes[nodes.length - 1]!.id, selectedPart: null });
      return nodes[nodes.length - 1]!.id;
    },

    unpackSmartSection: (id) => {
      const state = get();
      const treeIndex = getTreeIndex(state.content.root);
      const existing = treeIndex.nodesById.get(id);
      if (!existing || existing.type !== "smart") return false;
      if (existing.locked) {
        set({ lastError: "Unlock this section in More settings before breaking it into blocks." });
        return false;
      }
      const converted = smartNodeToContainerTree(existing);
      if (!converted) {
        set({ lastError: "This interactive form section stays grouped so submissions keep working." });
        return false;
      }
      const nextCount = treeIndex.nodeCount - 1 + subtreeSize(converted);
      const maxNodes = customCodeLimits.maxNodes;
      if (nextCount > maxNodes) {
        set({ lastError: `Breaking this section apart would exceed the ${maxNodes}-element page limit.` });
        return false;
      }
      const root = replaceAtPathWithImmer(state.content.root, treeIndex, id, () => converted);
      commit({ ...state.content, root });
      set({ selectedId: converted.id, selectedPart: null });
      return true;
    },

    remove: (id) => {
      const state = get();
      if (id === state.content.root.id) return;
      const treeIndex = getTreeIndex(state.content.root);
      const node = treeIndex.nodesById.get(id);
      if (!node) return;
      if (node.locked) {
        set({ lastError: "Unlock this element in More settings before deleting it." });
        return;
      }
      const root = removeAtPathWithImmer(state.content.root, treeIndex, id);
      commit({ ...state.content, root });
      set({
        selectedId: state.selectedId === id ? root.id : state.selectedId,
        selectedPart: state.selectedPart?.nodeId === id ? null : state.selectedPart,
      });
    },

    duplicate: (id) => {
      const state = get();
      const treeIndex = getTreeIndex(state.content.root);
      const node = treeIndex.nodesById.get(id);
      if (!node || id === state.content.root.id) return;
      const maxNodes = customCodeLimits.maxNodes;
      if (treeIndex.nodeCount + subtreeSize(node) > maxNodes) {
        set({ lastError: `Cannot duplicate: page is at the ${maxNodes}-element limit.` });
        return;
      }
      const parentInfo = treeIndex.parentById.get(id);
      if (!parentInfo) return;
      const copy = cloneNode(node);
      const root = insertAtPathWithImmer(state.content.root, treeIndex, parentInfo.parentId, copy, parentInfo.index + 1);
      commit({ ...state.content, root });
      set({ selectedId: copy.id, selectedPart: null });
    },

    move: (id, parentId, index) => {
      const state = get();
      const treeIndex = getTreeIndex(state.content.root);
      if (id === state.content.root.id || id === parentId) return;
      const existing = treeIndex.nodesById.get(id);
      if (!existing) return;
      if (existing.locked) {
        set({ lastError: "Unlock this element in More settings before moving it." });
        return;
      }
      const targetParent = treeIndex.nodesById.get(parentId);
      if (!targetParent || !acceptsChild(targetParent, existing)) {
        set({ lastError: "That element cannot be moved into the target container." });
        return;
      }
      if (isDescendant(treeIndex, id, parentId)) return;

      const fromParent = treeIndex.parentById.get(id);
      if (!fromParent) return;

      const nextRoot = produce(state.content.root, (draftRoot) => {
        const srcPath = findPathIndices(treeIndex, fromParent.parentId);
        const dstPath = findPathIndices(treeIndex, parentId);
        if (!srcPath || !dstPath) return;
        const srcParent = getDraftAtPath(draftRoot, srcPath);
        const dstParent = getDraftAtPath(draftRoot, dstPath);
        if (!srcParent?.children || !dstParent) return;
        const [moved] = srcParent.children.splice(fromParent.index, 1);
        if (!moved) return;
        if (!dstParent.children) dstParent.children = [];
        const rawPos = typeof index === "number" ? index : dstParent.children.length;
        const pos = Math.max(0, Math.min(dstParent.children.length, rawPos));
        dstParent.children.splice(pos, 0, moved);
      });

      if (nextRoot === state.content.root) return;
      commit({ ...state.content, root: nextRoot });
    },

    moveSibling: (id, direction) => {
      const state = get();
      const treeIndex = getTreeIndex(state.content.root);
      const found = treeIndex.parentById.get(id);
      if (!found) return;
      const parent = treeIndex.nodesById.get(found.parentId);
      const siblings = parent?.children ?? [];
      const current = siblings[found.index];
      if (!current) return;
      if (current.locked) {
        set({ lastError: "Unlock this element in More settings before moving it." });
        return;
      }
      const nextIndex = found.index + direction;
      if (nextIndex < 0 || nextIndex >= siblings.length) return;
      const parentPath = findPathIndices(treeIndex, found.parentId);
      if (!parentPath) return;
      const nextRoot = produce(state.content.root, (draftRoot) => {
        const draftParent = getDraftAtPath(draftRoot, parentPath);
        if (!draftParent?.children) return;
        const [item] = draftParent.children.splice(found.index, 1);
        if (item) draftParent.children.splice(nextIndex, 0, item);
      });
      commit({ ...state.content, root: nextRoot });
    },

    select: (id) => set({ selectedId: id, selectedPart: null, editingId: null }),

    selectPart: (nodeId, partKey, fieldKey, itemIndex, tabIndex) =>
      set({
        selectedId: nodeId,
        selectedPart: { nodeId, partKey, fieldKey, itemIndex, tabIndex },
        editingId: null,
        rightOpen: true,
      }),

    hover: (id) => set({ hoveredId: id }),
    setDragging: (id) => set({ draggingId: id }),
    setEditing: (id) => set({ editingId: id }),
    setDevice: (device) =>
      set({ device, width: device === "phone" ? 390 : device === "tablet" ? 768 : 1280 }),
    setWidth: (width) => set({ width: Math.max(320, Math.min(1920, width)) }),
    setZoom: (zoom) => set({ zoom }),
    setMode: (mode) => set({ mode, editingId: null }),
    setLeftTab: (leftTab) => set({ leftTab, leftOpen: true }),
    toggleLeft: (open) => set((state) => ({ leftOpen: open ?? !state.leftOpen })),
    toggleRight: (open) => set((state) => ({ rightOpen: open ?? !state.rightOpen })),
    setStateKey: (stateKey) => set({ stateKey }),

    undo: () => {
      const state = get();
      const previous = state.past[state.past.length - 1];
      if (!previous) return;
      getTreeIndex(previous.root);
      set({
        content: previous,
        past: state.past.slice(0, -1),
        future: [state.content, ...state.future].slice(0, 100),
        saveState: "unsaved",
        lastError: null,
        selectedPart: null,
      });
    },

    redo: () => {
      const state = get();
      const next = state.future[0];
      if (!next) return;
      getTreeIndex(next.root);
      set({
        content: next,
        past: [...state.past, state.content].slice(-100),
        future: state.future.slice(1),
        saveState: "unsaved",
        lastError: null,
        selectedPart: null,
      });
    },

    setSaveState: (saveState, lastError = null) => set({ saveState, lastError }),
    clearError: () => set({ lastError: null }),
    markSaved: (content, revision) => set({ savedContent: content, revision, saveState: "saved", lastError: null }),
    nodeCount: () => getTreeIndex(get().content.root).nodeCount,
  };
});

export function useNodeById(id: string | null): ContentNode | null {
  return useEditorStore((state) => (id ? getTreeIndex(state.content.root).nodesById.get(id) ?? null : null));
}

export function useNodeChildrenIds(parentId: string | null): string[] {
  return useEditorStore(
    useShallow((state) =>
      parentId ? getTreeIndex(state.content.root).childIdsById.get(parentId) ?? EMPTY_IDS : EMPTY_IDS,
    ),
  );
}

export function useParentId(id: string | null): string | null {
  return useEditorStore((state) =>
    id ? getTreeIndex(state.content.root).parentById.get(id)?.parentId ?? null : null,
  );
}

export function useSelectedNode(): ContentNode | null {
  return useEditorStore((state) => {
    const id = state.selectedId;
    return id ? getTreeIndex(state.content.root).nodesById.get(id) ?? null : null;
  });
}

export function selectedNode(state: EditorState): ContentNode | null {
  return state.selectedId ? getTreeIndex(state.content.root).nodesById.get(state.selectedId) ?? null : null;
}

export function isDirty(state: EditorState): boolean {
  return state.saveState === "unsaved" || state.saveState === "error";
}

export function newNodeFromClipboard(node: ContentNode): ContentNode {
  return cloneNode(node);
}
