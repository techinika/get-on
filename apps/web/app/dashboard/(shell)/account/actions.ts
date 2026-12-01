"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { TEAM_COOKIE } from "@/lib/dashboard";
import { logTeamActivity } from "@/lib/activity/log";
import { enqueueEmail } from "@/lib/email/enqueue";
import { teamNoticeEmail } from "@get-on/email";
import env from "@/lib/env";
import { hashIp } from "@/lib/spam";
import {
  checkPasswordPolicy,
  passwordErrorsFromMessage,
  type PasswordErrorCode,
} from "@/lib/security/passwords";
import { getSecuritySettings } from "@/lib/security/settings";
import { friendlyTransferError, normalizeTransferEmail } from "@/lib/team/transfers";

export type ActionResult =
  | { ok: true }
  | { ok: false; error: string; passwordErrors?: PasswordErrorCode[] };

function mapInviteErrorCode(error: unknown): string {
  const message = String((error as { message?: string })?.message ?? error);
  const match = message.match(
    /\b(SEATS_FULL|INVITE_EXPIRED|INVITE_EMAIL_MISMATCH|INVITE_EMAIL_UNVERIFIED|NOT_ALLOWED)\b/,
  );
  switch (match?.[1]) {
    case "SEATS_FULL":
      return "This team has no free seats right now. Ask the team owner to make room.";
    case "INVITE_EMAIL_MISMATCH":
      return "This invitation was sent to a different email address.";
    case "INVITE_EMAIL_UNVERIFIED":
      return "Please confirm your account email first, then try again.";
    case "INVITE_EXPIRED":
      return "This invitation has expired.";
    default:
      return "That did not work. Please try again.";
  }
}

function mapTransferErrorCode(error: unknown): string {
  const message = String((error as { message?: string })?.message ?? error);
  const match = message.match(
    /\b(TRANSFER_NOT_FOUND|TRANSFER_NOT_PENDING|TRANSFER_EXPIRED|TRANSFER_EMAIL_MISMATCH|TRANSFER_STALE|TRANSFER_DELETED|TRANSFER_SAME_TEAM|TRANSFER_FORBIDDEN|TRANSFER_SITE_LIMIT|TRANSFER_PAGE_LIMIT|PROJECT_BUSY|NOT_ALLOWED)\b/,
  );
  return friendlyTransferError(match?.[1] ?? "UNKNOWN");
}

/** Saves the user's full name. */
export async function updateProfile(formData: FormData): Promise<ActionResult> {
  const fullName = String(formData.get("fullName") ?? "").trim();

  if (fullName.length < 2) {
    return { ok: false, error: "Please use at least 2 characters." };
  }
  if (fullName.length > 80) {
    return { ok: false, error: "Please use 80 characters or fewer." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false, error: "Please sign in again." };
  }

  const { error } = await supabase
    .from("profiles")
    .update({ full_name: fullName })
    .eq("id", user.id);

  if (error) {
    return { ok: false, error: "We could not save that. Please try again." };
  }

  revalidatePath("/dashboard/account");
  return { ok: true };
}

/** Changes the user's password. */
export async function updatePassword(formData: FormData): Promise<ActionResult> {
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");

  if (password !== confirm) {
    return { ok: false, error: "Those passwords do not match." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false, error: "Please sign in again." };
  }

  const settings = await getSecuritySettings();
  const check = checkPasswordPolicy(password, {
    email: user.email ?? undefined,
    name: typeof user.user_metadata?.full_name === "string" ? user.user_metadata.full_name : undefined,
    minLength: settings.minPasswordLength,
  });
  if (!check.ok) {
    return { ok: false, error: "Please fix the password rules below.", passwordErrors: check.errors };
  }

  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    const passwordErrors = passwordErrorsFromMessage(error.message);
    if (passwordErrors.length > 0) {
      return { ok: false, error: "Please fix the password rules below.", passwordErrors };
    }
    return { ok: false, error: "We could not change your password. Please try again." };
  }

  return { ok: true };
}

/** Turns marketing email on or off and records the choice. */
export async function updateMarketingConsent(enabled: boolean): Promise<ActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false, error: "Please sign in again." };
  }

  const headerList = await headers();
  const ip =
    headerList.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    headerList.get("x-real-ip") ??
    null;
  const { error } = await supabase.rpc("email_preference_set", {
    p_marketing_opt_in: enabled,
    p_source: "account",
    p_ip_hash: enabled ? hashIp(ip) : null,
    p_user_agent: headerList.get("user-agent"),
  });

  if (error) {
    return { ok: false, error: "We could not save that. Please try again." };
  }

  revalidatePath("/dashboard/account");
  return { ok: true };
}

