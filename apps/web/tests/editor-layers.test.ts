import { beforeEach, describe, expect, it } from "vitest";
import { emptyPage, validateContentV5 } from "@get-on/blocks";
import { getSmartSubLayers, nodeTypeLabel } from "../lib/editor/registry";
import {
  getTreeIndex,
  selectCompiledStyles,
  selectPageDiagnostics,
  smartNodeToContainerTree,
  useEditorStore,
} from "../lib/editor/v5-store";

function reset() {
  const content = emptyPage();
  useEditorStore.setState({
    content,
    savedContent: content,
    selectedId: "page",
    selectedPart: null,
    past: [],
    future: [],
    saveState: "saved",
    revision: 0,
    leftOpen: true,
    rightOpen: true,
    mode: "edit",
    lastError: null,
  });
}

describe("editor deep layers, memoization, and section unpacking", () => {
  beforeEach(reset);

  it("caches treeIndex, compiled styles, and diagnostics cleanly per content root", () => {
    useEditorStore.getState().insertSmart("hero");
    const content = useEditorStore.getState().content;

    expect(getTreeIndex(content.root)).toBe(getTreeIndex(content.root));
    expect(selectCompiledStyles(content.root, content.css)).toBe(
      selectCompiledStyles(content.root, content.css),
    );
    expect(selectPageDiagnostics(content, true)).toBe(
      selectPageDiagnostics(content, true),
    );
  });

  it("tracks selectPart for sub-layers and resets on select(nodeId)", () => {
    const heroId = useEditorStore.getState().insertSmart("hero")!;
    useEditorStore.getState().selectPart(heroId, "heading", "heading");
    expect(useEditorStore.getState().selectedId).toBe(heroId);
    expect(useEditorStore.getState().selectedPart).toEqual({
      nodeId: heroId,
      partKey: "heading",
      fieldKey: "heading",
      itemIndex: undefined,
      tabIndex: undefined,
    });

    useEditorStore.getState().select(heroId);
    expect(useEditorStore.getState().selectedPart).toBeNull();
  });

  it("exposes nested child, sub-child, and low-level leaf sub-layers inside smart sections", () => {
    const features = {
      id: "smart_features_1",
      type: "smart" as const,
      props: {
        kind: "features",
        eyebrow: "Highlights",
        heading: "Why choose us",
        items: [
          { title: "Fast setup", text: "Go live quickly", price: "$19", features: ["Point A", "Point B"] },
          { title: "Local crew", text: "Always nearby" },
        ],
      },
    };
    const layers = getSmartSubLayers(features);
    expect(layers.map((l) => l.partKey)).toEqual(["eyebrow", "heading", "items"]);

    const itemsGroup = layers.find((l) => l.partKey === "items")!;
    expect(itemsGroup.children).toHaveLength(2);

    const card1 = itemsGroup.children![0]!;
    expect(card1.partKey).toBe("item-0");
    expect(card1.children?.map((leaf) => leaf.fieldKey)).toEqual([
      "title",
      "price",
      "text",
      "features",
    ]);
  });

  it("unpacks smart sections into valid multi-level editable container trees", () => {
    const faqId = useEditorStore.getState().insertSmart("faq")!;
    const featuresId = useEditorStore.getState().insertSmart("features")!;

    const faqNode = getTreeIndex(useEditorStore.getState().content.root).nodesById.get(faqId)!;
    const convertedFaq = smartNodeToContainerTree(faqNode);
    expect(convertedFaq?.type).toBe("section");
    expect(convertedFaq?.children?.[0]?.type).toBe("container");

    const ok = useEditorStore.getState().unpackSmartSection(featuresId);
    expect(ok).toBe(true);
    const unpacked = getTreeIndex(useEditorStore.getState().content.root).nodesById.get(featuresId)!;
    expect(unpacked.type).toBe("section");
    expect(unpacked.children?.[0]?.children?.some((c) => c.type === "grid")).toBe(true);

    const validated = validateContentV5(useEditorStore.getState().content);
    expect(validated.ok).toBe(true);
  });

  it("maps internal node types to non-developer friendly labels", () => {
    expect(nodeTypeLabel("smart", { kind: "hero" })).toBe("Hero banner");
    expect(nodeTypeLabel("container")).toBe("Content box");
    expect(nodeTypeLabel("html")).toBe("Embed code");
    expect(nodeTypeLabel("accordion-item")).toBe("Question & answer");
  });
});
