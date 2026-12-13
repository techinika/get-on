import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { planLimits } from "@/lib/plans";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  SUBSCRIBE_SETTINGS_DEFAULTS,
  type CampaignRecord,
  type SubscribeDataStore,
  type SubscribeFieldConfig,
  type SubscribeSettings,
  type SubscriberRecord,
} from "./types";
import { normalizeSubscribeFieldConfig, parseSubscribeSettings } from "./validation";
import { isShowcasePluginEnabled } from "@/lib/showcase/store";

type AnySupabase = ReturnType<typeof createAdminClient>;

const MAX_SUBSCRIBERS = 10000;
const MAX_CAMPAIGNS = 100;

function readSettingsObject(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === "object" && !Array.isArray(raw)
    ? { ...(raw as Record<string, unknown>) }
    : {};
}

function phoneKey(phone: string | null | undefined): string {
  if (!phone) return "";
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 6 ? digits : "";
}

function cleanSubscriberRecord(raw: unknown): SubscriberRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === "string" && r.id ? r.id : randomUUID();
  const name = typeof r.name === "string" && r.name.trim() ? r.name.trim().slice(0, 80) : null;
  const email = typeof r.email === "string" && r.email.trim() ? r.email.trim().toLowerCase().slice(0, 254) : null;
  const phone = typeof r.phone === "string" && r.phone.trim() ? r.phone.trim().slice(0, 32) : null;
  if (!name && !email && !phone) return null;
  const status = r.status === "unsubscribed" ? "unsubscribed" : "active";
  const createdAt = typeof r.createdAt === "string" && r.createdAt ? r.createdAt : new Date().toISOString();
  const updatedAt = typeof r.updatedAt === "string" && r.updatedAt ? r.updatedAt : createdAt;
  return {
    id,
    name,
    email,
    phone,
    status,
    sourcePage: typeof r.sourcePage === "string" && r.sourcePage ? r.sourcePage : "/",
    formId: typeof r.formId === "string" && r.formId ? r.formId : null,
    createdAt,
    updatedAt,
    unsubscribedAt: typeof r.unsubscribedAt === "string" ? r.unsubscribedAt : null,
  };
}

export function cleanCampaignRecord(raw: unknown): CampaignRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const subject = typeof r.subject === "string" ? r.subject.trim() : "";
  if (!subject) return null;
  const rawStatus = r.status;
  const status: CampaignRecord["status"] =
    rawStatus === "sending" || rawStatus === "partial" || rawStatus === "sent"
      ? rawStatus
      : undefined;
  return {
    id: typeof r.id === "string" && r.id ? r.id : randomUUID(),
    templateId: typeof r.templateId === "string" ? r.templateId : null,
    subject: subject.slice(0, 180),
    preheader: typeof r.preheader === "string" ? r.preheader.slice(0, 200) : "",
    html: typeof r.html === "string" ? r.html.slice(0, 50000) : "",
    createdAt: typeof r.createdAt === "string" ? r.createdAt : new Date().toISOString(),
    sentAt: typeof r.sentAt === "string" ? r.sentAt : new Date().toISOString(),
    recipientCount: Number.isFinite(Number(r.recipientCount)) ? Number(r.recipientCount) : 0,
    sentCount: Number.isFinite(Number(r.sentCount)) ? Number(r.sentCount) : 0,
    failedCount: Number.isFinite(Number(r.failedCount)) ? Number(r.failedCount) : 0,
    ...(status ? { status } : {}),
  };
}

export function extractSubscribeData(projectSettings: unknown): SubscribeDataStore {
  const root = readSettingsObject(projectSettings);
  const rawStore =
    root.subscribeData && typeof root.subscribeData === "object"
      ? (root.subscribeData as Record<string, unknown>)
      : {};
  const settings = parseSubscribeSettings(rawStore.settings);
  const subscribers = Array.isArray(rawStore.subscribers)
    ? rawStore.subscribers.map(cleanSubscriberRecord).filter((x): x is SubscriberRecord => x !== null)
    : [];
  const campaigns = Array.isArray(rawStore.campaigns)
    ? rawStore.campaigns.map(cleanCampaignRecord).filter((x): x is CampaignRecord => x !== null)
    : [];
  return { settings, subscribers, campaigns };
}

