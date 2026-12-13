"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import {
  RENDERER_CSS,
  RenderPageV5,
  SiteFooter,
  SiteHeader,
  SiteRoot,
  type RenderContext,
  type RenderImage,
} from "@get-on/renderer";
import {
  acceptsChild,
  createNode,
  defaultSmartProps,
  isContainerType,
  richTextFromPlain,
  themeGoogleFontsUrl,
  type NodeType,
  type PageContentV5,
  type Theme,
} from "@get-on/blocks";
import { ArrowDown, ArrowUp, Copy, CornerLeftUp, GripVertical, Plus, Trash2 } from "lucide-react";
import { getTreeIndex, selectCompiledStyles, useEditorStore } from "@/lib/editor/v5-store";
import { ELEMENTS, ELEMENT_GROUPS, SMART_SECTIONS, isPluginRequirementMet } from "@/lib/editor/registry";
import type { SubscribeSettings } from "@/lib/subscribe/types";

export type CanvasBusiness = {
  name: string;
  tagline?: string;
  businessType?: string;
  phone?: string;
  email?: string;
  address?: string;
  hours?: string;
  socialLinks?: { network: string; url: string }[];
};

const EDITOR_CSS = `
html,body{margin:0;padding:0;background:transparent}
body{min-height:100vh}
.gs-editor-selected{outline:2px solid #0b6b4f!important;outline-offset:-2px}
.gs-editor-hover{outline:1px dashed rgba(11,107,79,.6)!important;outline-offset:-1px}
.gs-editor-part-selected{outline:2px dashed #0b6b4f!important;outline-offset:2px}
.gs-editor-dragging{opacity:0.45!important}
.gs-editor-drop-inside{outline:2px dashed #0b6b4f!important;outline-offset:-2px;background-color:rgba(11,107,79,0.06)!important}
.gs-editor-drop-before{box-shadow:inset 0 3px 0 0 #0b6b4f!important}
.gs-editor-drop-after{box-shadow:inset 0 -3px 0 0 #0b6b4f!important}
header.gs-header:hover,footer.gs-footer:hover{outline:1px dashed rgba(11,107,79,.55)!important;outline-offset:-2px;cursor:pointer}
[contenteditable="true"]{outline:2px solid #f5a524!important;outline-offset:-2px;cursor:text}
`;

const FRAME_DOC = `<!doctype html><html lang="en" data-color-mode="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>html,body{margin:0;padding:0}</style></head><body><div id="gs-editor-root"></div></body></html>`;

function parsePartSelection(partKey: string): {
  fieldKey?: string;
  itemIndex?: number;
  tabIndex?: number;
} {
  if (partKey === "eyebrow") return { fieldKey: "eyebrow" };
  if (partKey === "heading") return { fieldKey: "heading" };
  if (partKey === "subheading") return { fieldKey: "subheading" };
  if (partKey === "text") return { fieldKey: "text" };
  if (partKey === "image") return { fieldKey: "imageId" };
  if (partKey === "button") return { fieldKey: "buttonLabel" };
  if (partKey === "button2") return { fieldKey: "button2Label" };
  if (partKey === "items") return { fieldKey: "items" };
  if (partKey === "tabs") return { fieldKey: "tabs" };
  const itemMatch = /^item-(\d+)$/.exec(partKey);
  if (itemMatch) {
    return { fieldKey: "items", itemIndex: Number(itemMatch[1]) };
  }
  const tabMatch = /^tab-(\d+)$/.exec(partKey);
  if (tabMatch) {
    return { fieldKey: "tabs", tabIndex: Number(tabMatch[1]) };
  }
  return {};
}

