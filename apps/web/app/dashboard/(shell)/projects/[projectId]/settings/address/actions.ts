"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentTeam } from "@/lib/team";
import { logTeamActivity } from "@/lib/activity/log";
import { asDomainError } from "@/lib/domains/errors";
import { can } from "@/lib/permissions";
import {
  DomainService,
  type DomainValidationReport,
} from "@/lib/domains/service";
import type { Domain, DomainHostname, HostnameMode, HostnameRole } from "@/lib/domains/types";

export type AddressResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

type Supabase = Awaited<ReturnType<typeof createClient>>;

function canManage(role: string): boolean {
  return can(role as "owner" | "admin" | "editor" | "viewer", "site.domains");
}

function messageFor(error: unknown): string {
  return asDomainError(error).message;
}

async function context(projectId: string) {
  const current = await getCurrentTeam();
  if (!current) return { error: "Please sign in again." as const };
  if (!canManage(current.team.role)) {
    return {
      error: "Only owners and admins can change domains." as const,
    };
  }
  const supabase = await createClient();
  const { data: project } = await supabase
    .from("projects")
    .select("id, name, subdomain, status, deleted_at")
    .eq("id", projectId)
    .eq("team_id", current.team.teamId)
    .maybeSingle();
  if (!project || project.deleted_at) {
    return { error: "We could not find that website." as const };
  }
  return { current, supabase, project };
}

function service(supabase: Supabase) {
  return new DomainService({ supabase });
}

function invalidate(projectId: string) {
  revalidatePath(`/dashboard/projects/${projectId}/settings/address`);
  revalidatePath(`/dashboard/projects/${projectId}/settings/address/connect`);
  revalidatePath(`/dashboard/projects/${projectId}`);
  revalidatePath("/dashboard/domains");
  revalidatePath("/dashboard/team/activity");
}

async function recordDomainActivity(
  ctx: {
    current: { team: { teamId: string }; user: { id: string; email?: string | null } };
    project: { id: string; name?: string | null };
  },
  input: {
    event: string;
    summary: string;
    target?: { type?: string | null; id?: string | null; name?: string | null } | null;
    meta?: Record<string, unknown>;
  },
) {
  await logTeamActivity({
    teamId: ctx.current.team.teamId,
    actor: { userId: ctx.current.user.id },
    event: input.event,
    category: "domain",
    summary: input.summary,
    project: { id: ctx.project.id, name: String(ctx.project.name ?? "Website") },
    target: input.target ?? null,
    meta: input.meta,
  });
}

export async function startDomainAction(
  projectId: string,
  domain: string,
): Promise<AddressResult<Domain>> {
  const ctx = await context(projectId);
  if ("error" in ctx) return { ok: false, error: ctx.error ?? "Please try again." };
  try {
    const created = await service(ctx.supabase).startDomain({
      projectId,
      domain,
    });
    const actor = ctx.current.user.email ?? "Someone";
    await recordDomainActivity(ctx, {
      event: "domain_added",
      summary: `${actor} started connecting ${created.displayName}`,
      target: { type: "domain", id: created.id, name: created.displayName },
    });
    invalidate(projectId);
    return { ok: true, data: created };
  } catch (error) {
    return { ok: false, error: messageFor(error) };
  }
}

export async function verifyDomainAction(
  projectId: string,
  domainId: string,
): Promise<AddressResult<{ status: string; domain: Domain }>> {
  const ctx = await context(projectId);
  if ("error" in ctx) return { ok: false, error: ctx.error ?? "Please try again." };
  try {
    const result = await service(ctx.supabase).verifyDomain(domainId);
    if (result.status === "found") {
      const actor = ctx.current.user.email ?? "Someone";
      await recordDomainActivity(ctx, {
        event: "domain_verified",
        summary: `${actor} verified ownership of ${result.domain.displayName}`,
        target: { type: "domain", id: result.domain.id, name: result.domain.displayName },
      });
    }
    invalidate(projectId);
    return { ok: true, data: { status: result.status, domain: result.domain } };
  } catch (error) {
    return { ok: false, error: messageFor(error) };
  }
}

export async function addAddressAction(
  projectId: string,
  domainId: string,
  label: string,
  role: HostnameRole,
  mode: HostnameMode,
): Promise<AddressResult<DomainHostname>> {
  const ctx = await context(projectId);
  if ("error" in ctx) return { ok: false, error: ctx.error ?? "Please try again." };
  try {
    const host = await service(ctx.supabase).addAddress({
      domainId,
      label,
      role,
      mode,
    });
    const actor = ctx.current.user.email ?? "Someone";
    await recordDomainActivity(ctx, {
      event: "domain_address_added",
      summary: `${actor} added address ${host.hostname}`,
      target: { type: "domain_hostname", id: host.id, name: host.hostname },
      meta: { role, mode },
    });
    invalidate(projectId);
    return { ok: true, data: host };
  } catch (error) {
    return { ok: false, error: messageFor(error) };
  }
}

