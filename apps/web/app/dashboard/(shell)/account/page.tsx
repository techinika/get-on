import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AppPage } from "@/components/app/app-page";
import { PageHeader } from "@/components/app/page-header";
import { AppCard } from "@/components/app/card";
import { SettingsSection } from "@/components/app/settings-section";
import { Badge } from "@/components/ui/badge";
import { MarketingPreference, PasswordForm, ProfileForm } from "@/components/app/account-forms";
import {
  AccountNotifications,
  type ContactRecipientNotification,
  type TeamInviteNotification,
  type TransferNotification,
} from "@/components/app/account-notifications";
import { AppearanceSetting } from "@/components/app/appearance-setting";
import { DeleteAccount } from "@/components/app/delete-account";
import { getShellData } from "@/lib/dashboard";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Account",
};

export default async function AccountPage() {
  const data = await getShellData();
  if (!data) {
    redirect("/login");
  }

  const supabase = await createClient();
  const admin = createAdminClient();
  const userEmail = data.user.email.trim();
  const nowIso = new Date().toISOString();
  const nowMs = Date.parse(nowIso);

  const [
    { data: preferences },
    { data: factors },
    { data: inviteRows },
    { data: recipientRows },
    { data: transferRows },
  ] = await Promise.all([
    supabase
      .from("email_preferences")
      .select("marketing_opt_in")
      .eq("user_id", data.user.id)
      .maybeSingle(),
    supabase.auth.mfa.listFactors(),
    userEmail
      ? admin
          .from("team_invitations")
          .select("id, team_id, role, expires_at, invited_by")
          .eq("status", "pending")
          .gt("expires_at", nowIso)
          .ilike("email", userEmail)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] }),
    userEmail
      ? admin
          .from("contact_recipients")
          .select("id, project_id, email, token_expires_at")
          .is("verified_at", null)
          .ilike("email", userEmail)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] }),
    userEmail
      ? admin
          .from("ownership_transfers")
          .select("id, project_id, from_team_id, expires_at")
          .eq("status", "pending")
          .gt("expires_at", nowIso)
          .ilike("to_email", userEmail)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] }),
  ]);

  const activeRecipients = (recipientRows ?? []).filter(
    (row) => !row.token_expires_at || Date.parse(row.token_expires_at) > nowMs,
  );

  const teamIds = Array.from(
    new Set([
      ...(inviteRows ?? []).map((row) => String(row.team_id)),
      ...(transferRows ?? []).map((row) => String(row.from_team_id)),
    ]),
  );
  const projectIds = Array.from(
    new Set([
      ...activeRecipients.map((row) => String(row.project_id)),
      ...(transferRows ?? []).map((row) => String(row.project_id)),
    ]),
  );
  const inviterIds = Array.from(
    new Set(
      (inviteRows ?? [])
        .map((row) => (row.invited_by ? String(row.invited_by) : null))
        .filter((id): id is string => Boolean(id)),
    ),
  );

  const [{ data: teamsLookup }, { data: projectsLookup }, { data: invitersLookup }] =
    await Promise.all([
      teamIds.length
        ? admin.from("teams").select("id, name").in("id", teamIds)
        : Promise.resolve({ data: [] }),
      projectIds.length
        ? admin.from("projects").select("id, name").in("id", projectIds)
        : Promise.resolve({ data: [] }),
      inviterIds.length
        ? admin.from("profiles").select("id, full_name, email").in("id", inviterIds)
        : Promise.resolve({ data: [] }),
    ]);

  const teamNameById = new Map((teamsLookup ?? []).map((t) => [String(t.id), String(t.name)]));
  const projectNameById = new Map(
    (projectsLookup ?? []).map((p) => [String(p.id), String(p.name)]),
  );
  const inviterNameById = new Map(
    (invitersLookup ?? []).map((u) => [
      String(u.id),
      String(u.full_name || u.email || "A teammate"),
    ]),
  );

  const teamInvites: TeamInviteNotification[] = (inviteRows ?? []).map((row) => ({
    id: String(row.id),
    teamId: String(row.team_id),
    teamName: teamNameById.get(String(row.team_id)) ?? "A team",
    role: String(row.role ?? "viewer"),
    inviterLabel: row.invited_by
      ? (inviterNameById.get(String(row.invited_by)) ?? "A teammate")
      : "A teammate",
    expiresAt: String(row.expires_at),
  }));

  const contactRequests: ContactRecipientNotification[] = activeRecipients.map((row) => ({
    id: String(row.id),
    projectId: String(row.project_id),
    projectName: projectNameById.get(String(row.project_id)) ?? "Website",
    email: String(row.email),
  }));

  const transfers: TransferNotification[] = (transferRows ?? []).map((row) => ({
    id: String(row.id),
    projectId: String(row.project_id),
    projectName: projectNameById.get(String(row.project_id)) ?? "Website",
    fromTeamId: String(row.from_team_id),
    fromTeamName: teamNameById.get(String(row.from_team_id)) ?? "Another team",
    expiresAt: String(row.expires_at),
  }));

  const eligibleTeams = data.teams
    .filter((team) => team.role === "owner" || team.role === "admin")
    .map((team) => ({ id: team.id, name: team.name }));

  const authenticator = factors?.totp.find((factor) => factor.status === "verified") ?? null;
  const authenticatorSince = authenticator?.created_at
    ? new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric" }).format(
        new Date(authenticator.created_at),
      )
    : null;

  return (
    <AppPage width="narrow">
      <PageHeader
        breadcrumbs={[{ label: "Account" }]}
        title="Account"
        description="Your personal details and settings."
      />

      <AppCard className="px-6">
        <SettingsSection
          title="Invitations & notifications"
          description="Pending team invitations, email notification requests, and website transfers sent to your email."
        >
          <AccountNotifications
            teamInvites={teamInvites}
            contactRequests={contactRequests}
            transfers={transfers}
            eligibleTeams={eligibleTeams}
          />
        </SettingsSection>

        <SettingsSection
          title="Profile"
          description="How we address you and where we send your receipts."
        >
          <ProfileForm fullName={data.user.name} email={data.user.email} />
        </SettingsSection>

        <SettingsSection
          title="Email preferences"
          description="Choose whether we can send you product news and tips."
        >
          <MarketingPreference enabled={Boolean(preferences?.marketing_opt_in)} />
        </SettingsSection>

        <SettingsSection title="Password" description="Choose a password you have not used before.">
          <PasswordForm />
        </SettingsSection>

        <SettingsSection
          title="Two-step sign-in"
          description="The authenticator app we ask for when you sign in."
        >
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-text">Authenticator app</p>
              <p className="mt-1 text-sm text-text-muted">
                {authenticatorSince
                  ? `On since ${authenticatorSince}.`
                  : "Not set up. You will be asked to set it up when you sign in."}
              </p>
            </div>
            <Badge variant={authenticator ? "live" : "neutral"} dot={Boolean(authenticator)}>
              {authenticator ? "On" : "Off"}
            </Badge>
          </div>
        </SettingsSection>

        <SettingsSection title="Appearance" description="Choose how Get-On looks for you.">
          <AppearanceSetting />
        </SettingsSection>

        <SettingsSection
          title="Delete account"
          description="We will help you export your data first."
        >
          <DeleteAccount />
        </SettingsSection>
      </AppCard>
    </AppPage>
  );
}