export async function isSubscribePluginEnabled(
  supabase: AnySupabase,
  projectId: string,
  projectSettings?: unknown,
): Promise<boolean> {
  const { data: install } = await supabase
    .from("plugin_installs")
    .select("state")
    .eq("project_id", projectId)
    .eq("plugin_id", "subscribe")
    .maybeSingle();

  if (install && typeof (install as { state?: unknown }).state === "string") {
    return (install as { state: string }).state === "active";
  }

  let settings = projectSettings;
  if (settings === undefined) {
    const { data: proj } = await supabase
      .from("projects")
      .select("settings")
      .eq("id", projectId)
      .maybeSingle();
    settings = (proj as { settings?: unknown } | null)?.settings;
  }
  const root = readSettingsObject(settings);
  return root.subscribeEnabled === true;
}

export async function loadSubscribePluginActiveSet(
  supabase: AnySupabase,
  projectIds: string[],
): Promise<Set<string>> {
  const active = new Set<string>();
  if (projectIds.length === 0) return active;

  const [{ data: installs }, { data: projects }] = await Promise.all([
    supabase
      .from("plugin_installs")
      .select("project_id, state")
      .eq("plugin_id", "subscribe")
      .in("project_id", projectIds),
    supabase
      .from("projects")
      .select("id, settings")
      .in("id", projectIds),
  ]);

  const installState = new Map<string, string>();
  for (const row of installs ?? []) {
    const pid = String((row as { project_id: unknown }).project_id);
    const st = String((row as { state?: unknown }).state ?? "");
    installState.set(pid, st);
    if (st === "active") active.add(pid);
  }

  for (const proj of projects ?? []) {
    const pid = String((proj as { id: unknown }).id);
    if (installState.has(pid)) continue;
    const root = readSettingsObject((proj as { settings?: unknown }).settings);
    if (root.subscribeEnabled === true) {
      active.add(pid);
    }
  }
  return active;
}

export async function loadProjectActivePluginIds(
  supabase: AnySupabase,
  projectId: string,
  projectSettings?: unknown,
): Promise<string[]> {
  const [{ data: installs }, subscribeFallback, showcaseFallback] = await Promise.all([
    supabase
      .from("plugin_installs")
      .select("plugin_id, state")
      .eq("project_id", projectId)
      .eq("state", "active"),
    isSubscribePluginEnabled(supabase, projectId, projectSettings),
    isShowcasePluginEnabled(supabase, projectId, projectSettings),
  ]);

  const active = new Set<string>(
    (installs ?? []).map((row) => String((row as { plugin_id: unknown }).plugin_id)),
  );
  if (subscribeFallback) active.add("subscribe");
  if (showcaseFallback) active.add("showcase");
  return [...active];
}

export async function syncSubscribeEnabledFlag(
  supabase: AnySupabase,
  projectId: string,
  enabled: boolean,
): Promise<void> {
  const { data: project } = await supabase
    .from("projects")
    .select("settings")
    .eq("id", projectId)
    .maybeSingle();
  const root = readSettingsObject((project as { settings?: unknown } | null)?.settings);
  root.subscribeEnabled = enabled;
  await supabase.from("projects").update({ settings: root }).eq("id", projectId);
}

