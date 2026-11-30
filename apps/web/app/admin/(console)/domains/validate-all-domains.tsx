"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RefreshCw, ShieldCheck } from "lucide-react";
import { AppCard } from "@/components/app/card";
import { InfoBox } from "@/components/app/info-box";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import type { AdminBatchValidationSummary } from "@/lib/domains/admin-actions";
import { validateAllDomainsAction } from "./actions";

export function ValidateAllDomainsPanel({
  totalDomains,
}: {
  totalDomains: number;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState<"all" | "issues" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<AdminBatchValidationSummary | null>(null);

  async function runBatch(scope: "all" | "issues") {
    setBusy(scope);
    setError(null);
    const result = await validateAllDomainsAction(scope);
    setBusy(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setSummary(result.summary);
    toast(
      `Validated ${result.summary.total} domain(s) · ${result.summary.fixedDomains} fixed`,
    );
    router.refresh();
  }

  return (
    <div className="mb-5">
      <AppCard className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold text-text">
              Domain validation &amp; auto-repair
            </h2>
            <p className="mt-0.5 text-sm text-text-muted">
              Check DNS, retry stalled SSL validation, recreate missing edge hostnames, and repair routing pointers across {totalDomains} domain{totalDomains === 1 ? "" : "s"}.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={totalDomains === 0 || busy === "all"}
              loading={busy === "issues"}
              loadingLabel="Validating pending..."
              onClick={() => void runBatch("issues")}
            >
              <RefreshCw className="h-4 w-4" aria-hidden />
              Validate pending &amp; issues
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={totalDomains === 0 || busy === "issues"}
              loading={busy === "all"}
              loadingLabel="Validating all..."
              onClick={() => void runBatch("all")}
            >
              <ShieldCheck className="h-4 w-4" aria-hidden />
              Validate all domains
            </Button>
          </div>
        </div>

        {error ? (
          <p className="mt-3 text-sm text-danger-text" role="alert">
            {error}
          </p>
        ) : null}

        {summary ? (
          <div className="mt-4 border-t border-border pt-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Badge variant="neutral">Checked: {summary.total}</Badge>
              <Badge variant="live">Live: {summary.live}</Badge>
              <Badge variant={summary.fixedDomains > 0 ? "primary" : "neutral"}>
                Fixed: {summary.fixedDomains}
              </Badge>
              <Badge variant={summary.domainsWithIssues > 0 ? "draft" : "neutral"}>
                With issues: {summary.domainsWithIssues}
              </Badge>
              {summary.failed > 0 ? (
                <Badge variant="danger">Errors: {summary.failed}</Badge>
              ) : null}
            </div>

            {summary.results.length === 0 ? (
              <InfoBox variant="info" className="mt-3">
                No domains matched that validation scope.
              </InfoBox>
            ) : (
              <div className="mt-3 max-h-[360px] overflow-auto rounded-card border border-border">
                <table className="w-full min-w-[720px] border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-border bg-surface-muted text-xs uppercase text-text-muted">
                      <th className="px-3 py-2 font-semibold">Domain</th>
                      <th className="px-3 py-2 font-semibold">Status</th>
                      <th className="px-3 py-2 font-semibold">Auto-fixes applied</th>
                      <th className="px-3 py-2 font-semibold">Remaining issues</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.results.map((item) => (
                      <tr
                        key={item.domainId}
                        className="border-b border-border last:border-b-0"
                      >
                        <td className="px-3 py-2 font-medium text-text">
                          <Link
                            href={`/admin/domains/${item.domainId}`}
                            className="text-primary hover:underline"
                          >
                            {item.displayName}
                          </Link>
                        </td>
                        <td className="px-3 py-2 text-text">
                          {item.beforeStatus === item.afterStatus ? (
                            item.afterStatus
                          ) : (
                            <span className="font-semibold text-success-text">
                              {item.beforeStatus} → {item.afterStatus}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {item.fixed.length > 0 ? (
                            <ul className="grid gap-0.5 text-success-text">
                              {item.fixed.map((fix) => (
                                <li key={fix}>• {fix}</li>
                              ))}
                            </ul>
                          ) : (
                            <span className="text-text-muted">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {item.error ? (
                            <span className="text-danger-text">{item.error}</span>
                          ) : item.issues.length > 0 ? (
                            <ul className="grid gap-0.5 text-warning-text">
                              {item.issues.map((issue) => (
                                <li key={issue}>• {issue}</li>
                              ))}
                            </ul>
                          ) : (
                            <span className="text-success-text">No issues</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}
      </AppCard>
    </div>
  );
}
