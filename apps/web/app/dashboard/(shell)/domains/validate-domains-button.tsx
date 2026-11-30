"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { InfoBox } from "@/components/app/info-box";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import {
  validateTeamDomainAction,
  validateTeamDomainsAction,
  type TeamValidationSummary,
} from "./actions";

export function TeamValidateAllButton({
  totalDomains,
}: {
  totalDomains: number;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<TeamValidationSummary | null>(null);

  if (totalDomains === 0) return null;

  async function validateAll() {
    setBusy(true);
    setError(null);
    const result = await validateTeamDomainsAction();
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setSummary(result.summary);
    toast(
      `Checked ${result.summary.total} domain(s) · ${result.summary.fixedCount} fixed`,
    );
    router.refresh();
  }

  return (
    <div className="mb-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-border bg-surface p-4">
        <div>
          <p className="text-sm font-semibold text-text">
            Domain taking too long to connect?
          </p>
          <p className="mt-0.5 text-sm text-text-muted">
            Run a full validation to re-check DNS, retry SSL certificates, and automatically fix routing issues.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          loading={busy}
          loadingLabel="Validating..."
          onClick={() => void validateAll()}
        >
          <ShieldCheck className="h-4 w-4" aria-hidden />
          Validate &amp; fix all
        </Button>
      </div>

      {error ? (
        <p className="mt-2 text-sm text-danger-text" role="alert">
          {error}
        </p>
      ) : null}

      {summary ? (
        <InfoBox
          variant={summary.issueCount === 0 ? "success" : "info"}
          className="mt-3"
        >
          <p className="font-semibold">
            Validated {summary.total} domain(s) · {summary.live} live ·{" "}
            {summary.fixedCount} repaired · {summary.issueCount} with remaining
            notices
          </p>
          <ul className="mt-2 grid gap-1.5">
            {summary.results.map((item) => (
              <li key={item.domainId}>
                <span className="font-semibold text-text">
                  {item.displayName}
                </span>{" "}
                ({item.status})
                {item.fixed.length > 0 ? (
                  <span className="text-success-text">
                    {" "}
                    — Fixed: {item.fixed.join(" ")}
                  </span>
                ) : null}
                {item.issues.length > 0 ? (
                  <span className="text-warning-text">
                    {" "}
                    — Needs attention: {item.issues.join(" ")}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </InfoBox>
      ) : null}
    </div>
  );
}

export function ValidateRowDomainButton({
  domainId,
  manageHref,
}: {
  domainId: string;
  manageHref?: string | null;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  async function validateOne() {
    setBusy(true);
    const result = await validateTeamDomainAction(domainId);
    setBusy(false);
    if (!result.ok) {
      toast(result.error);
      return;
    }
    const { report } = result;
    if (report.summary.fixedCount > 0) {
      toast(report.fixed[0] ?? "Domain repaired");
    } else if (report.issues.length > 0) {
      toast(report.issues[0] ?? "Validation complete");
    } else {
      toast(`${report.domain.displayName} is live`);
    }
    router.refresh();
  }

  return (
    <div className="inline-flex flex-wrap items-center gap-2">
      <Button
        type="button"
        size="sm"
        variant="ghost"
        loading={busy}
        loadingLabel="Fixing..."
        onClick={() => void validateOne()}
      >
        Validate &amp; fix
      </Button>
      {manageHref ? (
        <Link
          href={manageHref}
          className="text-sm font-semibold text-primary hover:underline"
        >
          Manage
        </Link>
      ) : null}
    </div>
  );
}