export async function activateSubscribePlugin(
  supabase: { rpc: AnySupabase["rpc"] },
  admin: AnySupabase,
  projectId: string,
  planId: string,
  fields?: Partial<SubscribeFieldConfig>,
): Promise<{ ok: true } | { ok: false; code: string }> {
  const already = await isSubscribePluginEnabled(admin, projectId);
  if (!already) {
    const limit = planLimits(planId).maxPlugins;
    if (limit !== null) {
      const activeIds = await loadProjectActivePluginIds(admin, projectId);
      if (activeIds.filter((id) => id !== "subscribe").length >= limit) {
        return { ok: false, code: "PLUGIN_LIMIT_REACHED" };
      }
    }

    const { error: rpcError } = await supabase.rpc("enable_plugin", {
      p_project_id: projectId,
      p_plugin_id: "subscribe",
    });
    if (rpcError) {
      const message = String((rpcError as { message?: unknown }).message ?? "");
      const known = ["NOT_ALLOWED", "PLUGIN_NOT_ON_PLAN", "PLUGIN_LIMIT_REACHED", "PLUGIN_ALREADY_ENABLED"];
      const matched = known.find((code) => message.includes(code));
      if (matched && matched !== "PLUGIN_ALREADY_ENABLED") {
        return { ok: false, code: matched };
      }
      await admin
        .from("plugin_installs")
        .upsert(
          { project_id: projectId, plugin_id: "subscribe", state: "active" },
          { onConflict: "project_id,plugin_id" },
        )
        .then(
          () => undefined,
          () => undefined,
        );
    }
    await syncSubscribeEnabledFlag(admin, projectId, true);
  }

  if (fields) {
    const normalized = normalizeSubscribeFieldConfig(fields);
    await saveSubscribeStore(admin, projectId, (current) => ({
      ...current,
      settings: {
        ...(current.settings ?? SUBSCRIBE_SETTINGS_DEFAULTS),
        ...normalized,
      },
    }));
  }

  return { ok: true };
}

export async function loadSubscribeStore(
  supabase: AnySupabase,
  projectId: string,
): Promise<{ store: SubscribeDataStore; projectName: string; businessEmail: string | null; address: string | null } | null> {
  const [{ data: project }, { data: settingsRow }] = await Promise.all([
    supabase
      .from("projects")
      .select("id, name, settings")
      .eq("id", projectId)
      .maybeSingle(),
    supabase
      .from("project_settings")
      .select("address_parts")
      .eq("project_id", projectId)
      .maybeSingle(),
  ]);
  if (!project) return null;

  const root = readSettingsObject((project as { settings?: unknown }).settings);
  const contact = root.contact && typeof root.contact === "object" ? (root.contact as Record<string, unknown>) : {};
  const businessEmail = typeof contact.email === "string" && contact.email.trim() ? contact.email.trim() : null;
  let address = typeof contact.address === "string" && contact.address.trim() ? contact.address.trim() : null;
  if (!address && settingsRow && typeof (settingsRow as { address_parts?: unknown }).address_parts === "object") {
    const ap = (settingsRow as { address_parts?: Record<string, unknown> | null }).address_parts;
    if (ap) {
      const formatted = [ap.street, ap.city, ap.region, ap.postal, ap.country]
        .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
        .map((v) => v.trim())
        .join(", ");
      if (formatted) address = formatted;
    }
  }

  return {
    store: extractSubscribeData(root),
    projectName: String((project as { name?: unknown }).name ?? "Website"),
    businessEmail,
    address,
  };
}

async function saveSubscribeStore(
  supabase: AnySupabase,
  projectId: string,
  updater: (current: SubscribeDataStore) => SubscribeDataStore,
): Promise<SubscribeDataStore | null> {
  const { data: project } = await supabase
    .from("projects")
    .select("settings")
    .eq("id", projectId)
    .maybeSingle();
  if (!project) return null;

  const root = readSettingsObject((project as { settings?: unknown }).settings);
  const current = extractSubscribeData(root);
  const next = updater(current);
  root.subscribeData = {
    settings: next.settings,
    subscribers: next.subscribers.slice(0, MAX_SUBSCRIBERS),
    campaigns: next.campaigns.slice(0, MAX_CAMPAIGNS),
  };

  const { error } = await supabase
    .from("projects")
    .update({ settings: root })
    .eq("id", projectId);

  if (error) {
    throw new Error(`Could not save subscribe settings: ${error.message}`);
  }
  return next;
}

