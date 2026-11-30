import { createAdminClient } from "@/lib/supabase/admin";
import { DomainService } from "@/lib/domains/service";
import type {
  DomainDiagnosticReport,
  DomainValidationReport,
} from "@/lib/domains/service";

export type DomainActionResult = { ok: true } | { ok: false; error: string };

export type AdminBatchValidationItem = {
  domainId: string;
  displayName: string;
  beforeStatus: string;
  afterStatus: string;
  fixed: string[];
  issues: string[];
  error?: string;
};

export type AdminBatchValidationSummary = {
  total: number;
  live: number;
  fixedDomains: number;
  domainsWithIssues: number;
  failed: number;
  results: AdminBatchValidationItem[];
};

/**
 * Privileged domain operations. Provider calls and KV pointer writes need the
 * service role, but no customer content is read or returned. Staff screens call
 * these through server actions that check permissions first.
 */
export function canSimulatePlanLapse(): boolean {
  return (
    process.env.NODE_ENV !== "production" ||
    process.env.DOMAINS_ALLOW_SIMULATION === "true"
  );
}

async function domainRow(domainId: string) {
  const admin = createAdminClient();
  const { data } = await admin
    .from("domains")
    .select("id, project_id, status, review_state")
    .eq("id", domainId)
    .maybeSingle();
  return { admin, domain: data };
}

async function hostRow(hostnameId: string) {
  const admin = createAdminClient();
  const { data } = await admin
    .from("domain_hostnames")
    .select("id, domain_id, project_id, hostname, role, provider_id")
    .eq("id", hostnameId)
    .maybeSingle();
  return { admin, host: data };
}

export async function recheckDomain(domainId: string): Promise<DomainActionResult> {
  const { admin, domain } = await domainRow(domainId);
  if (!domain) return { ok: false, error: "We could not find that domain." };
  await new DomainService({ supabase: admin }).checkDomain(domainId);
  return { ok: true };
}

export async function diagnoseDomain(domainId: string): Promise<{
  ok: true;
  report: DomainDiagnosticReport;
} | { ok: false; error: string }> {
  const { admin, domain } = await domainRow(domainId);
  if (!domain) return { ok: false, error: "We could not find that domain." };
  const report = await new DomainService({ supabase: admin }).diagnoseDomain(domainId);
  return { ok: true, report };
}

export async function validateDomain(domainId: string): Promise<
  | { ok: true; report: DomainValidationReport }
  | { ok: false; error: string }
> {
  const { admin, domain } = await domainRow(domainId);
  if (!domain) return { ok: false, error: "We could not find that domain." };
  const report = await new DomainService({ supabase: admin }).validateAndFixDomain(
    domainId,
    { actor: "admin" },
  );
  return { ok: true, report };
}

export async function validateAllDomains(
  options: { scope?: "all" | "issues" } = {},
): Promise<
  | { ok: true; summary: AdminBatchValidationSummary }
  | { ok: false; error: string }
> {
  const admin = createAdminClient();
  const scope = options.scope === "issues" ? "issues" : "all";
  let query = admin
    .from("domains")
    .select("id, display_name, registrable, status")
    .neq("status", "removed")
    .order("updated_at", { ascending: true })
    .limit(200);

  if (scope === "issues") {
    query = query.in("status", [
      "draft",
      "awaiting_txt",
      "verified",
      "connecting",
      "attention",
      "stalled",
      "plan_lapsed",
    ]);
  }

  const { data, error } = await query;
  if (error) {
    return { ok: false, error: "Could not load domains to validate." };
  }

  const service = new DomainService({ supabase: admin });
  const results: AdminBatchValidationItem[] = [];
  let failed = 0;

  for (const row of data ?? []) {
    const domainId = String(row.id);
    const displayName = String(row.display_name || row.registrable || domainId);
    const beforeStatus = String(row.status ?? "unknown");
    try {
      const report = await service.validateAndFixDomain(domainId, {
        actor: "admin",
      });
      results.push({
        domainId,
        displayName,
        beforeStatus,
        afterStatus: report.domain.status,
        fixed: report.fixed,
        issues: report.issues,
      });
    } catch (err) {
      failed += 1;
      results.push({
        domainId,
        displayName,
        beforeStatus,
        afterStatus: beforeStatus,
        fixed: [],
        issues: [],
        error: err instanceof Error ? err.message : "Validation failed",
      });
    }
  }

  return {
    ok: true,
    summary: {
      total: results.length,
      live: results.filter((item) => item.afterStatus === "live").length,
      fixedDomains: results.filter((item) => item.fixed.length > 0).length,
      domainsWithIssues: results.filter((item) => item.issues.length > 0).length,
      failed,
      results,
    },
  };
}
export async function retryHostname(hostnameId: string): Promise<DomainActionResult & { domainId?: string }> {
  const { admin, host } = await hostRow(hostnameId);
  if (!host) return { ok: false, error: "We could not find that address." };
  await new DomainService({ supabase: admin }).refreshAddress(hostnameId);
  return { ok: true, domainId: String(host.domain_id) };
}

