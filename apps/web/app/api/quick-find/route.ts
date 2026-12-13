import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getCurrentTeam } from "@/lib/team";
import { rankItems, type QuickFindItem } from "@/lib/quick-find";
import {
  getCachedQuickFind,
  setCachedQuickFind,
  quickFindKey,
} from "@/lib/quick-find-cache";
import { isSubscribePluginEnabled } from "@/lib/subscribe/store";
import { isShowcasePluginEnabled } from "@/lib/showcase/store";

export const dynamic = "force-dynamic";

const GO_TO: QuickFindItem[] = [
  { id: "go-websites", title: "Websites", href: "/dashboard", icon: "link" },
  { id: "go-domains", title: "Domains", href: "/dashboard/domains", icon: "link" },
  { id: "go-connect-domain", title: "Connect a domain", href: "/dashboard/domains", icon: "link" },
  { id: "go-team", title: "Team", href: "/dashboard/team", icon: "link" },
  { id: "go-ai", title: "AI credits", href: "/dashboard/ai", icon: "link" },
  { id: "go-plan", title: "Plan and billing", href: "/dashboard/plan", icon: "link" },
  { id: "go-account", title: "Account", href: "/dashboard/account", icon: "link" },
  { id: "go-demo", title: "Request a demo", href: "/request-demo", icon: "link" },
];

/**
 * Quick find data source (spec §5.9). One lightweight request returns the
 * websites of the current team, the pages of the current project and the
 * "Go to" destinations.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const query = (url.searchParams.get("q") ?? "").trim();
  const projectId = url.searchParams.get("projectId");

  const current = await getCurrentTeam();
  if (!current) {
    return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  }

  const supabase = await createClient();

  const cacheKey = quickFindKey(current.team.teamId, projectId);
  let cached = getCachedQuickFind(cacheKey);
  if (!cached) {
    const { data: projects } = await supabase
      .from("projects")
      .select("id, name, subdomain")
      .eq("team_id", current.team.teamId)
      .order("created_at", { ascending: false });

    const websites: QuickFindItem[] = (projects ?? []).map((project) => ({
      id: project.id,
      title: project.name,
      detail: `${project.subdomain}.get-on.tech`,
      href: `/dashboard/projects/${project.id}`,
      icon: "website",
    }));

    let pages: QuickFindItem[] = [];
    let projectItems: QuickFindItem[] = [];
    if (projectId) {
      const [{ data: install }, subscribeEnabled, showcaseEnabled] = await Promise.all([
        supabase
          .from("plugin_installs")
          .select("state")
          .eq("project_id", projectId)
          .eq("plugin_id", "contact")
          .maybeSingle(),
        isSubscribePluginEnabled(supabase, projectId),
        isShowcasePluginEnabled(supabase, projectId),
      ]);

      projectItems = [
        {
          id: "project-address",
          title: "Address",
          detail: "Your web address and domains",
          href: `/dashboard/projects/${projectId}/settings/address`,
          icon: "link",
        },
        {
          id: "project-check-domain",
          title: "Check my domain",
          detail: "Check the connection records",
          href: `/dashboard/projects/${projectId}/settings/address`,
          icon: "link",
        },
        {
          id: "project-writing",
          title: "Writing style",
          detail: "How AI sounds when it writes for you",
          href: `/dashboard/projects/${projectId}/settings/writing`,
          icon: "link",
        },
        {
          id: "project-ai-history",
          title: "AI history",
          detail: "What AI wrote and what it cost",
          href: `/dashboard/projects/${projectId}/settings/ai-history`,
          icon: "link",
        },
        {
          id: "project-plugins",
          title: "Plugins",
          detail: "Add extra features",
          href: `/dashboard/projects/${projectId}/plugins`,
          icon: "link",
        },
      ];
      if (install?.state === "active") {
        projectItems.push({
          id: "project-messages",
          title: "Messages",
          detail: "Read what visitors sent",
          href: `/dashboard/projects/${projectId}/messages`,
          icon: "link",
        });
      }
      if (subscribeEnabled) {
        projectItems.push({
          id: "project-subscribers",
          title: "Subscribers",
          detail: "Manage subscribers & email campaigns",
          href: `/dashboard/projects/${projectId}/subscribers`,
          icon: "link",
        });
      }
      if (showcaseEnabled) {
        projectItems.push({
          id: "project-showcase",
          title: "Showcase & Lists",
          detail: "Portfolios, products, services & company cards",
          href: `/dashboard/projects/${projectId}/plugins/showcase`,
          icon: "link",
        });
      }

      const { data } = await supabase
        .from("pages")
        .select("id, title, path, project_id")
        .eq("project_id", projectId)
        .order("position", { ascending: true });

      pages = (data ?? []).map((page) => ({
        id: page.id,
        title: page.title,
        detail: page.path,
        href: `/dashboard/projects/${page.project_id}/pages/${page.id}`,
        icon: "page",
      }));
    }

    cached = { websites, pages, project: projectItems };
    setCachedQuickFind(cacheKey, cached);
  }

  return NextResponse.json({
    websites: rankItems(query, cached.websites),
    pages: rankItems(query, cached.pages),
    project: rankItems(query, cached.project ?? []),
    goTo: rankItems(query, GO_TO),
  });
}
