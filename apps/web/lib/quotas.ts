import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { planLimits, type PlanId } from "@/lib/plans";

export type QuotaUsage = {
  active_sites: number;
  deleted_pending: number;
  max_websites: number | null;
  max_members: number | null;
  max_deleted_pending: number;
};

function parseNullableLimit(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0) return null;
    return value;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) return null;
    return parsed;
  }
  return null;
}

export function normalizeQuotaRow(raw: unknown): QuotaUsage | null {
  const row = Array.isArray(raw) ? raw[0] : raw;
  if (!row || typeof row !== "object") return null;
  const rec = row as Record<string, unknown>;
  return {
    active_sites: Math.max(0, Number(rec.active_sites ?? 0) || 0),
    deleted_pending: Math.max(0, Number(rec.deleted_pending ?? 0) || 0),
    max_websites: parseNullableLimit(rec.max_websites),
    max_members: parseNullableLimit(rec.max_members),
    max_deleted_pending: Math.max(0, Number(rec.max_deleted_pending ?? 0) || 0),
  };
}

export function reconcileQuotaWithPlan(
  quota: QuotaUsage | null,
  planId: PlanId | string,
  fallbackActiveSites = 0,
): QuotaUsage {
  const plan = planLimits(planId);
  return {
    active_sites: quota ? quota.active_sites : Math.max(0, fallbackActiveSites),
    deleted_pending: quota ? quota.deleted_pending : 0,
    max_websites: plan.maxWebsites === null ? null : plan.maxWebsites,
    max_members: plan.maxMembers === null ? null : plan.maxMembers,
    max_deleted_pending: quota ? quota.max_deleted_pending : 0,
  };
}

export async function resolveEffectiveQuota(
  client: SupabaseClient,
  teamId: string,
  planId: PlanId | string,
): Promise<QuotaUsage> {
  const { data } = await client.rpc("team_quota_usage", { p_team: teamId });
  const normalized = normalizeQuotaRow(data);
  if (normalized) {
    return reconcileQuotaWithPlan(normalized, planId);
  }
  const { count } = await client
    .from("projects")
    .select("id", { count: "exact", head: true })
    .eq("team_id", teamId)
    .is("deleted_at", null);
  return reconcileQuotaWithPlan(null, planId, count ?? 0);
}

export const getQuota = cache(async (teamId: string): Promise<QuotaUsage | null> => {
  const supabase = await createClient();
  const { data } = await supabase.rpc("team_quota_usage", { p_team: teamId });
  return normalizeQuotaRow(data);
});

const KNOWN_QUOTA_ERROR_CODES = [
  "LIMIT_WEBSITES_REACHED",
  "WEBSITE_CREATE_RATE",
  "LIMIT_PAGES_REACHED",
  "LIMIT_STORAGE_REACHED",
  "PLUGIN_LIMIT_REACHED",
  "PLUGIN_NOT_ON_PLAN",
  "PLUGIN_ALREADY_ENABLED",
  "SUBDOMAIN_TAKEN",
  "SUBDOMAIN_RESERVED",
  "SUBDOMAIN_INVALID",
  "SUBDOMAIN_HELD",
  "TEMPLATE_PLAN_REQUIRED",
  "NOT_ALLOWED",
  "AI_NO_CREDITS",
  "AI_INSUFFICIENT_CREDITS",
  "AI_DAILY_ACTIONS",
  "AI_DAILY_CAP",
  "AI_MEMBER_CAP",
  "AI_PLAN_INACTIVE",
  "AI_BUSY",
] as const;

export function extractQuotaErrorCode(
  error: unknown,
  duplicateFallbackCode?: string,
): string | null {
  if (!error || typeof error !== "object") return null;
  const rec = error as {
    code?: unknown;
    message?: unknown;
    details?: unknown;
    hint?: unknown;
  };
  const haystack = [rec.message, rec.details, rec.hint, rec.code]
    .filter((part): part is string => typeof part === "string" && part.length > 0)
    .join(" ");
  for (const known of KNOWN_QUOTA_ERROR_CODES) {
    if (haystack.includes(known)) {
      return known;
    }
  }
  if (rec.code === "23505" && duplicateFallbackCode) {
    return duplicateFallbackCode;
  }
  return null;
}

