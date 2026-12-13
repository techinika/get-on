"use client";

import * as React from "react";
import Link from "next/link";
import {
  SHOWCASE_LAYOUTS,
  SHOWCASE_PRESETS,
  type ShowcaseLayoutMeta,
} from "@get-on/blocks";
import { ArrowUpRight, Layers, LayoutGrid, Sparkles } from "lucide-react";
import { AppPage } from "@/components/app/app-page";
import { AppCard } from "@/components/app/card";
import { PageHeader } from "@/components/app/page-header";
import { InfoBox } from "@/components/app/info-box";
import { Badge } from "@/components/ui/badge";

export type ShowcaseBlockSummary = {
  pageId: string;
  pageTitle: string;
  path: string;
  blockId: string;
  heading: string;
  layout: string;
  itemCount: number;
};

const LAYOUT_LABEL = new Map<string, ShowcaseLayoutMeta>(
  SHOWCASE_LAYOUTS.map((l) => [l.id, l]),
);

export function ShowcaseOverview({
  projectId,
  projectName,
  teamName,
  active,
  firstPageId,
  blocks,
}: {
  projectId: string;
  projectName: string;
  teamName: string;
  active: boolean;
  firstPageId: string | null;
  blocks: ShowcaseBlockSummary[];
}) {
  return (
    <AppPage>
      <PageHeader
        breadcrumbs={[
          { label: teamName, href: "/dashboard" },
          { label: projectName, href: `/dashboard/projects/${projectId}` },
          { label: "Plugins", href: `/dashboard/projects/${projectId}/plugins` },
          { label: "Showcase & Lists" },
        ]}
        title="Showcase & Lists"
        description="Display portfolio work, product catalogs, service offerings, or portfolio companies with 12 switchable layouts."
        actions={
          firstPageId ? (
            <Link
              href={`/dashboard/projects/${projectId}/pages/${firstPageId}`}
              className="inline-flex h-11 items-center gap-2 rounded-input bg-primary px-5 text-sm font-semibold text-on-primary transition-colors hover:bg-primary-hover"
            >
              <Sparkles size={16} strokeWidth={1.75} aria-hidden />
              Open Visual Editor
            </Link>
          ) : undefined
        }
      />

      {!active ? (
        <InfoBox variant="warning" className="mb-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>
              The Showcase &amp; Lists plugin is currently off for this project. Turn it on so your
              sections publish live.
            </span>
            <Link
              href={`/dashboard/projects/${projectId}/plugins?enable=showcase`}
              className="inline-flex h-9 items-center rounded-input border border-current px-3 text-sm font-semibold"
            >
              Turn on in Plugins
            </Link>
          </div>
        </InfoBox>
      ) : null}

      <div className="grid grid-cols-1 gap-4 min-[840px]:grid-cols-3">
        <AppCard className="p-5">
          <p className="text-sm text-text-muted">Status</p>
          <div className="mt-1 flex items-center gap-2">
            <Badge variant={active ? "live" : "neutral"}>{active ? "Active" : "Off"}</Badge>
            <span className="text-sm text-text-muted">
              {active ? "Visible on published pages" : "Hidden on live site"}
            </span>
          </div>
        </AppCard>
        <AppCard className="p-5">
          <p className="text-sm text-text-muted">Showcase sections</p>
          <p className="mt-1 text-2xl font-bold text-text">{blocks.length}</p>
        </AppCard>
        <AppCard className="p-5">
          <p className="text-sm text-text-muted">Available layouts</p>
          <p className="mt-1 text-2xl font-bold text-text">{SHOWCASE_LAYOUTS.length}</p>
        </AppCard>
      </div>

      <section className="mt-8">
        <h2 className="text-lg font-semibold text-text">Showcase blocks on your pages</h2>
        {blocks.length === 0 ? (
          <AppCard className="mt-3 p-6">
            <p className="text-sm text-text-muted">
              No showcase sections added yet. Open any page in the Visual Editor, click{" "}
              <strong className="font-semibold text-text">Add section → Showcase &amp; Lists</strong>,
              or pick a starter preset (Portfolio, Products, Services, or Companies).
            </p>
            {firstPageId ? (
              <Link
                href={`/dashboard/projects/${projectId}/pages/${firstPageId}`}
                className="mt-4 inline-flex h-10 items-center gap-2 rounded-input border border-border-strong bg-surface px-4 text-sm font-semibold text-text hover:bg-surface-muted"
              >
                <LayoutGrid size={16} strokeWidth={1.75} aria-hidden />
                Edit homepage
              </Link>
            ) : null}
          </AppCard>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-3 min-[740px]:grid-cols-2">
            {blocks.map((blk) => {
              const layoutMeta = LAYOUT_LABEL.get(blk.layout);
              return (
                <AppCard key={`${blk.pageId}-${blk.blockId}`} className="flex flex-col justify-between p-5">
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                          {blk.pageTitle} ({blk.path})
                        </p>
                        <h3 className="mt-1 text-base font-semibold text-text">{blk.heading}</h3>
                      </div>
                      <Badge variant="neutral">{blk.itemCount} items</Badge>
                    </div>
                    <p className="mt-2 text-sm text-text-muted">
                      Layout:{" "}
                      <strong className="font-medium text-text">
                        {layoutMeta?.label ?? blk.layout}
                      </strong>
                    </p>
                  </div>
                  <div className="mt-4 pt-3 border-t border-border">
                    <Link
                      href={`/dashboard/projects/${projectId}/pages/${blk.pageId}`}
                      className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
                    >
                      Edit in Visual Editor
                      <ArrowUpRight size={15} strokeWidth={1.75} aria-hidden />
                    </Link>
                  </div>
                </AppCard>
              );
            })}
          </div>
        )}
      </section>

      <section className="mt-10">
        <h2 className="text-lg font-semibold text-text">Starter presets</h2>
        <p className="mt-1 text-sm text-text-muted">
          Choose a preset inside the Visual Editor inspector to prefill cards, filters, and formatting.
        </p>
        <div className="mt-3 grid grid-cols-1 gap-4 min-[640px]:grid-cols-2">
          {SHOWCASE_PRESETS.map((preset) => (
            <AppCard key={preset.id} className="p-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-text">{preset.label}</h3>
                <span className="text-xs font-semibold text-text-muted">
                  Default: {LAYOUT_LABEL.get(preset.defaultLayout)?.label ?? preset.defaultLayout}
                </span>
              </div>
              <p className="mt-1.5 text-sm text-text-muted">{preset.description}</p>
              <p className="mt-3 text-xs text-text-muted">
                {preset.items.length} sample entries · {preset.heading}
              </p>
            </AppCard>
          ))}
        </div>
      </section>

      <section className="mt-10">
        <div className="flex items-center gap-2">
          <Layers size={18} strokeWidth={1.75} className="text-primary" aria-hidden />
          <h2 className="text-lg font-semibold text-text">12 Switchable Display Layouts</h2>
        </div>
        <p className="mt-1 text-sm text-text-muted">
          Any showcase section can switch instantly between these layouts without re-entering your items.
        </p>
        <div className="mt-4 grid grid-cols-1 gap-3 min-[640px]:grid-cols-2 min-[1024px]:grid-cols-3">
          {SHOWCASE_LAYOUTS.map((layout, idx) => (
            <AppCard key={layout.id} className="p-4">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-bold tabular-nums text-primary">
                  {String(idx + 1).padStart(2, "0")}
                </span>
                <span className="text-[11px] font-medium text-text-muted">{layout.bestFor}</span>
              </div>
              <h3 className="mt-1.5 text-sm font-semibold text-text">{layout.label}</h3>
              <p className="mt-1 text-xs leading-relaxed text-text-muted">{layout.description}</p>
            </AppCard>
          ))}
        </div>
      </section>
    </AppPage>
  );
}