export async function updateSubscribeSettings(
  supabase: AnySupabase,
  projectId: string,
  nextSettings: SubscribeSettings,
): Promise<SubscribeSettings | null> {
  const updated = await saveSubscribeStore(supabase, projectId, (current) => ({
    ...current,
    settings: parseSubscribeSettings(nextSettings),
  }));
  return updated?.settings ?? null;
}

export async function upsertSubscriber(
  supabase: AnySupabase,
  projectId: string,
  input: {
    name?: string | null;
    email?: string | null;
    phone?: string | null;
    sourcePage?: string;
    formId?: string | null;
  },
): Promise<{ subscriber: SubscriberRecord; action: "created" | "updated" } | null> {
  let resultAction: "created" | "updated" = "created";
  let resultSubscriber: SubscriberRecord | null = null;
  const now = new Date().toISOString();
  const cleanEmail = input.email?.trim().toLowerCase() || null;
  const cleanPhone = input.phone?.trim() || null;
  const cleanName = input.name?.trim() || null;
  const incomingPhoneKey = phoneKey(cleanPhone);

  await saveSubscribeStore(supabase, projectId, (current) => {
    const existingIdx = current.subscribers.findIndex((sub) => {
      if (cleanEmail && sub.email && sub.email.toLowerCase() === cleanEmail) return true;
      if (incomingPhoneKey && phoneKey(sub.phone) === incomingPhoneKey) return true;
      return false;
    });

    if (existingIdx >= 0) {
      resultAction = "updated";
      const existing = current.subscribers[existingIdx]!;
      const merged: SubscriberRecord = {
        ...existing,
        name: cleanName ?? existing.name,
        email: cleanEmail ?? existing.email,
        phone: cleanPhone ?? existing.phone,
        status: "active",
        unsubscribedAt: null,
        sourcePage: input.sourcePage || existing.sourcePage,
        formId: input.formId ?? existing.formId,
        updatedAt: now,
      };
      resultSubscriber = merged;
      const subscribers = [...current.subscribers];
      subscribers[existingIdx] = merged;
      return { ...current, subscribers };
    }

    const created: SubscriberRecord = {
      id: randomUUID(),
      name: cleanName,
      email: cleanEmail,
      phone: cleanPhone,
      status: "active",
      sourcePage: input.sourcePage || "/",
      formId: input.formId ?? null,
      createdAt: now,
      updatedAt: now,
      unsubscribedAt: null,
    };
    resultSubscriber = created;
    return {
      ...current,
      subscribers: [created, ...current.subscribers],
    };
  });

  return resultSubscriber ? { subscriber: resultSubscriber, action: resultAction } : null;
}

export async function bulkImportSubscribers(
  supabase: AnySupabase,
  projectId: string,
  rows: Array<{ name: string | null; email: string | null; phone: string | null }>,
): Promise<{ added: number; updated: number; skipped: number }> {
  let added = 0;
  let updated = 0;
  let skipped = 0;
  const now = new Date().toISOString();

  await saveSubscribeStore(supabase, projectId, (current) => {
    const list = [...current.subscribers];
    const byEmail = new Map<string, number>();
    const byPhone = new Map<string, number>();
    list.forEach((sub, idx) => {
      if (sub.email) byEmail.set(sub.email.toLowerCase(), idx);
      const pk = phoneKey(sub.phone);
      if (pk) byPhone.set(pk, idx);
    });

    for (const row of rows) {
      const email = row.email?.trim().toLowerCase() || null;
      const phone = row.phone?.trim() || null;
      const name = row.name?.trim() || null;
      if (!email && !phone && !name) {
        skipped += 1;
        continue;
      }

      const pk = phoneKey(phone);
      const existingIdx =
        (email ? byEmail.get(email) : undefined) ?? (pk ? byPhone.get(pk) : undefined);

      if (existingIdx !== undefined) {
        const existing = list[existingIdx]!;
        const next: SubscriberRecord = {
          ...existing,
          name: name ?? existing.name,
          email: email ?? existing.email,
          phone: phone ?? existing.phone,
          status: "active",
          unsubscribedAt: null,
          updatedAt: now,
        };
        list[existingIdx] = next;
        if (next.email) byEmail.set(next.email.toLowerCase(), existingIdx);
        const npk = phoneKey(next.phone);
        if (npk) byPhone.set(npk, existingIdx);
        updated += 1;
      } else {
        if (list.length >= MAX_SUBSCRIBERS) {
          skipped += 1;
          continue;
        }
        const created: SubscriberRecord = {
          id: randomUUID(),
          name,
          email,
          phone,
          status: "active",
          sourcePage: "csv-import",
          formId: null,
          createdAt: now,
          updatedAt: now,
          unsubscribedAt: null,
        };
        const idx = list.length;
        list.push(created);
        if (created.email) byEmail.set(created.email.toLowerCase(), idx);
        const npk = phoneKey(created.phone);
        if (npk) byPhone.set(npk, idx);
        added += 1;
      }
    }

    // Keep newest first ordering consistently
    list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { ...current, subscribers: list };
  });

  return { added, updated, skipped };
}