export function quotaErrorStatus(code: string | null | undefined): number {
  switch (code) {
    case "WEBSITE_CREATE_RATE":
    case "AI_RATE_LIMIT":
      return 429;
    case "SUBDOMAIN_TAKEN":
    case "SUBDOMAIN_HELD":
    case "PAGE_PATH_TAKEN":
    case "PLUGIN_ALREADY_ENABLED":
    case "AI_BUSY":
      return 409;
    case "SUBDOMAIN_RESERVED":
    case "SUBDOMAIN_INVALID":
    case "NAME_REQUIRED":
    case "NAME_TOO_LONG":
    case "BUSINESS_TYPE_REQUIRED":
    case "BUSINESS_TYPE_TOO_LONG":
    case "TEMPLATE_NOT_FOUND":
      return 400;
    case "LIMIT_WEBSITES_REACHED":
    case "LIMIT_PAGES_REACHED":
    case "LIMIT_STORAGE_REACHED":
    case "PLUGIN_LIMIT_REACHED":
    case "PLUGIN_NOT_ON_PLAN":
    case "TEMPLATE_PLAN_REQUIRED":
    case "NOT_ALLOWED":
    case "AI_NO_CREDITS":
    case "AI_INSUFFICIENT_CREDITS":
    case "AI_DAILY_ACTIONS":
    case "AI_DAILY_CAP":
    case "AI_MEMBER_CAP":
    case "AI_PLAN_INACTIVE":
      return 403;
    default:
      return 500;
  }
}

export const WEBSITE_CREATE_RATE_BY_PLAN: Record<
  PlanId,
  { perHour: number; perDay: number }
> = {
  free: { perHour: 3, perDay: 5 },
  basic: { perHour: 5, perDay: 15 },
  pro: { perHour: 10, perDay: 30 },
  enterprise: { perHour: 25, perDay: 100 },
};

export function websiteCreateRateLimit(planId: PlanId | string): {
  perHour: number;
  perDay: number;
} {
  return (
    WEBSITE_CREATE_RATE_BY_PLAN[planId as PlanId] ??
    WEBSITE_CREATE_RATE_BY_PLAN.free
  );
}

export async function checkWebsiteCreateRateLimit(
  client: SupabaseClient,
  teamId: string,
  userId: string,
  planId: PlanId | string,
  now = Date.now(),
): Promise<{ ok: true } | { ok: false; code: "WEBSITE_CREATE_RATE" }> {
  const { perHour, perDay } = websiteCreateRateLimit(planId);
  const dayAgo = new Date(now - 864e5).toISOString();
  const hourAgo = new Date(now - 36e5).toISOString();

  const [{ count: teamDay }, { count: userHour }] = await Promise.all([
    client
      .from("projects")
      .select("id", { count: "exact", head: true })
      .eq("team_id", teamId)
      .is("deleted_at", null)
      .gte("created_at", dayAgo),
    client
      .from("projects")
      .select("id", { count: "exact", head: true })
      .eq("team_id", teamId)
      .eq("created_by", userId)
      .is("deleted_at", null)
      .gte("created_at", hourAgo),
  ]);

  if ((teamDay ?? 0) >= perDay || (userHour ?? 0) >= perHour) {
    return { ok: false, code: "WEBSITE_CREATE_RATE" };
  }
  return { ok: true };
}

export async function syncTeamPlanCache(
  admin: SupabaseClient,
  teamId: string,
  resolvedPlanId: string | null | undefined,
  cachedPlanId?: string | null,
): Promise<void> {
  if (!resolvedPlanId) return;
  if (cachedPlanId && resolvedPlanId === cachedPlanId) return;
  try {
    await admin.rpc("billing_refresh_team", { p_team: teamId });
  } catch {
    // Best-effort sync so SQL triggers/RLS reading teams.plan_id match billing_resolve_team.
  }
}
