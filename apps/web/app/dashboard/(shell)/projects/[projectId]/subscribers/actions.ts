"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { sanitizeFromName, subscriberCampaignEmail } from "@get-on/email";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentTeam } from "@/lib/team";
import { can, type Action } from "@/lib/permissions";
import { sendEmail } from "@/lib/email/send";
import { cleanText } from "@/lib/contact/validation";
import { publicMediaUrl } from "@/lib/media";
import type {
  CampaignBrandingMode,
  CampaignRecord,
  SubscribeSettings,
  SubscriberRecord,
  SubscriberStatus,
} from "@/lib/subscribe/types";
import {
  compileCampaignHtml,
  hasAtLeastOneSubscribeField,
  normalizeEmailValue,
  normalizePhoneValue,
  parseCampaignBrandingMode,
  parseCampaignLogoUrl,
  parseSubscribeSettings,
  resolveAbsoluteMediaUrl,
  serializeSubscribersCsv,
} from "@/lib/subscribe/validation";
import {
  appendCampaignRecord,
  bulkImportSubscribers,
  createUnsubscribeToken,
  isSubscribePluginEnabled,
  loadSubscribeStore,
  removeSubscriber,
  setSubscriberStatus,
  updateCampaignRecord,
  updateSubscribeSettings,
  upsertSubscriber,
} from "@/lib/subscribe/store";

export type ProjectMediaAsset = {
  id: string;
  url: string;
  filename: string;
  mime: string;
  alt: string | null;
  sizeBytes: number;
};

type GuardResult =
  | {
      ok: true;
      supabase: Awaited<ReturnType<typeof createClient>>;
      admin: ReturnType<typeof createAdminClient>;
      teamId: string;
      projectName: string;
    }
  | { ok: false; error: string };

async function guardSubscribe(
  projectId: string,
  action: Action,
  requireEnabled = true,
): Promise<GuardResult> {
  const current = await getCurrentTeam();
  if (!current) return { ok: false, error: "Please sign in again." };
  if (!can(current.team.role, action)) {
    return { ok: false, error: "Only editors, admins, or owners can do this." };
  }

  const supabase = await createClient();
  const { data: project } = await supabase
    .from("projects")
    .select("id, name, team_id, settings")
    .eq("id", projectId)
    .eq("team_id", current.team.teamId)
    .maybeSingle();

  if (!project) return { ok: false, error: "Website not found." };

  const admin = createAdminClient();
  if (requireEnabled) {
    const enabled = await isSubscribePluginEnabled(admin, projectId, project.settings);
    if (!enabled) {
      return { ok: false, error: "Turn on the Subscriptions plugin first." };
    }
  }

  return {
    ok: true,
    supabase,
    admin,
    teamId: String(project.team_id),
    projectName: String(project.name),
  };
}

function revalidateSubscribeRoutes(projectId: string) {
  revalidatePath(`/dashboard/projects/${projectId}/subscribers`);
  revalidatePath(`/dashboard/projects/${projectId}/plugins/subscribe`);
  revalidatePath(`/dashboard/projects/${projectId}/plugins`);
  revalidatePath(`/dashboard/projects/${projectId}/pages`);
  revalidatePath(`/dashboard/projects/${projectId}`);
  revalidatePath("/dashboard");
}

export async function saveSubscribeSettingsAction(
  projectId: string,
  nextSettings: SubscribeSettings,
): Promise<{ ok: true; settings: SubscribeSettings } | { ok: false; error: string }> {
  const allowed = await guardSubscribe(projectId, "site.settings", false);
  if (!allowed.ok) return allowed;

  if (!hasAtLeastOneSubscribeField(nextSettings)) {
    return { ok: false, error: "Choose at least one field (Name, Email, or Phone)." };
  }

  const parsed = parseSubscribeSettings(nextSettings);
  const saved = await updateSubscribeSettings(allowed.admin, projectId, parsed);
  if (!saved) {
    return { ok: false, error: "Could not save form defaults." };
  }
  revalidateSubscribeRoutes(projectId);
  return { ok: true, settings: saved };
}

