import type { Metadata } from "next";
import { GenerationProgress } from "@/components/agent/generation-progress";
import { notFound, redirect } from "next/navigation";
import { Eye, Pencil } from "lucide-react";
import Link from "next/link";
import { AppPage } from "@/components/app/app-page";
import { PageHeader } from "@/components/app/page-header";
import { AppCard } from "@/components/app/card";
import { InfoBox } from "@/components/app/info-box";
import { StatCard } from "@/components/app/stat-card";
import { PublishCard } from "@/components/project/publish-card";
import { OpenHelpButton } from "@/components/app/open-help-button";
import { buttonVariants } from "@/components/ui/button";
import { Checklist } from "@/components/project/checklist";
import { createClient } from "@/lib/supabase/server";
import { getShellData } from "@/lib/dashboard";
import { planLimits } from "@/lib/team";
import { primaryAddress, readPublishConfig } from "@/lib/publishing/config";
import { siteStateOf } from "@/lib/publishing/status";
import { friendlyError } from "@/lib/errors";
import { collectContentBlocks, countSampleBlocks } from "@get-on/blocks";
import { extractSubscribeData, isSubscribePluginEnabled } from "@/lib/subscribe/store";

export const metadata: Metadata = {
  title: "Overview",
};

type Params = {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<{ ai?: string; code?: string }>;
};

type ProjectRow = {
  id: string;
  name: string;
  subdomain: string;
  status: string;
  primary_host: string | null;
  settings: unknown;
  review_state: string | null;
  suspended_at: string | null;
};

type ProjectSettings = {
  contact?: { phone?: string; email?: string; address?: string };
  logoData?: string | null;
};

