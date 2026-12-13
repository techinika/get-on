import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  SHOWCASE_LAYOUT_IDS,
  SHOWCASE_PRESETS,
  collectContentBlocks,
  defaultSmartProps,
  getShowcasePreset,
  isPageContentV5,
  migrateV4ToV5,
  smartNodeFromBlock,
  validateContentV5,
} from "@get-on/blocks";
import { PLUGIN_MANIFESTS } from "@get-on/plugins";
import { RenderPage } from "@get-on/renderer";
import { buildSite, buildSiteRuntimeScript } from "@get-on/publisher";
import { blocksFromDraft } from "@/lib/ai/section-schema";
import { structuredTask, structuredTaskForContext } from "@/lib/ai/tasks";

describe("Showcase & Lists plugin", () => {
  it("registers the showcase manifest in PLUGIN_MANIFESTS with free availability", () => {
    const manifest = PLUGIN_MANIFESTS.find((entry) => entry.id === "showcase");
    expect(manifest).toBeDefined();
    expect(manifest?.freeOk).toBe(true);
    expect(manifest?.status).toBe("available");
    expect(manifest?.settingsRoute).toBe("/plugins/showcase");
  });

  it("provides at least 10 switchable showcase layouts (12 built-in) and 4 starter presets", () => {
    expect(SHOWCASE_LAYOUT_IDS.length).toBeGreaterThanOrEqual(10);
    expect(SHOWCASE_LAYOUT_IDS).toHaveLength(12);
    expect(SHOWCASE_PRESETS.map((p) => p.id)).toEqual([
      "portfolio",
      "products",
      "services",
      "companies",
    ]);
  });

  it("round-trips showcase smart nodes through V5 validation and migration", () => {
    const preset = getShowcasePreset("companies");
    const smartProps = {
      ...defaultSmartProps("showcase"),
      kind: "showcase",
      preset: preset.id,
      layout: "logo-wall",
      eyebrow: preset.eyebrow,
      heading: preset.heading,
      subheading: preset.subheading,
      showFilters: true,
      showDetails: true,
      items: preset.items,
    };

    const node = smartNodeFromBlock({
      id: "sc-1",
      type: "showcase",
      props: smartProps,
    });
    expect(node.type).toBe("smart");

    const v5 = migrateV4ToV5([{ id: "sc-1", type: "showcase", props: smartProps }]);
    expect(isPageContentV5(v5)).toBe(true);
    const checked = validateContentV5(v5);
    expect(checked.ok).toBe(true);

    const backToBlocks = collectContentBlocks(v5);
    expect(backToBlocks[0]?.type).toBe("showcase");
    expect(backToBlocks[0]?.props.layout).toBe("logo-wall");
  });

  it("renders all 12 showcase layouts in RenderPage when showcaseEnabled is true and suppresses when disabled", () => {
    const preset = getShowcasePreset("portfolio");
    for (const layout of SHOWCASE_LAYOUT_IDS) {
      const html = renderToStaticMarkup(
        React.createElement(RenderPage, {
          content: {
            blocks: [
              {
                id: `sc-${layout}`,
                type: "showcase",
                props: {
                  ...defaultSmartProps("showcase"),
                  layout,
                  eyebrow: preset.eyebrow,
                  heading: `Test ${layout}`,
                  subheading: preset.subheading,
                  showFilters: true,
                  showDetails: true,
                  items: preset.items,
                },
              },
            ],
          },
          ctx: { mode: "publish", showcaseEnabled: true },
        }),
      );
      expect(html).toContain(`Test ${layout}`);
      expect(html).toContain(`data-gs-layout="${layout}"`);
    }

    const disabledHtml = renderToStaticMarkup(
      React.createElement(RenderPage, {
        content: {
          blocks: [
            {
              id: "sc-hidden",
              type: "showcase",
              props: {
                ...defaultSmartProps("showcase"),
                heading: "Should stay hidden",
                items: preset.items,
              },
            },
          ],
        },
        ctx: { mode: "publish", showcaseEnabled: false },
      }),
    );
    expect(disabledHtml).not.toContain("Should stay hidden");
  });

  it("publishes static HTML + interactive runtime handlers for showcase and excludes when disabled", () => {
    const decoder = new TextDecoder();
    const preset = getShowcasePreset("products");
    const page = {
      id: "page-1",
      slug: "/",
      title: "Catalog",
      blocks: [
        {
          id: "sc-pub",
          type: "showcase",
          props: {
            ...defaultSmartProps("showcase"),
            layout: "split-spotlight",
            eyebrow: preset.eyebrow,
            heading: preset.heading,
            subheading: preset.subheading,
            showFilters: true,
            showDetails: true,
            items: preset.items,
          },
        },
      ],
    };

    const enabledSite = buildSite({
      siteId: "site-1",
      publishId: "pub-1",
      activePlugins: ["showcase"],
      settings: {
        businessName: "Studio North",
        theme: { palette: "ink-linen" },
      },
      pages: [page],
    });
    const enabledHtml = decoder.decode(enabledSite.files["index.html"]!.body);
    expect(enabledHtml).toContain("Featured products &amp; editions");
    expect(enabledHtml).toContain('data-gs-layout="split-spotlight"');

    const runtime = buildSiteRuntimeScript();
    expect(runtime).toContain('api.register("showcase"');

    const disabledSite = buildSite({
      siteId: "site-1",
      publishId: "pub-2",
      activePlugins: [],
      settings: {
        businessName: "Studio North",
        theme: { palette: "ink-linen" },
      },
      pages: [page],
    });
    const disabledHtml = decoder.decode(disabledSite.files["index.html"]!.body);
    expect(disabledHtml).not.toContain(preset.heading);
  });

  it("gates showcase AI section generation behind showcaseEnabled", () => {
    const base = structuredTask("section.generate");
    const unconfigured = structuredTaskForContext(base, {
      subscribeEnabled: false,
      showcaseEnabled: false,
    });
    expect(unconfigured).toBe(base);

    const enabled = structuredTaskForContext(base, {
      showcaseEnabled: true,
    });
    expect(enabled?.kind).toBe("structured");
    if (enabled?.kind === "structured") {
      expect(enabled.rules).toContain('"showcase"');
      const result = enabled.validate({
        blocks: [
          {
            type: "showcase",
            eyebrow: "Portfolio",
            heading: "Our work",
            text: "Selected projects.",
            showcaseLayout: "bento",
            items: [
              { title: "Harbour App", text: "Built a fast reservation portal." },
              { title: "Studio Brand", text: "Created visual identity and signage." },
            ],
          },
        ],
      });
      expect(result.ok).toBe(true);
    }

    const rejected = blocksFromDraft(
      {
        blocks: [
          {
            type: "showcase",
            eyebrow: "Portfolio",
            heading: "Fallback",
            text: "Copy",
            items: [{ title: "Item A", text: "Desc" }],
          },
        ],
      },
      { showcaseEnabled: false },
    );
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(rejected.issues.join(" ")).toContain("Showcase");
    }
  });
});
