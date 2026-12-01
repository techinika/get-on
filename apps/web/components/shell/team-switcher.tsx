"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronsUpDown, Plus, Users } from "lucide-react";
import { ShellMenu, ShellMenuItem } from "@/components/shell/shell-menu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";
import { PLAN_BADGE } from "@/components/shell/plan-badge";
import type { ShellTeam } from "@/components/shell/types";
import { createEnterpriseTeam } from "@/app/dashboard/(shell)/team/actions";
import { cn } from "@/lib/utils";

export const TEAM_COOKIE = "gs_team";

export type TeamSwitcherProps = {
  teams: ShellTeam[];
  currentTeamId: string;
  /** Compact form used on small screens. */
  compact?: boolean;
};

export function TeamSwitcher({ teams, currentTeamId, compact = false }: TeamSwitcherProps) {
  const router = useRouter();
  const [addOpen, setAddOpen] = React.useState(false);
  const [newName, setNewName] = React.useState("");
  const [creating, setCreating] = React.useState(false);
  const [createError, setCreateError] = React.useState<string | null>(null);
  const [pendingTeamId, setPendingTeamId] = React.useState<string | null>(null);
  const handledTeam = React.useRef<string | null>(null);
  const current = teams.find((team) => team.id === currentTeamId) ?? teams[0];
  const canCreateTeam = teams.some((team) => team.planId === "enterprise");

  React.useEffect(() => {
    if (!pendingTeamId || handledTeam.current === pendingTeamId) return;
    handledTeam.current = pendingTeamId;
    document.cookie = `${TEAM_COOKIE}=${pendingTeamId}; path=/; max-age=31536000; samesite=lax`;
    router.push("/dashboard");
    router.refresh();
  }, [pendingTeamId, router]);

  function selectTeam(teamId: string) {
    setPendingTeamId(teamId);
  }

  async function handleCreateTeam(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreateError(null);
    setCreating(true);
    try {
      const result = await createEnterpriseTeam(newName);
      if (!result.ok) {
        setCreateError(result.error);
        return;
      }
      setAddOpen(false);
      setNewName("");
      selectTeam(result.teamId);
    } catch {
      setCreateError("We could not create that team. Please try again.");
    } finally {
      setCreating(false);
    }
  }

  if (!current) return null;

  return (
    <>
      <ShellMenu
        label="Your teams"
        width={280}
        trigger={(props) => (
          <button
            type="button"
            {...props}
            className={cn(
              "flex h-10 items-center gap-2 rounded-input px-2 transition-colors hover:bg-row-hover",
              compact ? "max-w-[190px]" : "max-w-[240px]",
            )}
          >
            <span
              aria-hidden
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-text"
            >
              <Users size={14} strokeWidth={1.75} />
            </span>
            <span className="truncate text-[15px] font-semibold text-text">{current.name}</span>
            <ChevronsUpDown size={16} strokeWidth={1.75} aria-hidden className="shrink-0 text-text-muted" />
          </button>
        )}
      >
        <p className="px-3 py-2 text-label-caps">Your teams</p>
        {teams.map((team) => {
          const active = team.id === currentTeamId;
          const badge = PLAN_BADGE[team.planId];
          return (
            <button
              key={team.id}
              type="button"
              role="menuitemradio"
              aria-checked={active}
              onClick={() => selectTeam(team.id)}
              className={cn(
                "flex min-h-[52px] w-full items-center gap-2 rounded-[10px] px-3 py-2 text-left transition-colors hover:bg-row-hover",
                active && "bg-primary-soft",
              )}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold text-text">
                  {team.name}
                </span>
                {team.isPersonal ? (
                  <span className="block text-xs text-text-muted">Personal</span>
                ) : null}
              </span>
              <Badge variant={badge.variant} className="shrink-0">
                {badge.label}
              </Badge>
              {active ? (
                <Check size={16} strokeWidth={2} aria-hidden className="shrink-0 text-primary" />
              ) : null}
            </button>
          );
        })}
        <div role="separator" className="my-1 h-px bg-border" />
        <ShellMenuItem
          onClick={() => {
            setCreateError(null);
            setAddOpen(true);
          }}
        >
          <Plus size={18} strokeWidth={1.75} aria-hidden />
          Add another team
        </ShellMenuItem>
      </ShellMenu>

      <Dialog
        open={addOpen}
        onClose={() => {
          if (!creating) setAddOpen(false);
        }}
        title="Add another team"
        dismissible={!creating}
        footer={
          canCreateTeam ? undefined : (
            <>
              <Button variant="secondary" size="md" onClick={() => setAddOpen(false)}>
                Close
              </Button>
              <Button variant="primary" size="md" onClick={() => router.push("/dashboard/plan")}>
                See plans
              </Button>
            </>
          )
        }
      >
        {canCreateTeam ? (
          <form onSubmit={handleCreateTeam} className="space-y-4">
            <p className="text-sm leading-6 text-text-muted">
              Every new team starts on the Free plan and is billed separately if you choose to
              upgrade it later.
            </p>
            <div>
              <Label htmlFor="new-team-name">Team name</Label>
              <Input
                id="new-team-name"
                className="mt-1.5"
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
                placeholder="e.g. Client Studio"
                maxLength={60}
                error={createError ?? undefined}
                disabled={creating}
              />
            </div>
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                size="md"
                disabled={creating}
                onClick={() => setAddOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="md"
                loading={creating}
                loadingLabel="Creating..."
              >
                Create free team
              </Button>
            </div>
          </form>
        ) : (
          <p className="text-base leading-6 text-text-muted">
            Every account includes one free team. Upgrade to Enterprise to create extra teams on
            the Free plan (each billed separately if upgraded).
          </p>
        )}
      </Dialog>
    </>
  );
}
