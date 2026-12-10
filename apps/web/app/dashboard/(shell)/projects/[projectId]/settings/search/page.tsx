import Link from "next/link";
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getCurrentTeam } from "@/lib/team";
import { AppCard } from "@/components/app/card";
import { SettingsPageHeader } from "@/components/settings/settings-page-header";
import { primaryAddress, readPublishConfig } from "@/lib/publishing/config";
import { publicMediaUrl } from "@/lib/media";
import { runSeoChecks, scoreSeoChecks, type SeoCheck } from "@/lib/settings/seo-checks";
import { SearchForm } from "./search-form";

type Params = { params: Promise<{ projectId: string }> };

function resolveCheckHref(fixHref: string | undefined, projectId: string): string | null {
  switch (fixHref) {
    case "pages":
      return `/dashboard/projects/${projectId}/pages`;
    case "media":
      return `/dashboard/projects/${projectId}/images`;
    case "sitemap":
      return `/dashboard/projects/${projectId}/settings/sitemap`;
    case "search":
      return "#site-title";
    default:
      return null;
  }
}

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
  let seoChecks: SeoCheck[] = [];
  let seoScore: { passed: number; total: number; pct: number } | null = null;

  if (current) {
    const supabase = await createClient();
    const [{ data: project }, { data: settings }, { data: mediaRows }, { data: pageRows }] =
      await Promise.all([
        supabase
          .from("projects")
          .select("name, subdomain, primary_host")
          .eq("id", projectId)
          .eq("team_id", current.team.teamId)
          .maybeSingle(),
        supabase
          .from("project_settings")
          .select(
            "seo_site_title, seo_description, seo_title_format, twitter_handle, social_image_url, search_indexing, sitemap_checked_at, verification",
          )
          .eq("project_id", projectId)
          .maybeSingle(),
        supabase
          .from("media")
          .select("id, path, alt, mime")
          .eq("project_id", projectId)
          .is("deleted_at", null)
          .order("created_at", { ascending: false })
          .limit(100),
        supabase
          .from("pages")
          .select("id, title, seo_title, seo_description, hide_from_search, is_hidden, is_homepage, path")
          .eq("project_id", projectId)
          .order("position", { ascending: true }),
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
    const imageRows = (mediaRows ?? []).filter(
      (row) => !String(row.mime ?? "").startsWith("video/"),
    );
    mediaOptions = imageRows.slice(0, 40).map((row) => ({
      id: String(row.id),
      url: publicMediaUrl(String(row.path)),
      label:
        String(row.alt ?? "").trim() ||
        String(row.path).split("/").pop() ||
        "Uploaded picture",
    }));

    const missingAltCount = imageRows.filter((row) => !String(row.alt ?? "").trim()).length;
    const verification =
      settings?.verification && typeof settings.verification === "object"
        ? (settings.verification as Record<string, unknown>)
        : {};
    const gscConfirmed = Boolean(
      (typeof verification.gscTag === "string" && verification.gscTag.trim()) ||
        (typeof verification.gscFile === "string" && verification.gscFile.trim()) ||
        verification.gscConfirmed === true,
    );

    seoChecks = runSeoChecks({
      siteTitle: settings?.seo_site_title,
      siteDescription: settings?.seo_description,
      socialImageUrl: settings?.social_image_url,
      pages: (pageRows ?? []).map((p) => ({
        id: String(p.id),
        title: p.title,
        seoTitle: p.seo_title,
        seoDescription: p.seo_description,
        noindex: Boolean(p.hide_from_search),
        isHidden: Boolean(p.is_hidden),
        isHome: Boolean(p.is_homepage),
        path: p.path,
      })),
      missingAltCount,
      allowIndexing: settings?.search_indexing !== false,
      sitemapCheckedAt: settings?.sitemap_checked_at ?? null,
      googleSearchConsoleConfirmed: gscConfirmed,
    });
    seoScore = scoreSeoChecks(seoChecks);
  }

  return (
    <div className="flex flex-col gap-6">
      <SettingsPageHeader
        title="Search appearance"
        description="Control how your website looks in Google and when someone shares your link."
        timing="publish"
      />
      {seoScore && seoChecks.length > 0 ? (
        <AppCard className="max-w-[760px] p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[17px] font-semibold text-text">SEO readiness</h2>
              <p className="mt-0.5 text-[14px] text-text-muted">
                {seoScore.passed} of {seoScore.total} checks passing ({seoScore.pct}%)
              </p>
            </div>
            <span className="text-[15px] font-semibold text-text">{seoScore.pct}%</span>
          </div>
          <ul className="mt-4 divide-y divide-border">
            {seoChecks.map((check) => {
              const href = check.status !== "ok" ? resolveCheckHref(check.fixHref, projectId) : null;
              const Icon =
                check.status === "ok"
                  ? CheckCircle2
                  : check.status === "bad"
                    ? AlertCircle
                    : check.status === "warn"
                      ? AlertTriangle
                      : Info;
              const iconClass =
                check.status === "ok"
                  ? "text-success"
                  : check.status === "bad"
                    ? "text-danger-text"
                    : check.status === "warn"
                      ? "text-warning"
                      : "text-text-muted";
              return (
                <li
                  key={check.id}
                  className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                >
                  <div className="flex items-start gap-2.5">
                    <Icon size={17} className={`mt-0.5 shrink-0 ${iconClass}`} aria-hidden />
                    <div>
                      <p className="text-[14px] font-medium text-text">{check.title}</p>
                      {check.detail ? (
                        <p className="text-[13px] text-text-muted">{check.detail}</p>
                      ) : null}
                    </div>
                  </div>
                  {href ? (
                    href.startsWith("#") ? (
                      <a
                        href={href}
                        className="shrink-0 text-[13px] font-medium text-primary underline hover:opacity-80"
                      >
                        Fix
                      </a>
                    ) : (
                      <Link
                        href={href}
                        className="shrink-0 text-[13px] font-medium text-primary underline hover:opacity-80"
                      >
                        Review
                      </Link>
                    )
                  ) : null}
                </li>
              );
            })}
          </ul>
        </AppCard>
      ) : null}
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
