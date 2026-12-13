import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { collectContentBlocks } from "@get-on/blocks";
import { createClient } from "@/lib/supabase/server";
import { getShellData } from "@/lib/dashboard";
import { isShowcasePluginEnabled } from "@/lib/showcase/store";
import {
  ShowcaseOverview,
  type ShowcaseBlockSummary,
} from "@/components/project/showcase-overview";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Showcase & Lists",
};

type Props = { params: Promise<{ projectId: string }> };

function collectShowcaseBlocks(
  pages: Array<{ id: string; title: string; path: string; blocks: unknown }>,
): ShowcaseBlockSummary[] {
  const out: ShowcaseBlockSummary[] = [];
  for (const page of pages) {
    for (const block of collectContentBlocks(page.blocks)) {
      if (block.type !== "showcase") continue;
      const props = (block.props ?? {}) as Record<string, unknown>;
      const items = Array.isArray(props.items) ? props.items : [];
      out.push({
        pageId: page.id,
        pageTitle: page.title,
        path: page.path,
        blockId: block.id || "showcase",
        heading:
          typeof props.heading === "string" && props.heading.trim()
            ? props.heading.trim()
            : "Untitled showcase",
        layout:
          typeof props.layout === "string" && props.layout.trim()
            ? props.layout.trim()
            : "cards-grid",
        itemCount: items.length,
      });
    }
  }
  return out;
}

export default async function ShowcasePluginPage({ params }: Props) {
  const { projectId } = await params;
  const data = await getShellData();
  if (!data) redirect("/login");

  const supabase = await createClient();
  const { data: project } = await supabase
    .from("projects")
    .select("id, name, team_id, settings")
    .eq("id", projectId)
    .eq("team_id", data.currentTeam.id)
    .maybeSingle();
  if (!project) notFound();

  const [{ data: pages }, active] = await Promise.all([
    supabase
      .from("pages")
      .select("id, title, path, blocks, is_homepage")
      .eq("project_id", projectId)
      .order("position", { ascending: true }),
    isShowcasePluginEnabled(supabase, projectId, project.settings),
  ]);

  const pageRows = (pages ?? []) as Array<{
    id: string;
    title: string;
    path: string;
    blocks: unknown;
    is_homepage?: boolean;
  }>;
  const home = pageRows.find((p) => p.is_homepage) ?? pageRows[0] ?? null;

  return (
    <ShowcaseOverview
      projectId={project.id}
      projectName={project.name}
      teamName={data.currentTeam.name}
      active={active}
      firstPageId={home?.id ?? null}
      blocks={collectShowcaseBlocks(pageRows)}
    />
  );
}