export async function saveCampaignBrandingAction(
  projectId: string,
  input: {
    fromName?: string;
    brandingMode: CampaignBrandingMode;
    brandLogoUrl?: string;
  },
): Promise<{ ok: true; settings: SubscribeSettings } | { ok: false; error: string }> {
  const allowed = await guardSubscribe(projectId, "site.settings", false);
  if (!allowed.ok) return allowed;

  const loaded = await loadSubscribeStore(allowed.admin, projectId);
  if (!loaded) return { ok: false, error: "Website not found." };

  const parsed = parseSubscribeSettings({
    ...loaded.store.settings,
    ...(input.fromName !== undefined ? { fromName: input.fromName } : {}),
    brandingMode: input.brandingMode,
    ...(input.brandLogoUrl !== undefined ? { brandLogoUrl: input.brandLogoUrl } : {}),
  });

  if (parsed.brandingMode === "logo" && !parsed.brandLogoUrl) {
    return { ok: false, error: "Upload or choose a logo image first." };
  }

  const saved = await updateSubscribeSettings(allowed.admin, projectId, parsed);
  if (!saved) {
    return { ok: false, error: "Could not save campaign branding." };
  }
  revalidateSubscribeRoutes(projectId);
  return { ok: true, settings: saved };
}

export async function addSubscriberAction(
  projectId: string,
  input: { name?: string; email?: string; phone?: string },
): Promise<
  | { ok: true; subscriber: SubscriberRecord; action: "created" | "updated" }
  | { ok: false; error: string }
> {
  const allowed = await guardSubscribe(projectId, "site.settings");
  if (!allowed.ok) return allowed;

  const rawName = cleanText(input.name ?? "").slice(0, 80);
  const rawEmail = cleanText(input.email ?? "").slice(0, 254);
  const rawPhone = cleanText(input.phone ?? "").slice(0, 32);

  let email: string | null = null;
  if (rawEmail) {
    email = normalizeEmailValue(rawEmail);
    if (!email) return { ok: false, error: "Please enter a valid email address." };
  }

  let phone: string | null = null;
  if (rawPhone) {
    phone = normalizePhoneValue(rawPhone);
    if (!phone) return { ok: false, error: "Please enter a valid phone number." };
  }

  const name = rawName || null;
  if (!name && !email && !phone) {
    return { ok: false, error: "Enter a name, email address, or phone number." };
  }

  const saved = await upsertSubscriber(allowed.admin, projectId, {
    name,
    email,
    phone,
    sourcePage: "manual",
  });
  if (!saved) return { ok: false, error: "Could not add subscriber." };

  revalidateSubscribeRoutes(projectId);
  return { ok: true, subscriber: saved.subscriber, action: saved.action };
}

export async function toggleSubscriberStatusAction(
  projectId: string,
  subscriberId: string,
  status: SubscriberStatus,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const allowed = await guardSubscribe(projectId, "site.settings");
  if (!allowed.ok) return allowed;

  const updated = await setSubscriberStatus(allowed.admin, projectId, subscriberId, status);
  if (!updated) return { ok: false, error: "Subscriber not found." };

  revalidateSubscribeRoutes(projectId);
  return { ok: true };
}

export async function removeSubscriberAction(
  projectId: string,
  subscriberId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const allowed = await guardSubscribe(projectId, "site.settings");
  if (!allowed.ok) return allowed;

  const removed = await removeSubscriber(allowed.admin, projectId, subscriberId);
  if (!removed) return { ok: false, error: "Subscriber not found." };

  revalidateSubscribeRoutes(projectId);
  return { ok: true };
}

export async function exportSubscribersCsvAction(
  projectId: string,
): Promise<{ ok: true; csv: string; filename: string } | { ok: false; error: string }> {
  const allowed = await guardSubscribe(projectId, "site.view");
  if (!allowed.ok) return allowed;

  const loaded = await loadSubscribeStore(allowed.admin, projectId);
  if (!loaded) return { ok: false, error: "Website not found." };

  const slug = allowed.projectName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "website";
  const date = new Date().toISOString().slice(0, 10);

  return {
    ok: true,
    csv: serializeSubscribersCsv(loaded.store.subscribers),
    filename: `${slug}-subscribers-${date}.csv`,
  };
}

export async function importSubscribersCsvAction(
  projectId: string,
  rows: Array<{ name: string | null; email: string | null; phone: string | null }>,
): Promise<
  | { ok: true; added: number; updated: number; skipped: number }
  | { ok: false; error: string }
