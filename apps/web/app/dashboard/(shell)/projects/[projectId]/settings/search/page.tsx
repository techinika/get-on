import { createClient } from "@/lib/supabase/server";
import { getCurrentTeam } from "@/lib/team";
import { SettingsPageHeader } from "@/components/settings/settings-page-header";
import { primaryAddress, readPublishConfig } from "@/lib/publishing/config";
import { publicMediaUrl } from "@/lib/media";
import { SearchForm } from "./search-form";

type Params = { params: Promise<{ projectId: string }> };

export default async function SettingsPage({ params }: Params) {
  const { projectId } = await params;
  const current = await getCurrentTeam();
  let initial = {
    title: "",
    description: "",
    titleFormat: "{page} | {site}",
    twitterHandle: "",
    socialImageUrl: "",
    indexing: true,
  };
  let siteName = "";
  let siteUrl = "";
  let mediaOptions: Array<{ id: string; url: string; label: string }> = [];
  if (current) {
    const supabase = await createClient();
    const [{ data: project }, { data: settings }, { data: mediaRows }] = await Promise.all([
      supabase
        .from("projects")
        .select("name, subdomain, primary_host")
        .eq("id", projectId)
        .eq("team_id", current.team.teamId)
        .maybeSingle(),
      supabase
        .from("project_settings")
        .select("seo_site_title, seo_description, seo_title_format, twitter_handle, social_image_url, search_indexing")
        .eq("project_id", projectId)
        .maybeSingle(),
      supabase
        .from("media")
        .select("id, path, alt, mime")
        .eq("project_id", projectId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(40),
    ]);
    siteName = project?.name ?? "";
    if (project?.subdomain) {
      siteUrl = primaryAddress(
        readPublishConfig(),
        project.subdomain,
        project.primary_host,
      );
    }
    initial = {
      title: settings?.seo_site_title ?? "",
      description: settings?.seo_description ?? "",
      titleFormat: settings?.seo_title_format ?? "{page} | {site}",
      twitterHandle: settings?.twitter_handle ?? "",
      socialImageUrl: settings?.social_image_url ?? "",
      indexing: settings?.search_indexing !== false,
    };
    mediaOptions = (mediaRows ?? [])
      .filter((row) => !String(row.mime ?? "").startsWith("video/"))
      .map((row) => ({
        id: String(row.id),
        url: publicMediaUrl(String(row.path)),
        label: String(row.alt ?? "").trim() || String(row.path).split("/").pop() || "Uploaded picture",
      }));
  }

  return (
    <div>
      <SettingsPageHeader
        title="Search appearance"
        description="Control how your website looks in Google and when someone shares your link."
        timing="publish"
      />
      <SearchForm
        projectId={projectId}
        initial={initial}
        siteName={siteName}
        siteUrl={siteUrl}
        mediaOptions={mediaOptions}
      />
    </div>
  );
}