export async function removeAddressAction(
  projectId: string,
  hostnameId: string,
): Promise<AddressResult<null>> {
  const ctx = await context(projectId);
  if ("error" in ctx) return { ok: false, error: ctx.error ?? "Please try again." };
  try {
    const { data: host } = await ctx.supabase
      .from("domain_hostnames")
      .select("hostname")
      .eq("id", hostnameId)
      .maybeSingle();
    await service(ctx.supabase).removeAddress(hostnameId);
    const actor = ctx.current.user.email ?? "Someone";
    await recordDomainActivity(ctx, {
      event: "domain_address_removed",
      summary: `${actor} removed address ${host?.hostname ?? "custom address"}`,
      target: { type: "domain_hostname", id: hostnameId, name: host?.hostname ?? null },
    });
    invalidate(projectId);
    return { ok: true, data: null };
  } catch (error) {
    return { ok: false, error: messageFor(error) };
  }
}

export async function refreshAddressAction(
  projectId: string,
  hostnameId: string,
): Promise<AddressResult<DomainHostname>> {
  const ctx = await context(projectId);
  if ("error" in ctx) return { ok: false, error: ctx.error ?? "Please try again." };
  try {
    const host = await service(ctx.supabase).refreshAddress(hostnameId);
    invalidate(projectId);
    return { ok: true, data: host };
  } catch (error) {
    return { ok: false, error: messageFor(error) };
  }
}

export async function checkDomainAction(
  projectId: string,
  domainId: string,
): Promise<AddressResult<Domain>> {
  const ctx = await context(projectId);
  if ("error" in ctx) return { ok: false, error: ctx.error ?? "Please try again." };
  try {
    const result = await service(ctx.supabase).checkDomain(domainId);
    invalidate(projectId);
    return { ok: true, data: result.domain };
  } catch (error) {
    return { ok: false, error: messageFor(error) };
  }
}

export async function validateDomainAction(
  projectId: string,
  domainId: string,
): Promise<AddressResult<DomainValidationReport>> {
  const ctx = await context(projectId);
  if ("error" in ctx) return { ok: false, error: ctx.error ?? "Please try again." };

  const { data: domainRow } = await ctx.supabase
    .from("domains")
    .select("id, display_name")
    .eq("id", domainId)
    .eq("project_id", projectId)
    .eq("team_id", ctx.current.team.teamId)
    .neq("status", "removed")
    .maybeSingle();
  if (!domainRow) {
    return { ok: false, error: "We could not find that domain on this website." };
  }

  try {
    const report = await service(ctx.supabase).validateAndFixDomain(domainId, {
      actor: "owner",
    });
    const actor = ctx.current.user.email ?? "Someone";
    await recordDomainActivity(ctx, {
      event: "domain_validated",
      summary: `${actor} ran validation on ${domainRow.display_name}`,
      target: { type: "domain", id: domainRow.id, name: domainRow.display_name },
    });
    invalidate(projectId);
    revalidatePath(`/dashboard/projects/${projectId}/settings/address/domains/${domainId}`);
    return { ok: true, data: report };
  } catch (error) {
    return { ok: false, error: messageFor(error) };
  }
}

export async function setMainAddressAction(
  projectId: string,
  hostnameId: string,
): Promise<AddressResult<null>> {
  const ctx = await context(projectId);
  if ("error" in ctx) return { ok: false, error: ctx.error ?? "Please try again." };
  try {
    const { data: host } = await ctx.supabase
      .from("domain_hostnames")
      .select("hostname")
      .eq("id", hostnameId)
      .maybeSingle();
    await service(ctx.supabase).setMainAddress(hostnameId);
    const actor = ctx.current.user.email ?? "Someone";
    await recordDomainActivity(ctx, {
      event: "domain_primary_changed",
      summary: `${actor} set ${host?.hostname ?? "an address"} as primary`,
      target: { type: "domain_hostname", id: hostnameId, name: host?.hostname ?? null },
    });
    invalidate(projectId);
    return { ok: true, data: null };
  } catch (error) {
    return { ok: false, error: messageFor(error) };
  }
}

export async function removeDomainAction(
  projectId: string,
  domainId: string,
): Promise<AddressResult<null>> {
  const ctx = await context(projectId);
  if ("error" in ctx) return { ok: false, error: ctx.error ?? "Please try again." };
  try {
    const { data: domainRow } = await ctx.supabase
      .from("domains")
      .select("display_name")
      .eq("id", domainId)
      .maybeSingle();
    await service(ctx.supabase).removeDomain(domainId);
    const actor = ctx.current.user.email ?? "Someone";
    await recordDomainActivity(ctx, {
      event: "domain_removed",
      summary: `${actor} removed domain ${domainRow?.display_name ?? domainId}`,
      target: { type: "domain", id: domainId, name: domainRow?.display_name ?? null },
    });
    invalidate(projectId);
    return { ok: true, data: null };
  } catch (error) {
    return { ok: false, error: messageFor(error) };
  }
}