> {
  const allowed = await guardSubscribe(projectId, "site.settings");
  if (!allowed.ok) return allowed;

  if (!Array.isArray(rows) || rows.length === 0) {
    return { ok: false, error: "No rows found to import." };
  }
  if (rows.length > 2000) {
    return { ok: false, error: "Please import 2,000 rows or fewer per upload." };
  }

  const sanitized: Array<{ name: string | null; email: string | null; phone: string | null }> = [];
  let invalidCount = 0;

  for (const row of rows) {
    const rawName = cleanText(row.name ?? "").slice(0, 80);
    const rawEmail = cleanText(row.email ?? "").slice(0, 254);
    const rawPhone = cleanText(row.phone ?? "").slice(0, 32);

    const email = rawEmail ? normalizeEmailValue(rawEmail) : null;
    const phone = rawPhone ? normalizePhoneValue(rawPhone) : null;
    const name = rawName || null;

    if ((rawEmail && !email) || (rawPhone && !phone) || (!name && !email && !phone)) {
      invalidCount += 1;
      continue;
    }

    sanitized.push({ name, email, phone });
  }

  if (sanitized.length === 0) {
    return { ok: false, error: "No valid subscriber rows matched the selected columns." };
  }

  const result = await bulkImportSubscribers(allowed.admin, projectId, sanitized);
  revalidateSubscribeRoutes(projectId);
  return {
    ok: true,
    added: result.added,
    updated: result.updated,
    skipped: result.skipped + invalidCount,
  };
}

