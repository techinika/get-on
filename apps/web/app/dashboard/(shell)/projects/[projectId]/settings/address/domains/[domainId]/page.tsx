import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { can } from "@/lib/permissions";
import { getCurrentTeam, planLimits } from "@/lib/team";
import { readPublishConfig, siteAddress } from "@/lib/publishing/config";
import { DOMAIN_COLUMNS, HOSTNAME_COLUMNS, asDomain, asHostname } from "@/lib/domains/rows";
import { DohResolver } from "@/lib/domains/dns";
import {
  checkCaaRecords,
  checkHostnameDns,
  checkPrepareTxtRecords,
  type HostnameDnsCheck,
  type PrepareTxtCheck,
} from "@/lib/domains/diagnostics";
import { readDomainsConfig } from "@/lib/domains/config";
import type { Domain, DomainHostname } from "@/lib/domains/types";
import { DomainDetail } from "./domain-detail";

type Props = {
  params: Promise<{ projectId: string; domainId: string }>;
  searchParams: Promise<{ tab?: string }>;
};

export type DomainEventRow = {
  id: string;
  event: string;
  summary: string;
  created_at: string;
};

export default async function DomainDetailPage({ params, searchParams }: Props) {
  const { projectId, domainId } = await params;
  const { tab } = await searchParams;
  const current = await getCurrentTeam();
  if (!current) notFound();

  const supabase = await createClient();
  const { data: project } = await supabase
    .from("projects")
    .select("subdomain, status, redirect_free_address")
    .eq("id", projectId)
    .eq("team_id", current.team.teamId)
    .maybeSingle();
  if (!project) notFound();

  const { data: row } = await supabase
    .from("domains")
    .select(DOMAIN_COLUMNS)
    .eq("id", domainId)
    .eq("project_id", projectId)
    .neq("status", "removed")
    .maybeSingle();
  if (!row) notFound();

  const domain: Domain = asDomain(row);
  const { data: hostRows } = await supabase
    .from("domain_hostnames")
    .select(HOSTNAME_COLUMNS)
    .eq("domain_id", domain.id)
    .neq("status", "removed")
    .order("created_at", { ascending: true });
  const hosts: DomainHostname[] = (hostRows ?? []).map(asHostname);

  const { data: eventRows } = await supabase
    .from("domain_events")
    .select("id, event, summary, created_at")
    .eq("domain_id", domain.id)
    .order("created_at", { ascending: false })
    .limit(50);

  const mainHost = hosts.find((host) => host.role === "main") ?? hosts[0];
  const defaultTarget = readDomainsConfig().cnameTarget;
  const resolver = new DohResolver();
  const dnsChecks: HostnameDnsCheck[] =
    domain.status === "attention" ||
    domain.status === "stalled" ||
    domain.status === "connecting"
      ? (
          await Promise.all(
            hosts
              .filter(
                (host) =>
                  host.label !== "@" &&
                  !host.cnameSeen &&
                  host.status !== "active" &&
                  host.status !== "live",
              )
              .map((host) =>
                checkHostnameDns(
                  resolver,
                  host.hostname,
                  host.cnameTarget || defaultTarget,
                ).catch(() => null),
              ),
          )
        ).filter((check): check is HostnameDnsCheck => check != null)
      : [];

  const prepareTxtChecks: PrepareTxtCheck[] =
    domain.status === "connecting" ||
    domain.status === "attention" ||
    domain.status === "stalled"
      ? await checkPrepareTxtRecords(
          resolver,
          hosts.filter((host) => host.status !== "live"),
        ).catch(() => [])
      : [];

  const caa =
    domain.status === "attention" || domain.status === "stalled"
      ? await checkCaaRecords(
          resolver,
          mainHost?.hostname ?? domain.registrable,
          domain.registrable,
        ).catch(() => null)
      : null;

  const { data: settings } = await supabase
    .from("project_settings")
    .select("auto_publish_on_domain")
    .eq("project_id", projectId)
    .maybeSingle();

  const freeUrl = project.subdomain
    ? siteAddress(readPublishConfig(), project.subdomain)
    : "";

  const [{ data: projectRows }, { data: domainRows }] = await Promise.all([
    supabase
      .from("projects")
      .select("id, name")
      .eq("team_id", current.team.teamId)
      .is("deleted_at", null)
      .order("name", { ascending: true }),
    supabase
      .from("domains")
      .select("project_id, status")
      .eq("team_id", current.team.teamId)
      .neq("status", "removed"),
  ]);
  const limit = planLimits(current.team.planId).customDomainsPerSite;
  const counts = new Map<string, number>();
  for (const row of domainRows ?? []) {
    if (!row.project_id) continue;
    if (["draft", "removed", "failed", "plan_lapsed"].includes(String(row.status))) {
      continue;
    }
    const id = String(row.project_id);
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const websites = (projectRows ?? [])
    .filter((row) => String(row.id) !== projectId)
    .map((row) => ({
      id: String(row.id),
      name: String(row.name),
      room: (counts.get(String(row.id)) ?? 0) < limit,
    }))
    .filter((row) => row.room);

  return (
    <DomainDetail
      projectId={projectId}
      domain={domain}
      hosts={hosts}
      events={(eventRows ?? []) as DomainEventRow[]}
      freeUrl={freeUrl}
      redirectFreeAddress={project.redirect_free_address !== false}
      autoPublish={settings?.auto_publish_on_domain !== false}
      caa={caa}
      dnsChecks={dnsChecks}
      prepareTxtChecks={prepareTxtChecks}
      published={project.status === "published"}
      websites={websites.map(({ id, name }) => ({ id, name }))}
      canManage={can(current.team.role, "site.domains")}
      tab={tab === "settings" || tab === "activity" ? tab : "overview"}
    />
  );
}