export async function acceptTeamInviteFromProfile(
  invitationId: string,
): Promise<{ ok: true; teamId: string } | { ok: false; error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user?.email) return { ok: false, error: "Please sign in again." };

  const admin = createAdminClient();
  const { data: invitation } = await admin
    .from("team_invitations")
    .select("id, team_id, email, status, expires_at, token_hash, invited_by")
    .eq("id", invitationId)
    .maybeSingle();

  if (!invitation || invitation.status !== "pending") {
    return { ok: false, error: "That invitation is no longer pending." };
  }
  if (invitation.expires_at && new Date(invitation.expires_at).getTime() <= Date.now()) {
    return { ok: false, error: "That invitation has expired." };
  }
  if (invitation.email.trim().toLowerCase() !== user.email.trim().toLowerCase()) {
    return { ok: false, error: "This invitation was sent to a different email address." };
  }

  const { data, error } = await supabase.rpc("accept_invitation", {
    p_token_hash: invitation.token_hash,
  });
  if (error || !data || typeof data !== "object" || !("team_id" in data)) {
    return { ok: false, error: mapInviteErrorCode(error) };
  }

  const teamId = String((data as { team_id: string }).team_id);
  const store = await cookies();
  store.set(TEAM_COOKIE, teamId, {
    path: "/",
    maxAge: 31536000,
    sameSite: "lax",
    httpOnly: false,
    secure: process.env.NODE_ENV === "production",
  });

  try {
    if (invitation.invited_by) {
      const [{ data: inviter }, { data: team }] = await Promise.all([
        admin.from("profiles").select("email").eq("id", invitation.invited_by).maybeSingle(),
        admin.from("teams").select("name").eq("id", teamId).maybeSingle(),
      ]);
      if (inviter?.email) {
        const base = (env.siteUrl || env.appOrigin || "https://get-on.tech").replace(/\/$/, "");
        const mail = teamNoticeEmail({
          title: `${invitation.email} joined ${team?.name ?? "your team"}`,
          intro: `${invitation.email} accepted your invitation.`,
          details: [{ label: "Team", value: team?.name ?? "Your team" }],
          actionUrl: `${base}/dashboard/team`,
          actionLabel: "See the team",
        });
        await enqueueEmail({
          kind: "invite_accepted",
          toEmail: inviter.email,
          relatedType: "team",
          relatedId: teamId,
          dedupeKey: `invite-accepted:${teamId}:${invitation.email}`,
          payload: { subject: mail.subject, text: mail.text, html: mail.html },
        });
      }
    }
  } catch (mailError) {
    console.error("[account] invite accepted notice failed", mailError);
  }

  revalidatePath("/dashboard", "layout");
  revalidatePath("/dashboard/account");
  revalidatePath("/dashboard/team");
  return { ok: true, teamId };
}

export async function declineTeamInviteFromProfile(
  invitationId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user?.email) return { ok: false, error: "Please sign in again." };

  const admin = createAdminClient();
  const { data: invitation } = await admin
    .from("team_invitations")
    .select("id, team_id, email, invited_by, status")
    .eq("id", invitationId)
    .maybeSingle();

  if (!invitation || invitation.status !== "pending") {
    return { ok: false, error: "That invitation is no longer pending." };
  }
  if (invitation.email.trim().toLowerCase() !== user.email.trim().toLowerCase()) {
    return { ok: false, error: "This invitation was sent to a different email address." };
  }

  const { error } = await admin
    .from("team_invitations")
    .update({ status: "declined", resolved_at: new Date().toISOString() })
    .eq("id", invitation.id)
    .eq("status", "pending");
  if (error) return { ok: false, error: "That did not work. Please try again." };

  await logTeamActivity({
    teamId: invitation.team_id,
    actor: { userId: user.id },
    event: "invite_declined",
    summary: `${user.email} declined the team invitation`,
    target: { type: "invitation", id: invitation.id, name: invitation.email },
  });

  revalidatePath("/dashboard/account");
  revalidatePath("/dashboard/team");
  return { ok: true };
}

export async function confirmContactRecipientFromProfile(
  recipientId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user?.email) return { ok: false, error: "Please sign in again." };

  const admin = createAdminClient();
  const { data: recipient } = await admin
    .from("contact_recipients")
    .select("id, project_id, email, verified_at")
    .eq("id", recipientId)
    .maybeSingle();

  if (!recipient) {
    return { ok: false, error: "That email request was not found." };
  }
  if (recipient.email.trim().toLowerCase() !== user.email.trim().toLowerCase()) {
    return { ok: false, error: "This confirmation belongs to a different email address." };
  }
  if (recipient.verified_at) {
    revalidatePath("/dashboard/account");
    return { ok: true };
  }

  const { error } = await admin
    .from("contact_recipients")
    .update({ verified_at: new Date().toISOString() })
    .eq("id", recipient.id)
    .is("verified_at", null);
  if (error) return { ok: false, error: "Could not confirm that email address." };

  const { data: project } = await admin
    .from("projects")
    .select("team_id, name")
    .eq("id", recipient.project_id)
    .maybeSingle();
  if (project?.team_id) {
    await logTeamActivity({
      teamId: project.team_id,
      actor: { userId: user.id },
      event: "plugin_recipient_verified",
      category: "plugin",
      summary: `${user.email} confirmed contact form emails for ${project.name ?? "the website"}`,
      project: { id: recipient.project_id, name: project.name ?? "Website" },
      target: { type: "contact_recipient", id: recipient.id, name: recipient.email },
    });
  }

  revalidatePath("/dashboard/account");
  revalidatePath(`/dashboard/projects/${recipient.project_id}/plugins/contact`);
  return { ok: true };
}