export async function listProjectMediaAction(
  projectId: string,
): Promise<{ ok: true; items: ProjectMediaAsset[] } | { ok: false; error: string }> {
  const allowed = await guardSubscribe(projectId, "site.view", false);
  if (!allowed.ok) return allowed;

  const { data: rows } = await allowed.supabase
    .from("media")
    .select("id, path, filename, mime, size_bytes, alt")
    .eq("project_id", projectId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(200);

  const items: ProjectMediaAsset[] = (rows ?? []).map((row) => ({
    id: String(row.id),
    url: publicMediaUrl(String(row.path)),
    filename: String(row.filename ?? "Asset"),
    mime: String(row.mime ?? ""),
    alt: row.alt ? String(row.alt) : null,
    sizeBytes: Number(row.size_bytes ?? 0),
  }));

  return { ok: true, items };
}

export async function sendSubscribeCampaignAction(
  projectId: string,
  input: {
    templateId?: string | null;
    subject: string;
    preheader?: string;
    html: string;
    testEmail?: string;
    fromName?: string;
    brandingMode?: CampaignBrandingMode;
    brandLogoUrl?: string;
  },
): Promise<
  | {
      ok: true;
      mode: "test" | "campaign";
      sentCount: number;
      failedCount: number;
      skippedNoEmail: number;
      campaign?: CampaignRecord;
    }
  | { ok: false; error: string }
> {
  const allowed = await guardSubscribe(projectId, "site.settings");
  if (!allowed.ok) return allowed;

  const subject = cleanText(input.subject ?? "").slice(0, 180);
  if (subject.length < 2) {
    return { ok: false, error: "Enter an email subject line." };
  }
  const preheader = cleanText(input.preheader ?? "").slice(0, 200);

  const appOrigin = (
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.APP_ORIGIN ||
    "https://get-on.tech"
  ).replace(/\/+$/, "");

  const compiled = compileCampaignHtml(input.html ?? "", { appOrigin, forEmail: true });
  if (!compiled.html.trim() && !compiled.text.trim()) {
    return { ok: false, error: "Add content, an image, or a video before sending." };
  }

  const loaded = await loadSubscribeStore(allowed.admin, projectId);
  if (!loaded) return { ok: false, error: "Website not found." };

  const overrideFrom =
    input.fromName !== undefined ? sanitizeFromName(cleanText(input.fromName), 80) : undefined;
  const senderName =
    (overrideFrom !== undefined ? overrideFrom : loaded.store.settings.fromName.trim()) ||
    loaded.projectName;

  const brandingMode =
    input.brandingMode !== undefined
      ? parseCampaignBrandingMode(input.brandingMode)
      : loaded.store.settings.brandingMode;
  const rawLogoUrl =
    input.brandLogoUrl !== undefined
      ? parseCampaignLogoUrl(input.brandLogoUrl)
      : loaded.store.settings.brandLogoUrl;
  const brandLogoUrl =
    brandingMode === "logo" ? resolveAbsoluteMediaUrl(rawLogoUrl, appOrigin) : null;

  if (brandingMode === "logo" && !brandLogoUrl) {
    return { ok: false, error: "Upload or select a logo image, or switch branding mode." };
  }

  if (input.testEmail !== undefined) {
    const testTo = normalizeEmailValue(input.testEmail);
    if (!testTo) {
      return { ok: false, error: "Enter a valid test email address." };
    }
    const rendered = subscriberCampaignEmail({
      businessName: senderName,
      subject: `[Test] ${subject}`,
      preheader,
      bodyHtml: compiled.html,
      bodyText: compiled.text,
      unsubscribeUrl: `${appOrigin}/api/public/unsubscribe?preview=1`,
      physicalAddress: loaded.address,
      brandingMode,
      brandLogoUrl,
    });
    const res = await sendEmail({
      to: testTo,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      fromName: senderName,
      replyTo: loaded.businessEmail ?? undefined,
      kind: "subscriber_campaign",
      stream: "marketing",
      relatedType: "subscribe_campaign_test",
      relatedId: projectId,
    });
    if (res.status === "failed") {
      return { ok: false, error: "Could not send test email. Please try again." };
    }
    return {
      ok: true,
      mode: "test",
      sentCount: 1,
      failedCount: 0,
      skippedNoEmail: 0,
    };
  }

  const activeSubscribers = loaded.store.subscribers.filter((s) => s.status === "active");
  const recipients = activeSubscribers.filter((s): s is SubscriberRecord & { email: string } =>
    Boolean(s.email && s.email.trim()),
  );
  const skippedNoEmail = activeSubscribers.length - recipients.length;

  if (recipients.length === 0) {
    return {
      ok: false,
      error: "No active subscribers have an email address yet.",
    };
  }

  const campaignId = randomUUID();
  const startedAt = new Date().toISOString();
  const initialCampaign: CampaignRecord = {
    id: campaignId,
    templateId: input.templateId ?? null,
    subject,
    preheader,
    html: compiled.html,
    createdAt: startedAt,
    sentAt: startedAt,
    recipientCount: recipients.length,
    sentCount: 0,
    failedCount: 0,
    status: "sending",
  };
  await appendCampaignRecord(allowed.admin, projectId, initialCampaign);

  let sentCount = 0;
  let failedCount = 0;
  const BATCH_SIZE = 8;

  try {
    for (let i = 0; i < recipients.length; i += BATCH_SIZE) {
      const batch = recipients.slice(i, i + BATCH_SIZE);
      try {
        const results = await Promise.all(
          batch.map(async (recipient) => {
            const token = createUnsubscribeToken(projectId, recipient.id);
            const unsubscribeUrl = `${appOrigin}/api/public/unsubscribe?t=${encodeURIComponent(token)}`;
            const rendered = subscriberCampaignEmail({
              businessName: senderName,
              subject,
              preheader,
              bodyHtml: compiled.html,
              bodyText: compiled.text,
              unsubscribeUrl,
              physicalAddress: loaded.address,
              brandingMode,
              brandLogoUrl,
            });
            return sendEmail({
              to: recipient.email,
              subject: rendered.subject,
              html: rendered.html,
              text: rendered.text,
              fromName: senderName,
              replyTo: loaded.businessEmail ?? undefined,
              kind: "subscriber_campaign",
              stream: "marketing",
              relatedType: "subscribe_campaign",
              relatedId: projectId,
            });
          }),
        );

        for (const r of results) {
          if (r.status === "sent" || r.status === "queued") {
            sentCount += 1;
          } else {
            failedCount += 1;
          }
        }
      } catch {
        failedCount += batch.length;
      }

      await updateCampaignRecord(allowed.admin, projectId, campaignId, {
        sentCount,
        failedCount,
        status: "sending",
      });
    }
  } finally {
    const completedAt = new Date().toISOString();
    const finalStatus: CampaignRecord["status"] = failedCount > 0 ? "partial" : "sent";
    await updateCampaignRecord(allowed.admin, projectId, campaignId, {
      sentCount,
      failedCount,
      sentAt: completedAt,
      status: finalStatus,
    }).catch(() => undefined);
  }

  const campaign: CampaignRecord = {
    ...initialCampaign,
    sentAt: new Date().toISOString(),
    sentCount,
    failedCount,
    status: failedCount > 0 ? "partial" : "sent",
  };
  revalidateSubscribeRoutes(projectId);

  return {
    ok: true,
    mode: "campaign",
    sentCount,
    failedCount,
    skippedNoEmail,
    campaign,
  };
}
