import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getShellData } from "@/lib/dashboard";
import { collectContentBlocks } from "@get-on/blocks";
import { extractSubscribeData, isSubscribePluginEnabled } from "@/lib/subscribe/store";
import { SubscribeSettings, type SubscribeFormPage } from "@/components/project/subscribe-settings";

export const metadata: Metadata = {
  title: "Subscriptions",
};

type Props = { params: Promise<{ projectId: string }> };

function subscribeFormsOnPages(
  pages: Array<{ id: string; title: string; path: string; blocks: unknown }>,
): SubscribeFormPage[] {
  const found: SubscribeFormPage[] = [];
  for (const page of pages) {
    for (const block of collectContentBlocks(page.blocks)) {
      if (block.type !== "subscribe-form") continue;
      found.push({
        pageId: page.id,
        pageTitle: page.title,
        path: page.path,
        blockId: block.id || "subscribe",
      });
    }
  }
  return found;
}

export default async function SubscribePluginPage({ params }: Props) {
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
      .select("id, title, path, blocks")
      .eq("project_id", projectId)
      .order("position", { ascending: true }),
    isSubscribePluginEnabled(supabase, projectId, project.settings),
  ]);

  const store = extractSubscribeData(project.settings);

  return (
    <SubscribeSettings
      projectId={project.id}
      projectName={project.name}
      teamName={data.currentTeam.name}
      initialSettings={store.settings}
      formPages={subscribeFormsOnPages(
        (pages ?? []) as Array<{ id: string; title: string; path: string; blocks: unknown }>,
      )}
      active={active}
    />
  );
}
