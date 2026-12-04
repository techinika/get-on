import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getShellData } from "@/lib/dashboard";
import { can } from "@/lib/permissions";
import { extractSubscribeData, isSubscribePluginEnabled } from "@/lib/subscribe/store";
import { SubscribersContent } from "@/components/project/subscribers-content";

export const metadata: Metadata = {
  title: "Subscribers",
};

type Props = { params: Promise<{ projectId: string }> };

export default async function SubscribersPage({ params }: Props) {
  const { projectId } = await params;
  const data = await getShellData();
  if (!data) redirect("/login");

  const supabase = await createClient();
  const { data: project } = await supabase
    .from("projects")
    .select("id, name, settings")
    .eq("id", projectId)
    .eq("team_id", data.currentTeam.id)
    .maybeSingle();

  if (!project) notFound();

  const enabled = await isSubscribePluginEnabled(supabase, projectId, project.settings);
  const store = extractSubscribeData(project.settings);

  return (
    <SubscribersContent
      projectId={project.id}
      projectName={project.name}
      teamName={data.currentTeam.name}
      enabled={enabled}
      canEdit={can(data.currentTeam.role, "site.settings")}
      initialSubscribers={store.subscribers}
      initialCampaigns={store.campaigns}
      settings={store.settings}
    />
  );
}
