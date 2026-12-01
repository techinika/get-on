"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowRightLeft, Bell, Check, Mail, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import {
  acceptTeamInviteFromProfile,
  acceptTransferFromProfile,
  confirmContactRecipientFromProfile,
  declineContactRecipientFromProfile,
  declineTeamInviteFromProfile,
  declineTransferFromProfile,
} from "@/app/dashboard/(shell)/account/actions";

export type TeamInviteNotification = {
  id: string;
  teamId: string;
  teamName: string;
  role: string;
  inviterLabel: string;
  expiresAt: string;
};

export type ContactRecipientNotification = {
  id: string;
  projectId: string;
  projectName: string;
  email: string;
};

export type TransferNotification = {
  id: string;
  projectId: string;
  projectName: string;
  fromTeamId: string;
  fromTeamName: string;
  expiresAt: string;
};

export type DestinationTeamOption = {
  id: string;
  name: string;
};

function formatDateLabel(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "soon";
  return new Intl.DateTimeFormat("en", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

export function AccountNotifications({
  teamInvites,
  contactRequests,
  transfers,
  eligibleTeams,
}: {
  teamInvites: TeamInviteNotification[];
  contactRequests: ContactRecipientNotification[];
  transfers: TransferNotification[];
  eligibleTeams: DestinationTeamOption[];
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [busyKey, setBusyKey] = React.useState<string | null>(null);
  const [transferTeamById, setTransferTeamById] = React.useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const transfer of transfers) {
      const candidate =
        eligibleTeams.find((team) => team.id !== transfer.fromTeamId)?.id ??
        eligibleTeams[0]?.id ??
        "";
      initial[transfer.id] = candidate;
    }
    return initial;
  });

  const total = teamInvites.length + contactRequests.length + transfers.length;

  async function handleAcceptInvite(invite: TeamInviteNotification) {
    setBusyKey(`invite-accept:${invite.id}`);
    try {
      const result = await acceptTeamInviteFromProfile(invite.id);
      if (!result.ok) {
        toast(result.error, "error");
        return;
      }
      toast(`You joined ${invite.teamName}.`, "success");
      router.refresh();
    } finally {
      setBusyKey(null);
    }
  }

  async function handleDeclineInvite(invite: TeamInviteNotification) {
    setBusyKey(`invite-decline:${invite.id}`);
    try {
      const result = await declineTeamInviteFromProfile(invite.id);
      if (!result.ok) {
        toast(result.error, "error");
        return;
      }
      toast(`Declined invitation to ${invite.teamName}.`, "info");
      router.refresh();
    } finally {
      setBusyKey(null);
    }
  }

  async function handleConfirmRecipient(request: ContactRecipientNotification) {
    setBusyKey(`recipient-accept:${request.id}`);
    try {
      const result = await confirmContactRecipientFromProfile(request.id);
      if (!result.ok) {
        toast(result.error, "error");
        return;
      }
      toast(`You will now receive contact messages from ${request.projectName}.`, "success");
      router.refresh();
    } finally {
      setBusyKey(null);
    }
  }

  async function handleDeclineRecipient(request: ContactRecipientNotification) {
    setBusyKey(`recipient-decline:${request.id}`);
    try {
      const result = await declineContactRecipientFromProfile(request.id);
      if (!result.ok) {
        toast(result.error, "error");
        return;
      }
      toast("Email notification request declined.", "info");
      router.refresh();
    } finally {
      setBusyKey(null);
    }
  }

  async function handleAcceptTransfer(transfer: TransferNotification) {
    const teamId = transferTeamById[transfer.id];
    if (!teamId) {
      toast("Choose a team to move the website into.", "error");
      return;
    }
    setBusyKey(`transfer-accept:${transfer.id}`);
    try {
      const result = await acceptTransferFromProfile(transfer.id, teamId);
      if (!result.ok) {
        toast(result.error, "error");
        return;
      }
      toast(result.message, "success");
      router.refresh();
    } finally {
      setBusyKey(null);
    }
  }

  async function handleDeclineTransfer(transfer: TransferNotification) {
    setBusyKey(`transfer-decline:${transfer.id}`);
    try {
      const result = await declineTransferFromProfile(transfer.id);
      if (!result.ok) {
        toast(result.error, "error");
        return;
      }
      toast(`Declined transfer for ${transfer.projectName}.`, "info");
      router.refresh();
    } finally {
      setBusyKey(null);
    }
  }

  if (total === 0) {
    return (
      <div className="flex items-start gap-3 rounded-app-card border border-border bg-surface-muted/40 p-4 text-sm text-text-muted">
        <Bell size={18} strokeWidth={1.75} className="mt-0.5 shrink-0 text-text-muted" aria-hidden />
        <p>
          You have no pending invitations or email notification requests right now. Team invites,
          contact message requests, and website transfers sent to your email will appear here.
        </p>
      </div>
    );
  }

  return (
    <ul className="space-y-3">
      {teamInvites.map((invite) => (
        <li
          key={`invite-${invite.id}`}
          className="flex flex-col gap-3 rounded-app-card border border-border bg-surface p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary">
              <Users size={18} aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-text">
                Team invitation: {invite.teamName}
              </p>
              <p className="mt-0.5 text-xs text-text-muted">
                {invite.inviterLabel} invited you as{" "}
                <span className="font-medium text-text">{invite.role}</span> · expires{" "}
                {formatDateLabel(invite.expiresAt)}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={busyKey !== null}
              loading={busyKey === `invite-decline:${invite.id}`}
              loadingLabel="Declining..."
              onClick={() => handleDeclineInvite(invite)}
            >
              <X size={14} aria-hidden />
              Decline
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={busyKey !== null}
              loading={busyKey === `invite-accept:${invite.id}`}
              loadingLabel="Joining..."
              onClick={() => handleAcceptInvite(invite)}
            >
              <Check size={14} aria-hidden />
              Accept
            </Button>
          </div>
        </li>
      ))}

      {contactRequests.map((request) => (
        <li
          key={`recipient-${request.id}`}
          className="flex flex-col gap-3 rounded-app-card border border-border bg-surface p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent-text">
              <Mail size={18} aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-text">
                Contact messages for {request.projectName}
              </p>
              <p className="mt-0.5 text-xs text-text-muted">
                Confirm to receive contact form messages from{" "}
                <span className="font-medium text-text">{request.projectName}</span> at{" "}
                {request.email}.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={busyKey !== null}
              loading={busyKey === `recipient-decline:${request.id}`}
              loadingLabel="Removing..."
              onClick={() => handleDeclineRecipient(request)}
            >
              <X size={14} aria-hidden />
              Decline
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={busyKey !== null}
              loading={busyKey === `recipient-accept:${request.id}`}
              loadingLabel="Confirming..."
              onClick={() => handleConfirmRecipient(request)}
            >
              <Check size={14} aria-hidden />
              Confirm email
            </Button>
          </div>
        </li>
      ))}

      {transfers.map((transfer) => {
        const destinationTeams = eligibleTeams.filter((team) => team.id !== transfer.fromTeamId);
        return (
          <li
            key={`transfer-${transfer.id}`}
            className="flex flex-col gap-3 rounded-app-card border border-border bg-surface p-4"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary">
                  <ArrowRightLeft size={18} aria-hidden />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-text">
                    Website transfer: {transfer.projectName}
                  </p>
                  <p className="mt-0.5 text-xs text-text-muted">
                    Offered from {transfer.fromTeamName} · expires{" "}
                    {formatDateLabel(transfer.expiresAt)}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {destinationTeams.length > 0 ? (
                  <select
                    aria-label={`Destination team for ${transfer.projectName}`}
                    value={transferTeamById[transfer.id] ?? destinationTeams[0]?.id ?? ""}
                    onChange={(event) =>
                      setTransferTeamById((prev) => ({
                        ...prev,
                        [transfer.id]: event.target.value,
                      }))
                    }
                    className="h-9 rounded-md border border-border bg-surface px-2.5 text-xs text-text"
                  >
                    {destinationTeams.map((team) => (
                      <option key={team.id} value={team.id}>
                        Move to: {team.name}
                      </option>
                    ))}
                  </select>
                ) : null}
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={busyKey !== null}
                  loading={busyKey === `transfer-decline:${transfer.id}`}
                  loadingLabel="Declining..."
                  onClick={() => handleDeclineTransfer(transfer)}
                >
                  <X size={14} aria-hidden />
                  Decline
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={busyKey !== null || destinationTeams.length === 0}
                  loading={busyKey === `transfer-accept:${transfer.id}`}
                  loadingLabel="Accepting..."
                  onClick={() => handleAcceptTransfer(transfer)}
                >
                  <Check size={14} aria-hidden />
                  Accept
                </Button>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