export async function removeSubscriber(
  supabase: AnySupabase,
  projectId: string,
  subscriberId: string,
): Promise<boolean> {
  let removed = false;
  await saveSubscribeStore(supabase, projectId, (current) => {
    const next = current.subscribers.filter((sub) => {
      if (sub.id === subscriberId) {
        removed = true;
        return false;
      }
      return true;
    });
    return { ...current, subscribers: next };
  });
  return removed;
}

export async function setSubscriberStatus(
  supabase: AnySupabase,
  projectId: string,
  subscriberId: string,
  status: "active" | "unsubscribed",
): Promise<boolean> {
  let found = false;
  const now = new Date().toISOString();
  await saveSubscribeStore(supabase, projectId, (current) => {
    const subscribers = current.subscribers.map((sub) => {
      if (sub.id !== subscriberId) return sub;
      found = true;
      return {
        ...sub,
        status,
        updatedAt: now,
        unsubscribedAt: status === "unsubscribed" ? now : null,
      };
    });
    return { ...current, subscribers };
  });
  return found;
}

export async function appendCampaignRecord(
  supabase: AnySupabase,
  projectId: string,
  campaign: CampaignRecord,
): Promise<void> {
  await saveSubscribeStore(supabase, projectId, (current) => ({
    ...current,
    campaigns: [campaign, ...current.campaigns].slice(0, MAX_CAMPAIGNS),
  }));
}

export async function updateCampaignRecord(
  supabase: AnySupabase,
  projectId: string,
  campaignId: string,
  patch: Partial<Pick<CampaignRecord, "sentCount" | "failedCount" | "status" | "sentAt">>,
): Promise<CampaignRecord | null> {
  let updated: CampaignRecord | null = null;
  await saveSubscribeStore(supabase, projectId, (current) => ({
    ...current,
    campaigns: current.campaigns.map((item) => {
      if (item.id !== campaignId) return item;
      updated = { ...item, ...patch };
      return updated;
    }),
  }));
  return updated;
}

function unsubscribeSecret(): string {
  return (
    process.env.MARKETING_TOKEN_SECRET ||
    process.env.FORM_TOKEN_SECRET ||
    process.env.WORKER_SHARED_SECRET ||
    "get-on-subscribe-unsubscribe-secret"
  );
}

export function createUnsubscribeToken(projectId: string, subscriberId: string): string {
  const payload = Buffer.from(
    JSON.stringify({ p: projectId, s: subscriberId }),
    "utf8",
  ).toString("base64url");
  const sig = createHmac("sha256", unsubscribeSecret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyUnsubscribeToken(
  token: string,
): { projectId: string; subscriberId: string } | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;
  const expected = createHmac("sha256", unsubscribeSecret()).update(payload).digest("base64url");
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      p?: string;
      s?: string;
    };
    if (typeof parsed.p === "string" && parsed.p && typeof parsed.s === "string" && parsed.s) {
      return { projectId: parsed.p, subscriberId: parsed.s };
    }
  } catch {
    return null;
  }
  return null;
}