export const EditorCanvas = React.memo(function EditorCanvas({
  content,
  theme,
  business,
  media,
  nav,
  protect,
  activePlugins = [],
  subscribeDefaults,
  reportHref,
  onSelectChrome,
}: {
  content: PageContentV5;
  theme: Theme;
  business: CanvasBusiness;
  media: Array<[string, RenderImage]>;
  nav: { label: string; href: string; pageId: string }[];
  protect: boolean;
  activePlugins?: string[];
  subscribeDefaults?: SubscribeSettings;
  reportHref: string;
  onSelectChrome?: (area: "header" | "footer") => void;
}) {
  const iframeRef = React.useRef<HTMLIFrameElement>(null);
  const areaRef = React.useRef<HTMLDivElement>(null);
  const [doc, setDoc] = React.useState<Document | null>(null);
  const [mount, setMount] = React.useState<HTMLElement | null>(null);
  const [areaWidth, setAreaWidth] = React.useState(900);
  const [frameHeight, setFrameHeight] = React.useState(800);

  const selectedId = useEditorStore((state) => state.selectedId);
  const selectedPart = useEditorStore((state) => state.selectedPart);
  const mode = useEditorStore((state) => state.mode);
  const width = useEditorStore((state) => state.width);
  const zoom = useEditorStore((state) => state.zoom);
  const select = useEditorStore((state) => state.select);
  const selectPart = useEditorStore((state) => state.selectPart);
  const setEditing = useEditorStore((state) => state.setEditing);
  const updateProps = useEditorStore((state) => state.updateProps);
  const moveSibling = useEditorStore((state) => state.moveSibling);
  const duplicate = useEditorStore((state) => state.duplicate);
  const remove = useEditorStore((state) => state.remove);
  const insertNodeAt = useEditorStore((state) => state.insertNodeAt);
  const insertSmart = useEditorStore((state) => state.insertSmart);
  const setLeftTab = useEditorStore((state) => state.setLeftTab);

  const [insertionPoint, setInsertionPoint] = React.useState<{
    left: number;
    top: number;
    parentId: string;
    index: number;
  } | null>(null);
  const [inserterOpen, setInserterOpen] = React.useState(false);

  const inserterOpenRef = React.useRef(inserterOpen);
  const inserterHoveredRef = React.useRef(false);
  const originalTextRef = React.useRef("");

  const images = React.useMemo(() => new Map(media), [media]);
  const compiled = selectCompiledStyles(content.root, content.css);

  const scale = zoom === "fit" ? Math.min(1, Math.max(0.25, (areaWidth - 48) / width)) : zoom / 100;
  const scaleRef = React.useRef(scale);

  React.useEffect(() => {
    inserterOpenRef.current = inserterOpen;
  }, [inserterOpen]);

  React.useEffect(() => {
    scaleRef.current = scale;
  }, [scale]);

  const updateInsertionPoint = React.useCallback(
    (event: MouseEvent) => {
      const store = useEditorStore.getState();
      if (!doc || store.mode !== "edit" || store.editingId || inserterOpenRef.current) {
        if (!inserterOpenRef.current) setInsertionPoint(null);
        return;
      }
      const frame = iframeRef.current;
      const area = areaRef.current;
      if (!frame || !area) {
        setInsertionPoint(null);
        return;
      }
      const frameRect = frame.getBoundingClientRect();
      const areaRect = area.getBoundingClientRect();
      const currentScale = scaleRef.current;
      const pointY = event.clientY;
      const element = doc.elementFromPoint(event.clientX, event.clientY);
      const treeIndex = getTreeIndex(store.content.root);
      let candidateEl: Element | null = element?.closest?.("[data-gs-node]") ?? null;
      let containerNode: Element | null = null;
      let containerData: ReturnType<typeof treeIndex.nodesById.get> = undefined;
      while (candidateEl) {
        const candidateId = candidateEl.getAttribute("data-gs-node");
        const found = candidateId ? treeIndex.nodesById.get(candidateId) : undefined;
        if (found && isContainerType(found.type) && found.type !== "columns") {
          containerNode = candidateEl;
          containerData = found;
          break;
        }
        candidateEl = candidateEl.parentElement?.closest?.("[data-gs-node]") ?? null;
      }
      if (!containerNode || !containerData) {
        setInsertionPoint(null);
        return;
      }

      const originLeft = frameRect.left - areaRect.left + area.scrollLeft;
      const originTop = frameRect.top - areaRect.top + area.scrollTop;

      const children = Array.from(containerNode.children).filter((el) => el.hasAttribute("data-gs-node"));
      if (children.length === 0) {
        if (containerData.type === "page") {
          setInsertionPoint(null);
          return;
        }
        const rect = containerNode.getBoundingClientRect();
        setInsertionPoint({
          left: Math.max(8, originLeft + (rect.left + rect.width / 2) * currentScale - 18),
          top: Math.max(8, originTop + (rect.top + rect.height / 2) * currentScale - 10),
          parentId: containerData.id,
          index: 0,
        });
        return;
      }

      const rects = children.map((el) => el.getBoundingClientRect());
      let targetIndex = -1;
      let targetRect: DOMRect | null = null;
      for (let i = 0; i <= rects.length; i++) {
        const prevBottom = i === 0 ? Math.max(0, rects[0]!.top - 24) : rects[i - 1]!.bottom;
        const nextTop = i === rects.length ? rects[rects.length - 1]!.bottom + 24 : rects[i]!.top;
        const low = Math.min(prevBottom, nextTop) - 10;
        const high = Math.max(prevBottom, nextTop) + 10;
        if (pointY >= low && pointY <= high) {
          targetIndex = i;
          targetRect = i === 0 ? rects[0]! : i === rects.length ? rects[rects.length - 1]! : rects[i - 1]!;
          break;
        }
      }
      if (targetIndex === -1 || !targetRect) {
        setInsertionPoint(null);
        return;
      }
      const lineY = targetIndex === 0 ? targetRect.top : targetRect.bottom;
      setInsertionPoint({
        left: Math.max(8, originLeft + (targetRect.left + Math.min(48, targetRect.width / 2)) * currentScale),
        top: Math.max(8, originTop + lineY * currentScale),
        parentId: containerData.id,
        index: targetIndex,
      });
    },
    [doc],
  );

  const insertAtPoint = React.useCallback(
    (kind: string) => {
      if (!insertionPoint) return;
      const base = defaultSmartProps(kind);
      const props =
        kind === "subscribe-form" && subscribeDefaults
          ? {
              ...base,
              layout: subscribeDefaults.defaultLayout,
              design: subscribeDefaults.defaultDesign,
              showName: subscribeDefaults.showName,
              showEmail: subscribeDefaults.showEmail,
              showPhone: subscribeDefaults.showPhone,
              submitLabel: subscribeDefaults.submitLabel,
              successMessage: subscribeDefaults.successMessage,
              kind: "subscribe-form",
            }
          : base;
      const node = createNode("smart", props);
      insertNodeAt(node, insertionPoint.parentId, insertionPoint.index);
      setInserterOpen(false);
    },
    [insertionPoint, insertNodeAt, subscribeDefaults],
  );

  const insertElementAtPoint = React.useCallback(
    (type: NodeType, props?: Record<string, unknown>) => {
      if (!insertionPoint) return;
      const node = createNode(type, props);
      insertNodeAt(node, insertionPoint.parentId, insertionPoint.index);
      setInserterOpen(false);
    },
    [insertionPoint, insertNodeAt],
  );

  React.useEffect(() => {
    const element = areaRef.current;
    if (!element) return;
    const observer = new ResizeObserver((entries) => {
      const next = entries[0]?.contentRect.width;
      if (next) setAreaWidth(next);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  React.useEffect(() => {
    const frame = iframeRef.current;
    if (!frame) return;
    const onLoad = () => {
      const nextDoc = frame.contentDocument;
      if (!nextDoc) return;
      setDoc(nextDoc);
      let root = nextDoc.getElementById("gs-editor-root");
      if (!root) {
        root = nextDoc.createElement("div");
        root.id = "gs-editor-root";
        nextDoc.body.appendChild(root);
      }
      setMount(root);
    };
    frame.addEventListener("load", onLoad);
    if (frame.contentDocument?.readyState === "complete") onLoad();
    return () => frame.removeEventListener("load", onLoad);
  }, []);

  React.useEffect(() => {
    if (!doc) return;
    let style = doc.getElementById("gs-editor-styles");
    if (!style) {
      style = doc.createElement("style");
      style.id = "gs-editor-styles";
      doc.head.appendChild(style);
    }
    style.textContent = `@layer gs-protect,gs-base,gs-theme,gs-nodes,gs-user;@layer gs-base{${RENDERER_CSS}}${compiled.css}${EDITOR_CSS}`;

    const fontsUrl = themeGoogleFontsUrl(theme);
    let fontLink = doc.getElementById("gs-editor-fonts") as HTMLLinkElement | null;
    if (fontsUrl) {
      if (!fontLink) {
        fontLink = doc.createElement("link");
        fontLink.id = "gs-editor-fonts";
        fontLink.rel = "stylesheet";
        doc.head.appendChild(fontLink);
      }
      if (fontLink.href !== fontsUrl) fontLink.href = fontsUrl;
    } else if (fontLink) {
      fontLink.remove();
    }
  }, [doc, compiled, theme]);

  React.useEffect(() => {
    if (!doc || mode !== "preview") return;
    const active = doc.querySelector<HTMLElement>('[contenteditable="true"]');
    if (active) active.blur();
  }, [doc, mode]);

  React.useEffect(() => {
    if (!doc) return;
    let leaveTimer: number | null = null;
    const onClick = (event: MouseEvent) => {
      const target = event.target as Element | null;
      const nodeEl = target?.closest?.("[data-gs-node]");
      if (!nodeEl) {
        const headerEl = target?.closest?.("header.gs-header");
        const footerEl = target?.closest?.("footer.gs-footer");
        if (headerEl || footerEl) {
          event.preventDefault();
          event.stopPropagation();
          if (useEditorStore.getState().mode === "preview") return;
          select("page");
          onSelectChrome?.(headerEl ? "header" : "footer");
        }
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const store = useEditorStore.getState();
      if (store.mode === "preview") return;
      const nodeId = nodeEl.getAttribute("data-gs-node");
      if (!nodeId) return;
      const nodeData = getTreeIndex(store.content.root).nodesById.get(nodeId);
      const partEl = target?.closest?.("[data-gs-part]");
      if (nodeData?.type === "smart" && partEl && nodeEl.contains(partEl)) {
        const partKey = partEl.getAttribute("data-gs-part");
        if (partKey) {
          const parsed = parsePartSelection(partKey);
          selectPart(nodeId, partKey, parsed.fieldKey, parsed.itemIndex, parsed.tabIndex);
          return;
        }
      }
      select(nodeId);
    };
    const onMove = (event: MouseEvent) => {
      if (leaveTimer) {
        window.clearTimeout(leaveTimer);
        leaveTimer = null;
      }
      const store = useEditorStore.getState();
      if (store.mode === "preview") return;
      const target = event.target as Element | null;
      const node = target?.closest?.("[data-gs-node]");
      const nextHoverId = node?.getAttribute("data-gs-node") ?? null;
      if (store.hoveredId !== nextHoverId) {
        store.hover(nextHoverId);
      }
      updateInsertionPoint(event);
    };
    const onLeave = () => {
      const store = useEditorStore.getState();
      if (store.hoveredId !== null) store.hover(null);
      leaveTimer = window.setTimeout(() => {
        if (!inserterOpenRef.current && !inserterHoveredRef.current) {
          setInsertionPoint(null);
        }
      }, 120);
    };
    const onDoubleClick = (event: MouseEvent) => {
      const store = useEditorStore.getState();
      if (store.mode === "preview") return;
      const target = event.target as Element | null;
      const node = target?.closest?.("[data-gs-node]");
      const id = node?.getAttribute("data-gs-node");
      if (!id) return;
      const found = getTreeIndex(store.content.root).nodesById.get(id);
      if (!found || (found.type !== "heading" && found.type !== "text")) return;
      event.preventDefault();
      const element = node as HTMLElement;
      originalTextRef.current = element.textContent ?? "";
      element.setAttribute("contenteditable", "true");
      element.focus();
      const range = doc.createRange();
      range.selectNodeContents(element);
      const selection = doc.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      setEditing(id);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target || !target.hasAttribute("contenteditable")) return;
      const id = target.getAttribute("data-gs-node");
      const found = id ? getTreeIndex(useEditorStore.getState().content.root).nodesById.get(id) : undefined;
      if (event.key === "Escape") {
        event.preventDefault();
        target.textContent = originalTextRef.current;
        target.removeAttribute("contenteditable");
        setEditing(null);
        target.blur();
      } else if (found?.type === "heading" && event.key === "Enter") {
        event.preventDefault();
        target.blur();
      }
    };
    const onBlur = (event: FocusEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target || !target.hasAttribute("contenteditable")) return;
      const id = target.getAttribute("data-gs-node");
      target.removeAttribute("contenteditable");
      if (!id) return;
      const text = target.textContent ?? "";
      const found = getTreeIndex(useEditorStore.getState().content.root).nodesById.get(id);
      if (found && found.props?.text !== text) {
        updateProps(id, found.props?.rich ? { text, rich: richTextFromPlain(text) } : { text });
      }
      setEditing(null);
    };

    const clearDropHighlights = () => {
      for (const el of Array.from(
        doc.querySelectorAll(".gs-editor-drop-inside,.gs-editor-drop-before,.gs-editor-drop-after,.gs-editor-dragging"),
      )) {
        el.classList.remove("gs-editor-drop-inside", "gs-editor-drop-before", "gs-editor-drop-after", "gs-editor-dragging");
      }
    };

    const resolveCanvasDrop = (event: DragEvent) => {
      const store = useEditorStore.getState();
      const dragId = store.draggingId;
      if (!dragId || store.mode !== "edit") return null;
      const treeIndex = getTreeIndex(store.content.root);
      const draggedNode = treeIndex.nodesById.get(dragId);
      if (!draggedNode || draggedNode.type === "page" || draggedNode.locked) return null;

      const rawTarget = (event.target as Element | null)?.closest?.("[data-gs-node]");
      if (!rawTarget) return null;
      const targetId = rawTarget.getAttribute("data-gs-node");
      if (!targetId || targetId === dragId) return null;
      const targetNode = treeIndex.nodesById.get(targetId);
      if (!targetNode) return null;

      // Prevent dropping a node inside itself/descendants
      let cursor: string | undefined = targetId;
      while (cursor) {
        if (cursor === dragId) return null;
        cursor = treeIndex.parentById.get(cursor)?.parentId;
      }

      const rect = rawTarget.getBoundingClientRect();
      const relY = (event.clientY - rect.top) / Math.max(1, rect.height);
      const containerTarget = isContainerType(targetNode.type) && acceptsChild(targetNode, draggedNode);
      if (targetNode.type === "page" || (containerTarget && relY > 0.22 && relY < 0.78)) {
        return {
          element: rawTarget,
          position: "inside" as const,
          parentId: targetNode.id,
          index: targetNode.children?.length ?? 0,
        };
      }

      const parentInfo = treeIndex.parentById.get(targetId);
      if (!parentInfo) return null;
      const position = relY < 0.5 ? ("before" as const) : ("after" as const);
      let insertIdx = position === "after" ? parentInfo.index + 1 : parentInfo.index;
      const fromInfo = treeIndex.parentById.get(dragId);
      if (fromInfo && fromInfo.parentId === parentInfo.parentId && fromInfo.index < insertIdx) {
        insertIdx -= 1;
      }
      return {
        element: rawTarget,
        position,
        parentId: parentInfo.parentId,
        index: insertIdx,
      };
    };

    const onDragStart = (event: DragEvent) => {
      const store = useEditorStore.getState();
      if (store.mode !== "edit" || store.editingId) return;
      const nodeEl = (event.target as Element | null)?.closest?.("[data-gs-node]");
      const id = nodeEl?.getAttribute("data-gs-node");
      if (!nodeEl || !id || id === store.content.root.id) return;
      const found = getTreeIndex(store.content.root).nodesById.get(id);
      if (!found || found.locked) return;
      event.stopPropagation();
      event.dataTransfer?.setData("text/plain", id);
      if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
      store.setDragging(id);
      nodeEl.classList.add("gs-editor-dragging");
    };

    const onDragOver = (event: DragEvent) => {
      const store = useEditorStore.getState();
      if (!store.draggingId || store.mode !== "edit") return;
      const resolved = resolveCanvasDrop(event);
      clearDropHighlights();
      if (!resolved) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      resolved.element.classList.add(`gs-editor-drop-${resolved.position}`);
    };

    const onDrop = (event: DragEvent) => {
      const store = useEditorStore.getState();
      const dragId = store.draggingId || event.dataTransfer?.getData("text/plain") || null;
      if (!dragId || store.mode !== "edit") {
        clearDropHighlights();
        store.setDragging(null);
        return;
      }
      if (!store.draggingId && dragId) store.setDragging(dragId);
      const resolved = resolveCanvasDrop(event);
      clearDropHighlights();
      store.setDragging(null);
      if (!resolved) return;
      event.preventDefault();
      event.stopPropagation();
      store.move(dragId, resolved.parentId, resolved.index);
    };

    const onDragEnd = () => {
      clearDropHighlights();
      useEditorStore.getState().setDragging(null);
    };

    doc.addEventListener("click", onClick, true);
    doc.addEventListener("mousemove", onMove);
    doc.addEventListener("mouseleave", onLeave);
    doc.addEventListener("dblclick", onDoubleClick, true);
    doc.addEventListener("keydown", onKeyDown, true);
    doc.addEventListener("blur", onBlur, true);
    doc.addEventListener("dragstart", onDragStart, true);
    doc.addEventListener("dragover", onDragOver, true);
    doc.addEventListener("drop", onDrop, true);
    doc.addEventListener("dragend", onDragEnd, true);
    return () => {
      if (leaveTimer) window.clearTimeout(leaveTimer);
      doc.removeEventListener("click", onClick, true);
      doc.removeEventListener("mousemove", onMove);
      doc.removeEventListener("mouseleave", onLeave);
      doc.removeEventListener("dblclick", onDoubleClick, true);
      doc.removeEventListener("keydown", onKeyDown, true);
      doc.removeEventListener("blur", onBlur, true);
      doc.removeEventListener("dragstart", onDragStart, true);
      doc.removeEventListener("dragover", onDragOver, true);
      doc.removeEventListener("drop", onDrop, true);
      doc.removeEventListener("dragend", onDragEnd, true);
    };
  }, [doc, select, selectPart, setEditing, updateProps, updateInsertionPoint, onSelectChrome]);

  // Direct store subscription for hover outline -> zero React re-renders during pointer hover
  React.useEffect(() => {
    if (!doc) return;
    const syncHover = (hoveredId: string | null, activeSelectedId: string | null, activeMode: string) => {
      for (const element of Array.from(doc.querySelectorAll(".gs-editor-hover"))) {
        element.classList.remove("gs-editor-hover");
      }
      const hovered =
        hoveredId && hoveredId !== activeSelectedId
          ? doc.querySelector(`[data-gs-node="${CSS.escape(hoveredId)}"]`)
          : null;
      if (hovered && activeMode === "edit") hovered.classList.add("gs-editor-hover");
    };
    const initial = useEditorStore.getState();
    syncHover(initial.hoveredId, initial.selectedId, initial.mode);
    return useEditorStore.subscribe((state, prev) => {
      if (
        state.hoveredId !== prev.hoveredId ||
        state.selectedId !== prev.selectedId ||
        state.mode !== prev.mode
      ) {
        syncHover(state.hoveredId, state.selectedId, state.mode);
      }
    });
  }, [doc]);

  React.useEffect(() => {
    if (!doc) return;
    for (const element of Array.from(
      doc.querySelectorAll(".gs-editor-selected,.gs-editor-part-selected"),
    )) {
      element.classList.remove("gs-editor-selected", "gs-editor-part-selected");
    }
    const selected = selectedId ? doc.querySelector(`[data-gs-node="${CSS.escape(selectedId)}"]`) : null;
    if (selected && mode === "edit") {
      selected.classList.add("gs-editor-selected");
      if (selectedPart && selectedPart.nodeId === selectedId && selectedPart.partKey) {
        const partEl = selected.querySelector(
          `[data-gs-part="${CSS.escape(selectedPart.partKey)}"]`,
        );
        if (partEl) partEl.classList.add("gs-editor-part-selected");
      }
    }
    const index = getTreeIndex(content.root);
    for (const el of Array.from(doc.querySelectorAll("[data-gs-node]"))) {
      const id = el.getAttribute("data-gs-node");
      const node = id ? index.nodesById.get(id) : undefined;
      if (mode === "edit" && id && id !== content.root.id && node && !node.locked) {
        el.setAttribute("draggable", "true");
      } else {
        el.removeAttribute("draggable");
      }
    }
  }, [doc, selectedId, selectedPart, mode, content]);

  React.useEffect(() => {
    if (!doc) return;
    const body = doc.body;
    if (!body) return;
    const observer = new ResizeObserver(() => setFrameHeight(Math.max(320, body.scrollHeight)));
    observer.observe(body);
    return () => observer.disconnect();
  }, [doc, content, width]);

  const [toolbar, setToolbar] = React.useState<{ left: number; top: number; width: number } | null>(null);

  React.useEffect(() => {
    if (!doc) return;
    const update = () => {
      if (!selectedId || selectedId === content.root.id || mode !== "edit") {
        setToolbar(null);
        return;
      }
      const element = doc.querySelector(`[data-gs-node="${CSS.escape(selectedId)}"]`);
      const area = areaRef.current;
      const frame = iframeRef.current;
      if (!element || !area || !frame) {
        setToolbar(null);
        return;
      }
      const rect = element.getBoundingClientRect();
      const areaRect = area.getBoundingClientRect();
      const frameRect = frame.getBoundingClientRect();
      const originLeft = frameRect.left - areaRect.left + area.scrollLeft;
      const originTop = frameRect.top - areaRect.top + area.scrollTop;
      const aboveTop = originTop + rect.top * scale - 44;
      const belowTop = originTop + rect.bottom * scale + 6;
      const maxLeft = Math.max(8, area.scrollLeft + area.clientWidth - 220);
      setToolbar({
        left: Math.min(maxLeft, Math.max(8, originLeft + rect.left * scale)),
        top: aboveTop >= area.scrollTop + 8 ? aboveTop : belowTop,
        width: rect.width * scale,
      });
    };
    update();
    const area = areaRef.current;
    area?.addEventListener("scroll", update, { passive: true });
    doc.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      area?.removeEventListener("scroll", update);
      doc.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [doc, selectedId, content, mode, scale, frameHeight]);

  const parentId = selectedId ? getTreeIndex(content.root).parentById.get(selectedId)?.parentId ?? null : null;

  const header = React.useMemo(
    () => (
      <SiteHeader
        businessName={business.name}
        logoUrl={null}
        nav={nav.map(({ label, href }) => ({ label, href }))}
        watermark={false}
        theme={theme}
        tagline={business.tagline}
        businessType={business.businessType}
        phone={business.phone}
      />
    ),
    [business.businessType, business.name, business.phone, business.tagline, nav, theme],
  );

  const footer = React.useMemo(
    () => (
      <SiteFooter
        businessName={business.name}
        phone={business.phone}
        email={business.email}
        address={business.address}
        hours={business.hours}
        nav={nav.map(({ label, href }) => ({ label, href }))}
        showWatermark={false}
        theme={theme}
        tagline={business.tagline}
        socialLinks={business.socialLinks}
      />
    ),
    [business.address, business.email, business.hours, business.name, business.phone, business.socialLinks, business.tagline, nav, theme],
  );

  const renderCtx = React.useMemo<RenderContext>(
    () => ({
      mode: "editor",
      contactEnabled: activePlugins.includes("contact"),
      subscribeEnabled: activePlugins.includes("subscribe"),
      showcaseEnabled: activePlugins.includes("showcase"),
      theme,
      hours: business.hours,
      address: business.address,
      phone: business.phone,
      email: business.email,
      socialLinks: business.socialLinks,
      getImage: (id) => images.get(id) ?? null,
      getPageHref: (pageId) => nav.find((item) => item.pageId === pageId)?.href ?? "/",
      getField: (key) =>
        ({
          "business.name": business.name,
          "business.tagline": business.tagline,
          "business.type": business.businessType,
          "contact.phone": business.phone,
          "contact.email": business.email,
          "contact.address": business.address,
          "contact.hours": business.hours,
        })[key] ?? null,
    }),
    [activePlugins, business, images, nav, theme],
  );

  return (
    <div
      ref={areaRef}
      className="relative flex-1 overflow-auto"
      style={{
        backgroundImage:
          "radial-gradient(circle, color-mix(in srgb, var(--text) 6%, transparent) 1px, transparent 1px)",
        backgroundSize: "16px 16px",
        padding: 24,
      }}
    >
      <div className="mx-auto" style={{ width: width * scale }}>
        <div
          className="overflow-hidden rounded-card border border-border bg-surface shadow-card"
          style={{ width: width * scale, height: frameHeight * scale }}
        >
          <iframe
            ref={iframeRef}
            title="Page canvas"
            srcDoc={FRAME_DOC}
            style={{
              width,
              height: frameHeight,
              transform: `scale(${scale})`,
              transformOrigin: "top left",
              border: 0,
              display: "block",
            }}
          />
        </div>
      </div>
      {doc && mount
        ? createPortal(
            <SiteRoot theme={theme}>
              <RenderPageV5
                content={content}
                header={header}
                footer={footer}
                overlay={mode === "edit"}
                protect={protect}
                reportHref={reportHref}
                ctx={renderCtx}
              />
            </SiteRoot>,
            mount,
          )
        : null}
      {content.root.children?.length === 0 ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
          <div className="pointer-events-auto max-w-md rounded-card border border-border bg-surface p-6 text-center shadow-card">
            <h2 className="text-h2">Start your page</h2>
            <p className="mt-2 text-sm text-text-muted">
              Add a ready-made section below, pick building blocks from the left panel, or generate a layout with AI.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => insertSmart("hero")}
                className="h-9 rounded-input bg-primary px-4 text-xs font-semibold text-on-primary hover:bg-primary-hover"
              >
                Add hero banner
              </button>
              <button
                type="button"
                onClick={() => setLeftTab("patterns")}
                className="h-9 rounded-input border border-border bg-surface px-4 text-xs font-semibold text-text hover:bg-surface-muted"
              >
                Browse templates
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {toolbar && mode === "edit" && selectedId ? (
        <div
          className="absolute z-20 flex h-10 items-center gap-0.5 rounded-[10px] border border-border bg-surface p-1 shadow-card"
          style={{ left: toolbar.left, top: toolbar.top }}
          role="toolbar"
          aria-label="Selected block actions"
        >
          <span
            draggable={!selectedId || selectedId !== content.root.id}
            onDragStart={(event) => {
              if (!selectedId || selectedId === content.root.id) return;
              event.dataTransfer.setData("text/plain", selectedId);
              event.dataTransfer.effectAllowed = "move";
              useEditorStore.getState().setDragging(selectedId);
            }}
            onDragEnd={() => {
              useEditorStore.getState().setDragging(null);
            }}
            className="flex h-8 w-6 cursor-grab items-center justify-center text-text-muted hover:text-text active:cursor-grabbing"
            title="Drag to move into another section or container"
            aria-label="Drag handle"
          >
            <GripVertical size={16} />
          </span>
          <ToolbarButton label="Move up" onClick={() => moveSibling(selectedId, -1)}>
            <ArrowUp size={16} />
          </ToolbarButton>
          <ToolbarButton label="Move down" onClick={() => moveSibling(selectedId, 1)}>
            <ArrowDown size={16} />
          </ToolbarButton>
          {parentId ? (
            <ToolbarButton label="Select outer box" onClick={() => select(parentId)}>
              <CornerLeftUp size={16} />
            </ToolbarButton>
          ) : null}
          <span className="mx-0.5 h-5 w-px bg-border" aria-hidden />
          <ToolbarButton label="Duplicate" onClick={() => duplicate(selectedId)}>
            <Copy size={16} />
          </ToolbarButton>
          <ToolbarButton label="Delete" onClick={() => remove(selectedId)}>
            <Trash2 size={16} />
          </ToolbarButton>
        </div>
      ) : null}
      {insertionPoint && mode === "edit" ? (
        <button
          type="button"
          className="absolute z-20 flex h-8 w-8 items-center justify-center rounded-full border-2 border-primary bg-primary text-on-primary shadow-card transition-transform hover:scale-105"
          style={{ left: insertionPoint.left, top: insertionPoint.top - 16 }}
          onMouseEnter={() => {
            inserterHoveredRef.current = true;
          }}
          onMouseLeave={() => {
            inserterHoveredRef.current = false;
          }}
          onClick={(event) => {
            event.stopPropagation();
            setInserterOpen(true);
          }}
          aria-label="Insert block here"
          title="Insert block here"
        >
          <Plus size={16} strokeWidth={2} />
        </button>
      ) : null}
      {inserterOpen && insertionPoint ? (
        <InserterPopover
          open={inserterOpen}
          activePlugins={activePlugins}
          onClose={() => setInserterOpen(false)}
          onInsertElement={insertElementAtPoint}
          onInsertSection={insertAtPoint}
        />
      ) : null}
    </div>
  );
});

function ToolbarButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-8 w-8 items-center justify-center rounded-input text-text-muted hover:bg-surface-muted hover:text-text"
      aria-label={label}
      title={label}
    >
      {children}
    </button>
  );
}

function InserterPopover({
  open,
  activePlugins,
  onClose,
  onInsertElement,
  onInsertSection,
}: {
  open: boolean;
  activePlugins: string[];
  onClose: () => void;
  onInsertElement: (type: NodeType, props?: Record<string, unknown>) => void;
  onInsertSection: (kind: string) => void;
}) {
  if (!open) return null;
  const availableSmartSections = SMART_SECTIONS.filter((item) =>
    isPluginRequirementMet(item.requiresPlugin, activePlugins),
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="inserter-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[80vh] w-full max-w-lg flex-col rounded-card border border-border bg-surface p-4 shadow-card"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-3 flex shrink-0 items-center justify-between gap-2">
          <h2 id="inserter-title" className="text-h2">Add something here</h2>
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-input border border-border px-3 text-sm font-semibold text-text hover:bg-surface-muted"
          >
            Close
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {ELEMENT_GROUPS.map((group) => {
              const items = ELEMENTS.filter((item) => item.group === group);
              if (items.length === 0) return null;
              return (
                <section key={group} className="flex flex-col gap-2">
                  <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-text-muted">
                    {group}
                  </h3>
                  <div className="grid grid-cols-2 gap-2">
                    {items.map((item) => (
                      <button
                        key={`${item.type}-${item.label}`}
                        type="button"
                        onClick={() => {
                          onInsertElement(item.type, item.props);
                          onClose();
                        }}
                        title={item.description}
                        className="flex min-h-[76px] flex-col items-center justify-center gap-1 rounded-input border border-border bg-surface px-2 py-2 text-center text-[12px] font-semibold text-text hover:border-primary hover:shadow-card"
                      >
                        <item.icon size={20} strokeWidth={1.6} aria-hidden />
                        {item.label}
                      </button>
                    ))}
                  </div>
                </section>
              );
            })}
            <section className="flex flex-col gap-2">
              <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-text-muted">
                Ready-made sections
              </h3>
              <div className="space-y-2">
                {availableSmartSections.map((item) => (
                  <button
                    key={item.kind}
                    type="button"
                    onClick={() => {
                      onInsertSection(item.kind);
                      onClose();
                    }}
                    className="flex w-full items-center gap-3 rounded-input border border-border bg-surface p-2 text-left hover:border-primary hover:shadow-card"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-input bg-surface-muted text-primary">
                      <item.icon size={20} strokeWidth={1.6} aria-hidden />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-text">{item.label}</span>
                      <span className="block truncate text-xs text-text-muted">{item.description}</span>
                    </span>
                  </button>
                ))}
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