export async function declineContactRecipientFromProfile(
  recipientId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user?.email) return { ok: false, error: "Please sign in again." };

  const admin = createAdminClient();
  const { data: recipient } = await admin
    .from("contact_recipients")
    .select("id, project_id, email, verified_at")
    .eq("id", recipientId)
    .maybeSingle();

  if (!recipient || recipient.verified_at) {
    return { ok: false, error: "That request is no longer pending." };
  }
  if (recipient.email.trim().toLowerCase() !== user.email.trim().toLowerCase()) {
    return { ok: false, error: "This request belongs to a different email address." };
  }

  const { error } = await admin
    .from("contact_recipients")
    .delete()
    .eq("id", recipient.id)
    .is("verified_at", null);
  if (error) return { ok: false, error: "Could not decline that request." };

  revalidatePath("/dashboard/account");
  revalidatePath(`/dashboard/projects/${recipient.project_id}/plugins/contact`);
  return { ok: true };
}

export async function acceptTransferFromProfile(
  transferId: string,
  targetTeamId: string,
): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user?.email) return { ok: false, error: "Please sign in again." };

  const admin = createAdminClient();
  const { data: transfer } = await admin
    .from("ownership_transfers")
    .select("id, to_email, status, expires_at, token_hash")
    .eq("id", transferId)
    .maybeSingle();

  if (!transfer || transfer.status !== "pending") {
    return { ok: false, error: "That transfer request is no longer pending." };
  }
  if (new Date(transfer.expires_at).getTime() <= Date.now()) {
    return { ok: false, error: "That transfer request has expired." };
  }
  if (normalizeTransferEmail(transfer.to_email ?? "") !== normalizeTransferEmail(user.email)) {
    return { ok: false, error: "This transfer was sent to a different email address." };
  }

  const { data, error } = await supabase.rpc("accept_ownership_transfer", {
    p_token_hash: transfer.token_hash,
    p_team: targetTeamId,
  });
  if (error || !data || typeof data !== "object") {
    return { ok: false, error: mapTransferErrorCode(error) };
  }

  const result = data as {
    project_id: string;
    project_name: string;
    from_team_id: string;
    from_team_name: string;
    to_team_id: string;
    to_team_name: string;
  };

  const store = await cookies();
  store.set(TEAM_COOKIE, result.to_team_id, {
    path: "/",
    maxAge: 31536000,
    sameSite: "lax",
    httpOnly: false,
    secure: process.env.NODE_ENV === "production",
  });

  const actorName = user.email;
  const project = { id: result.project_id, name: result.project_name };
  await logTeamActivity({
    teamId: result.from_team_id,
    actor: { userId: user.id, name: actorName },
    event: "website_transferred_out",
    summary: `${actorName} accepted ${result.project_name}, so it moved to ${result.to_team_name}`,
    project,
  });
  await logTeamActivity({
    teamId: result.to_team_id,
    actor: { userId: user.id, name: actorName },
    event: "website_transferred_in",
    summary: `${actorName} accepted ${result.project_name} from ${result.from_team_name}`,
    project,
  });

  revalidatePath("/dashboard", "layout");
  revalidatePath("/dashboard/account");
  return {
    ok: true,
    message: `${result.project_name} moved into ${result.to_team_name}.`,
  };
}

export async function declineTransferFromProfile(
  transferId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user?.email) return { ok: false, error: "Please sign in again." };

  const admin = createAdminClient();
  const { data: transfer } = await admin
    .from("ownership_transfers")
    .select("id, project_id, from_team_id, to_email, status, expires_at")
    .eq("id", transferId)
    .maybeSingle();

  if (!transfer || transfer.status !== "pending") {
    return { ok: false, error: "That transfer request is no longer pending." };
  }
  if (normalizeTransferEmail(transfer.to_email ?? "") !== normalizeTransferEmail(user.email)) {
    return { ok: false, error: "This transfer was sent to a different email address." };
  }

  const { error } = await admin
    .from("ownership_transfers")
    .update({
      status: "declined",
      resolved_at: new Date().toISOString(),
      resolved_by: user.id,
    })
    .eq("id", transfer.id)
    .eq("status", "pending");
  if (error) return { ok: false, error: "Could not decline that transfer." };

  const { data: project } = await admin
    .from("projects")
    .select("name")
    .eq("id", transfer.project_id)
    .maybeSingle();

  await logTeamActivity({
    teamId: transfer.from_team_id,
    actor: { userId: user.id, name: user.email },
    event: "website_transfer_declined",
    summary: `${user.email} declined the transfer of ${project?.name ?? "the website"}`,
    project: { id: transfer.project_id, name: project?.name ?? "Website" },
    target: { type: "transfer", id: transfer.id, name: transfer.to_email },
  });

  revalidatePath("/dashboard/account");
  return { ok: true };
}