export async function reassignHostname(
  hostnameId: string,
  projectId: string,
  staffId: string,
): Promise<DomainActionResult & { domainId?: string }> {
  const { admin, host } = await hostRow(hostnameId);
  if (!host) return { ok: false, error: "We could not find that address." };
  const { data: project } = await admin
    .from("projects")
    .select("id")
    .eq("id", projectId)
    .is("deleted_at", null)
    .maybeSingle();
  if (!project) return { ok: false, error: "We could not find that website." };
  await new DomainService({ supabase: admin }).adminReassignHostname(
    hostnameId,
    projectId,
    staffId,
  );
  return { ok: true, domainId: String(host.domain_id) };
}

async function setPaused(domainId: string, paused: boolean): Promise<DomainActionResult> {
  const { admin, domain } = await domainRow(domainId);
  if (!domain) return { ok: false, error: "We could not find that domain." };
  const service = new DomainService({ supabase: admin });
  if (paused) await service.pauseDomain(domainId);
  else await service.resumeDomain(domainId);
  return { ok: true };
}

export function pauseDomain(domainId: string): Promise<DomainActionResult> {
  return setPaused(domainId, true);
}

export function resumeDomain(domainId: string): Promise<DomainActionResult> {
  return setPaused(domainId, false);
}

async function setPlanLapse(domainId: string, lapse: boolean): Promise<DomainActionResult> {
  if (!canSimulatePlanLapse()) {
    return { ok: false, error: "Not available in production." };
  }
  const { admin, domain } = await domainRow(domainId);
  if (!domain) return { ok: false, error: "We could not find that domain." };
  const service = new DomainService({ supabase: admin });
  if (lapse) await service.simulatePlanLapse(domainId);
  else await service.restorePlanLapse(domainId);
  return { ok: true };
}

export async function pauseDomainForPlan(domainId: string): Promise<DomainActionResult> {
  const { admin, domain } = await domainRow(domainId);
  if (!domain) return { ok: false, error: "We could not find that domain." };
  await new DomainService({ supabase: admin }).pauseDomainForPlan(domainId);
  return { ok: true };
}

export function simulatePlanLapse(domainId: string): Promise<DomainActionResult> {
  return setPlanLapse(domainId, true);
}

export function restorePlanLapse(domainId: string): Promise<DomainActionResult> {
  return setPlanLapse(domainId, false);
}

export async function deleteProviderHostname(
  hostnameId: string,
  confirmation: string,
): Promise<DomainActionResult & { domainId?: string }> {
  const { admin, host } = await hostRow(hostnameId);
  if (!host) return { ok: false, error: "We could not find that address." };
  if (!host.provider_id) {
    return { ok: false, error: "This address has no provider hostname." };
  }
  if (confirmation.trim() !== host.hostname) {
    return { ok: false, error: "Type the address exactly to confirm." };
  }
  await new DomainService({ supabase: admin }).deleteProviderHostname(hostnameId);
  return { ok: true, domainId: String(host.domain_id) };
}

export async function removeDomain(domainId: string): Promise<DomainActionResult> {
  const { admin, domain } = await domainRow(domainId);
  if (!domain) return { ok: false, error: "We could not find that domain." };
  await new DomainService({ supabase: admin }).removeDomain(domainId);
  return { ok: true };
}

export async function approveDomain(domainId: string): Promise<DomainActionResult> {
  const { admin, domain } = await domainRow(domainId);
  if (!domain) return { ok: false, error: "We could not find that domain." };
  const { error } = await admin
    .from("domains")
    .update({ review_state: "approved" })
    .eq("id", domainId);
  if (error) return { ok: false, error: "We could not save that." };
  await admin.from("domain_events").insert({
    domain_id: domainId,
    event: "review_approved",
    summary: "Domain approved by support",
  });
  return { ok: true };
}

export async function rejectDomain(
  domainId: string,
  reason: string,
): Promise<DomainActionResult> {
  const { admin, domain } = await domainRow(domainId);
  if (!domain) return { ok: false, error: "We could not find that domain." };
  await new DomainService({ supabase: admin }).blockDomain(domainId, reason);
  return { ok: true };
}
