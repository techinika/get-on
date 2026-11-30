"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentTeam } from "@/lib/team";
import { asDomainError } from "@/lib/domains/errors";
import {
  DomainService,
  type DomainValidationReport,
} from "@/lib/domains/service";
import { can } from "@/lib/permissions";

export type TeamDomainResult = { ok: true } | { ok: false; error: string };

export type TeamValidationSummary = {
  total: number;
  live: number;
  fixedCount: number;
  issueCount: number;
  results: {
    domainId: string;
    displayName: string;
    status: string;
    fixed: string[];
    issues: string[];
  }[];
};

function canManage(role: string): boolean {
  return can(role as "owner" | "admin" | "editor" | "viewer", "site.domains");
}

export async function attachDomainAction(
  domainId: string,
  projectId: string,
): Promise<TeamDomainResult> {
  const current = await getCurrentTeam();
  if (!current) return { ok: false, error: "Please sign in again." };
  if (!canManage(current.team.role)) {
    return { ok: false, error: "Only owners and admins can change domains." };
  }

  const supabase = await createClient();
  const [{ data: project }, { data: domain }] = await Promise.all([
    supabase
      .from("projects")
      .select("id")
      .eq("id", projectId)
      .eq("team_id", current.team.teamId)
      .is("deleted_at", null)
      .maybeSingle(),
    supabase
      .from("domains")
      .select("id, project_id")
      .eq("id", domainId)
      .eq("team_id", current.team.teamId)
      .neq("status", "removed")
      .maybeSingle(),
  ]);
  if (!project || !domain) {
    return { ok: false, error: "We could not find that domain or website." };
  }
  if (domain.project_id) {
    return { ok: false, error: "That domain is already used by a website." };
  }

  try {
    await new DomainService({ supabase }).reassignDomain(domainId, projectId);
  } catch (error) {
    return { ok: false, error: asDomainError(error).message };
  }

  revalidatePath("/dashboard/domains");
  revalidatePath(`/dashboard/projects/${projectId}/settings/address`);
  revalidatePath(`/dashboard/projects/${projectId}`);
  return { ok: true };
}

export async function validateTeamDomainAction(
  domainId: string,
): Promise<{ ok: true; report: DomainValidationReport } | { ok: false; error: string }> {
  const current = await getCurrentTeam();
  if (!current) return { ok: false, error: "Please sign in again." };
  if (!canManage(current.team.role)) {
    return { ok: false, error: "Only owners and admins can validate domains." };
  }

  const supabase = await createClient();
  const { data: domain } = await supabase
    .from("domains")
    .select("id, project_id")
    .eq("id", domainId)
    .eq("team_id", current.team.teamId)
    .neq("status", "removed")
    .maybeSingle();
  if (!domain) {
    return { ok: false, error: "We could not find that domain." };
  }

  try {
    const report = await new DomainService({ supabase }).validateAndFixDomain(
      domainId,
      { actor: "owner" },
    );
    revalidatePath("/dashboard/domains");
    if (domain.project_id) {
      revalidatePath(`/dashboard/projects/${domain.project_id}/settings/address`);
      revalidatePath(
        `/dashboard/projects/${domain.project_id}/settings/address/domains/${domainId}`,
      );
    }
    return { ok: true, report };
  } catch (error) {
    return { ok: false, error: asDomainError(error).message };
  }
}

export async function validateTeamDomainsAction(): Promise<
  | { ok: true; summary: TeamValidationSummary }
  | { ok: false; error: string }
> {
  const current = await getCurrentTeam();
  if (!current) return { ok: false, error: "Please sign in again." };
  if (!canManage(current.team.role)) {
    return { ok: false, error: "Only owners and admins can validate domains." };
  }

  const supabase = await createClient();
  const { data: domainRows, error } = await supabase
    .from("domains")
    .select("id, display_name, registrable, project_id")
    .eq("team_id", current.team.teamId)
    .neq("status", "removed")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) {
    return { ok: false, error: "Could not load your domains right now." };
  }

  const service = new DomainService({ supabase });
  const results: TeamValidationSummary["results"] = [];
  const projectIds = new Set<string>();

  for (const row of domainRows ?? []) {
    const domainId = String(row.id);
    if (row.project_id) projectIds.add(String(row.project_id));
    try {
      const report = await service.validateAndFixDomain(domainId, {
        actor: "owner",
      });
      results.push({
        domainId,
        displayName: report.domain.displayName,
        status: report.domain.status,
        fixed: report.fixed,
        issues: report.issues,
      });
    } catch (err) {
      results.push({
        domainId,
        displayName: String(row.display_name || row.registrable || domainId),
        status: "error",
        fixed: [],
        issues: [asDomainError(err).message],
      });
    }
  }

  revalidatePath("/dashboard/domains");
  for (const projectId of projectIds) {
    revalidatePath(`/dashboard/projects/${projectId}/settings/address`);
  }

  return {
    ok: true,
    summary: {
      total: results.length,
      live: results.filter((item) => item.status === "live").length,
      fixedCount: results.filter((item) => item.fixed.length > 0).length,
      issueCount: results.filter((item) => item.issues.length > 0).length,
      results,
    },
  };
}