export async function reassignDomainAction(
  projectId: string,
  domainId: string,
  targetProjectId: string,
): Promise<AddressResult<null>> {
  const ctx = await context(projectId);
  if ("error" in ctx) return { ok: false, error: ctx.error ?? "Please try again." };
  const [{ data: target }, { data: domainRow }] = await Promise.all([
    ctx.supabase
      .from("projects")
      .select("id, name")
      .eq("id", targetProjectId)
      .eq("team_id", ctx.current.team.teamId)
      .is("deleted_at", null)
      .maybeSingle(),
    ctx.supabase.from("domains").select("display_name").eq("id", domainId).maybeSingle(),
  ]);
  if (!target) return { ok: false, error: "We could not find that website." };
  try {
    await service(ctx.supabase).reassignDomain(domainId, targetProjectId);
    const actor = ctx.current.user.email ?? "Someone";
    await recordDomainActivity(ctx, {
      event: "domain_moved",
      summary: `${actor} moved ${domainRow?.display_name ?? "a domain"} to ${target.name}`,
      target: { type: "domain", id: domainId, name: domainRow?.display_name ?? null },
      meta: { targetProjectId, targetProjectName: target.name },
    });
    invalidate(projectId);
    invalidate(targetProjectId);
    return { ok: true, data: null };
  } catch (error) {
    return { ok: false, error: messageFor(error) };
  }
}

export async function detachDomainAction(
  projectId: string,
  domainId: string,
): Promise<AddressResult<null>> {
  const ctx = await context(projectId);
  if ("error" in ctx) return { ok: false, error: ctx.error ?? "Please try again." };
  try {
    const { data: domainRow } = await ctx.supabase
      .from("domains")
      .select("display_name")
      .eq("id", domainId)
      .maybeSingle();
    await service(ctx.supabase).detachDomain(domainId);
    const actor = ctx.current.user.email ?? "Someone";
    await recordDomainActivity(ctx, {
      event: "domain_detached",
      summary: `${actor} detached ${domainRow?.display_name ?? "a domain"}`,
      target: { type: "domain", id: domainId, name: domainRow?.display_name ?? null },
    });
    invalidate(projectId);
    return { ok: true, data: null };
  } catch (error) {
    return { ok: false, error: messageFor(error) };
  }
}

export async function saveAutoPublishAction(
  projectId: string,
  enabled: boolean,
): Promise<AddressResult<null>> {
  const ctx = await context(projectId);
  if ("error" in ctx) return { ok: false, error: ctx.error ?? "Please try again." };
  const { error } = await ctx.supabase
    .from("project_settings")
    .upsert(
      { project_id: projectId, auto_publish_on_domain: enabled },
      { onConflict: "project_id" },
    );
  if (error) return { ok: false, error: "We could not save that. Please try again." };
  const actor = ctx.current.user.email ?? "Someone";
  await recordDomainActivity(ctx, {
    event: "domain_autopublish_updated",
    summary: `${actor} turned auto-publish on domain connect ${enabled ? "on" : "off"}`,
    meta: { enabled },
  });
  invalidate(projectId);
  return { ok: true, data: null };
}

export async function saveAddressOptionsAction(
  projectId: string,
  formData: FormData,
): Promise<AddressResult<null>> {
  const ctx = await context(projectId);
  if ("error" in ctx) return { ok: false, error: ctx.error ?? "Please try again." };
  const redirect = formData.get("redirect_free_address") === "true";
  const { error } = await ctx.supabase
    .from("projects")
    .update({ redirect_free_address: redirect })
    .eq("id", projectId)
    .eq("team_id", ctx.current.team.teamId);
  if (error) return { ok: false, error: "We could not save that. Please try again." };

  const { data: project } = await ctx.supabase
    .from("projects")
    .select("subdomain, primary_host")
    .eq("id", projectId)
    .maybeSingle();
  if (project?.primary_host) {
    const { patchLivePointer } = await import("@/lib/publishing/live-pointer");
    await patchLivePointer(String(project.subdomain), {
      redirectToPrimary: redirect,
    }).catch(() => undefined);
  }
  const actor = ctx.current.user.email ?? "Someone";
  await recordDomainActivity(ctx, {
    event: "domain_options_updated",
    summary: `${actor} updated free address redirect (${redirect ? "on" : "off"})`,
    meta: { redirect },
  });
  invalidate(projectId);
  return { ok: true, data: null };
}