export default async function OverviewPage({ params, searchParams }: Params) {
  const [{ projectId }, query] = await Promise.all([params, searchParams]);
  const data = await getShellData();
  if (!data) {
    redirect("/login");
  }

  const supabase = await createClient();
  const { data: row } = await supabase
    .from("projects")
    .select("id, name, subdomain, status, primary_host, settings, review_state, suspended_at")
    .eq("id", projectId)
    .eq("team_id", data.currentTeam.id)
    .maybeSingle();

  const project = row as ProjectRow | null;
  if (!project) {
    notFound();
  }

  const { data: pages } = await supabase
    .from("pages")
    .select("id, title, is_homepage, blocks")
    .eq("project_id", projectId);

  const { data: livePublish } = await supabase
    .from("publishes")
    .select("id, created_at, live_at")
    .eq("project_id", projectId)
    .eq("status", "live")
    .maybeSingle();

  const { data: hasChanges } = await supabase.rpc("project_has_unpublished_changes", {
    p_project_id: projectId,
  });

  const { data: contactInstall } = await supabase
    .from("plugin_installs")
    .select("state")
    .eq("project_id", projectId)
    .eq("plugin_id", "contact")
    .maybeSingle();

  const { count: unreadMessages } = await supabase
    .from("contact_messages")
    .select("id", { count: "exact", head: true })
    .eq("project_id", projectId)
    .eq("status", "new");

  const { data: projectSettingsRow } = await supabase
    .from("project_settings")
    .select("seo_site_title, seo_description, ga")
    .eq("project_id", projectId)
    .maybeSingle();

  const searchDone = Boolean(
    (projectSettingsRow?.seo_site_title ?? "").trim() ||
      (projectSettingsRow?.seo_description ?? "").trim(),
  );
  const gaConfig =
    projectSettingsRow?.ga && typeof projectSettingsRow.ga === "object"
      ? (projectSettingsRow.ga as { enabled?: boolean; measurementId?: string | null })
      : null;
  const analyticsDone = Boolean(gaConfig?.enabled && (gaConfig.measurementId ?? "").trim());

  const pageRows = pages ?? [];
  const homepage = pageRows.find((page) => page.is_homepage) ?? pageRows[0] ?? null;
  const plan = planLimits(data.currentTeam.planId);

  const settings = (project.settings ?? {}) as ProjectSettings;
  const contact = settings.contact ?? {};
  const detailsDone = Boolean(
    (contact.phone ?? "").trim() ||
      (contact.email ?? "").trim() ||
      (contact.address ?? "").trim() ||
      settings.logoData,
  );

  const used = pageRows.length;
  const address = primaryAddress(
    readPublishConfig(),
    project.subdomain,
    project.primary_host,
  );
  const hasLiveVersion = Boolean(livePublish);
  const siteState = siteStateOf({
    published: project.status === "published",
    hasLiveVersion,
    hasChanges: hasChanges === true,
    reviewState: project.review_state,
    suspendedAt: project.suspended_at,
  });

  const homepageReady = homepage
    ? collectContentBlocks(homepage.blocks).length > 0
    : false;
  const contactEnabled = contactInstall?.state === "active";
  const subscribeEnabled = await isSubscribePluginEnabled(supabase, projectId, project.settings);
  const activeSubscriberCount = extractSubscribeData(project.settings).subscribers.filter(
    (s) => s.status === "active",
  ).length;
  const contactFormCount = pageRows.reduce(
    (total, page) =>
      total +
      collectContentBlocks(page.blocks).filter(
        (block) => block.type === "contact-form",
      ).length,
    0,
  );
  const hasContactForm = contactFormCount > 0;
  const sampleContentCount = pageRows.reduce(
    (total, page) => total + countSampleBlocks(page.blocks),
    0,
  );

  return (
    <AppPage width="default">
      <PageHeader
        breadcrumbs={[
          { label: data.currentTeam.name, href: "/dashboard" },
          { label: project.name },
        ]}
        title="Overview"
        description="Here is what to do next to get your website ready."
        actions={
          <>
            <Link
              href={
                homepage
                  ? `/dashboard/projects/${project.id}/pages/${homepage.id}`
                  : `/dashboard/projects/${project.id}/pages`
              }
              className={buttonVariants({ variant: "secondary", size: "md" })}
            >
              <Eye size={20} strokeWidth={1.75} aria-hidden />
              Preview
            </Link>
            {homepage ? (
              <Link
                href={`/dashboard/projects/${project.id}/pages/${homepage.id}`}
                className={buttonVariants({ variant: "primary", size: "md" })}
              >
                <Pencil size={20} strokeWidth={1.75} aria-hidden />
                Edit homepage
              </Link>
            ) : null}
          </>
        }
      />

      <GenerationProgress key={project.id} projectId={project.id}/>
      {query.ai === "ready" ? (
        <InfoBox variant="success" className="mb-6">
          We wrote your first page with AI. You can change anything.
        </InfoBox>
      ) : query.ai === "failed" ? (
        <InfoBox variant="warning" className="mb-6">
          {query.code
            ? `${friendlyError(query.code)} We kept your starter pages with default copy so you can edit or retry AI writing.`
            : "AI writing was unavailable. We kept your starter pages with default copy so you can edit or retry anytime."}
        </InfoBox>
      ) : null}

      <div className="flex flex-col gap-6 min-[1024px]:grid min-[1024px]:grid-cols-[minmax(0,1fr)_280px] min-[1024px]:gap-6">
        <div className="order-1 min-[1024px]:col-start-1 min-[1024px]:row-start-1">
          <Checklist
            projectId={project.id}
            subdomain={project.subdomain}
            detailsDone={detailsDone}
            searchDone={searchDone}
            analyticsDone={analyticsDone}
            customDomainAllowed={plan.customDomainAllowed}
            customDomainLive={Boolean(project.primary_host)}
            homepageId={homepage?.id ?? null}
            contactEnabled={contactEnabled}
            hasContactForm={hasContactForm}
            published={project.status === "published"}
          />
        </div>

        <div className="order-3 min-[1024px]:col-start-1 min-[1024px]:row-start-2">
          <AppCard className="flex aspect-[16/10] max-h-[360px] w-full flex-col items-center justify-center bg-surface-muted">
            <Eye size={32} strokeWidth={1.75} aria-hidden className="text-text-muted" />
            <p className="mt-3 text-base text-text-muted">Your homepage preview will appear here</p>
          </AppCard>
        </div>

        <div className="order-2 flex flex-col gap-4 min-[1024px]:col-start-2 min-[1024px]:row-start-1 min-[1024px]:row-span-2">
          <PublishCard
            projectId={project.id}
            name={project.name}
            address={address}
            state={siteState}
            hasLiveVersion={hasLiveVersion}
            pagesCount={used}
            homepageReady={homepageReady}
            detailsReady={detailsDone}
            contactFormPluginOff={!contactEnabled && hasContactForm}
            sampleContentCount={sampleContentCount}
            lastPublishedAt={livePublish?.live_at ?? livePublish?.created_at ?? null}
          />

          <StatCard
            label="Pages"
            value={`${used} of ${plan.maxPagesPerSite ?? "unlimited"}`}
            progress={
              plan.maxPagesPerSite === null || plan.maxPagesPerSite === 0
                ? undefined
                : (used / plan.maxPagesPerSite) * 100
            }
            progressLabel="Pages used"
          />

          <StatCard
            label="Storage"
            value={`${Math.max(
              0,
              Math.round(((data.usage.storageBytes ?? 0) / (1024 * 1024)) * 10) / 10,
            )} MB of ${plan.storageMb} MB`}
          />

          {contactEnabled ? (
            <AppCard className="p-4">
              <p className="text-sm text-text-muted">Messages</p>
              <p className="text-stat-number text-text">
                {(unreadMessages ?? 0) > 0 ? `${unreadMessages} new` : "No new messages"}
              </p>
              <Link
                href={`/dashboard/projects/${project.id}/messages`}
                className="mt-2 inline-flex text-sm font-semibold text-primary hover:underline"
              >
                Open messages
              </Link>
            </AppCard>
          ) : null}

          {subscribeEnabled ? (
            <AppCard className="p-4">
              <p className="text-sm text-text-muted">Subscribers</p>
              <p className="text-stat-number text-text">
                {activeSubscriberCount === 1 ? "1 active" : `${activeSubscriberCount} active`}
              </p>
              <Link
                href={`/dashboard/projects/${project.id}/subscribers`}
                className="mt-2 inline-flex text-sm font-semibold text-primary hover:underline"
              >
                Manage subscribers
              </Link>
            </AppCard>
          ) : null}

          <AppCard className="p-4">
            <p className="text-sm font-semibold text-text">Visitors</p>
            <p className="mt-1 text-sm text-text-muted">Last 7 days</p>
            <Link
              href={`/dashboard/projects/${project.id}/visitors`}
              className="mt-2 inline-flex text-sm font-semibold text-primary hover:underline"
            >
              See all
            </Link>
          </AppCard>

          <AppCard className="p-4">
            <p className="text-sm font-semibold text-text">Backups</p>
            <p className="mt-1 text-sm text-text-muted">Safe copies of your website</p>
            <Link
              href={`/dashboard/projects/${project.id}/settings/backups`}
              className="mt-2 inline-flex text-sm font-semibold text-primary hover:underline"
            >
              All backups
            </Link>
          </AppCard>

          <AppCard className="bg-info-soft p-4">
            <p className="text-sm text-info-text">Stuck? We are happy to help.</p>
            <OpenHelpButton className="mt-2" />
          </AppCard>
        </div>
      </div>
    </AppPage>
  );
}
