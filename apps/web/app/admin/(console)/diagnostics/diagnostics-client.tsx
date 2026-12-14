"use client";

import * as React from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Database,
  Globe,
  CreditCard,
  Mail,
  MinusCircle,
  Play,
  RefreshCw,
  Send,
  ShieldCheck,
  Cloud,
  XCircle,
} from "lucide-react";
import { AppCard } from "@/components/app/card";
import { InfoBox } from "@/components/app/info-box";
import { Section } from "@/components/app/section";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  DIAGNOSTIC_CATEGORIES,
  type DiagnosticCategory,
  type DiagnosticCheck,
  type DiagnosticStatus,
} from "@/lib/diagnostics/audit";
import type {
  DiagnosticProbeId,
  DiagnosticsReport,
  ProbeResult,
} from "@/lib/diagnostics/server";

type Props = {
  initialReport: DiagnosticsReport;
  defaultTestEmail: string;
};

const PROBE_DEFINITIONS: Array<{
  id: Exclude<DiagnosticProbeId, "all" | "email_send_test">;
  label: string;
  description: string;
  category: DiagnosticCategory;
}> = [
  {
    id: "supabase",
    label: "Supabase DB Query",
    description: "Timed service-role read against ai_settings.",
    category: "database",
  },
  {
    id: "email_config",
    label: "Email Stream Routing",
    description: "Resolves transactional, billing & marketing transports.",
    category: "email",
  },
  {
    id: "ai",
    label: "AI Supplier Live Ping",
    description: "Runs a tiny prompt on the active AI supplier (Bedrock / Workers AI / Fake).",
    category: "ai",
  },
  {
    id: "worker",
    label: "Cloudflare Worker HMAC",
    description: "Signed GET check against the API worker relay.",
    category: "cloudflare",
  },
  {
    id: "domains",
    label: "Domains & DoH Check",
    description: "Verifies Cloudflare SaaS fallback origin, routes, and DoH.",
    category: "domains",
  },
  {
    id: "billing",
    label: "Payments Gateway Auth",
    description: "Verifies Pesapal credentials / token endpoint (or fake mode).",
    category: "billing",
  },
];

function statusMeta(status: DiagnosticStatus): {
  label: string;
  variant: "live" | "draft" | "danger" | "neutral";
  Icon: React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
} {
  switch (status) {
    case "ready":
      return { label: "Ready", variant: "live", Icon: CheckCircle2 };
    case "warning":
      return { label: "Warning", variant: "draft", Icon: AlertTriangle };
    case "error":
      return { label: "Error", variant: "danger", Icon: XCircle };
    case "off":
    default:
      return { label: "Simulated / Off", variant: "neutral", Icon: MinusCircle };
  }
}

function categoryIcon(category: DiagnosticCategory) {
  switch (category) {
    case "email":
      return Mail;
    case "ai":
      return Cpu;
    case "database":
      return Database;
    case "cloudflare":
      return Cloud;
    case "domains":
      return Globe;
    case "billing":
      return CreditCard;
    case "security":
      return ShieldCheck;
  }
}

function formatTime(iso: string): string {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(parsed);
}

function StatusBadge({ status }: { status: DiagnosticStatus }) {
  const { label, variant, Icon } = statusMeta(status);
  return (
    <Badge variant={variant}>
      <Icon size={13} strokeWidth={2} aria-hidden />
      {label}
    </Badge>
  );
}

export function DiagnosticsClient({ initialReport, defaultTestEmail }: Props) {
  const [report, setReport] = React.useState<DiagnosticsReport>(initialReport);
  const [selectedCategory, setSelectedCategory] = React.useState<DiagnosticCategory | "all">("all");
  const [problemsOnly, setProblemsOnly] = React.useState(false);

  const [probeResults, setProbeResults] = React.useState<Record<string, ProbeResult>>({});
  const [runningProbe, setRunningProbe] = React.useState<DiagnosticProbeId | null>(null);
  const [probeBannerError, setProbeBannerError] = React.useState<string | null>(null);

  const [testEmailTo, setTestEmailTo] = React.useState(defaultTestEmail);
  const [emailTestResult, setEmailTestResult] = React.useState<ProbeResult | null>(null);

  const [errorTab, setErrorTab] = React.useState<"email" | "ai" | "domains">("email");

  async function refreshSnapshot() {
    setProbeBannerError(null);
    setRunningProbe("all");
    try {
      const res = await fetch("/api/admin/diagnostics", { method: "GET", cache: "no-store" });
      const data = (await res.json()) as {
        ok?: boolean;
        report?: DiagnosticsReport;
        error?: string;
      };
      if (!res.ok || !data.report) {
        setProbeBannerError(data.error ?? "Could not refresh diagnostics report.");
        return;
      }
      setReport(data.report);
    } catch {
      setProbeBannerError("Network error while refreshing diagnostics.");
    } finally {
      setRunningProbe(null);
    }
  }

  async function runProbe(probe: DiagnosticProbeId) {
    setProbeBannerError(null);
    setRunningProbe(probe);
    try {
      const res = await fetch("/api/admin/diagnostics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          probe,
          ...(probe === "email_send_test" ? { testEmailTo } : {}),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        results?: ProbeResult[];
        report?: DiagnosticsReport;
        error?: string;
      };
      if (!res.ok) {
        setProbeBannerError(data.error ?? "Diagnostic probe request failed.");
        return;
      }
      if (data.report) {
        setReport(data.report);
      }
      if (Array.isArray(data.results)) {
        if (probe === "email_send_test") {
          setEmailTestResult(data.results[0] ?? null);
        } else {
          setProbeResults((prev) => {
            const next = { ...prev };
            for (const item of data.results ?? []) {
              next[item.probe] = item;
            }
            return next;
          });
        }
      }
    } catch {
      setProbeBannerError("Could not reach the diagnostics endpoint.");
    } finally {
      setRunningProbe(null);
    }
  }

  const { audit, recentErrors, db } = report;
  const visibleChecks = audit.checks.filter((check: DiagnosticCheck) => {
    if (selectedCategory !== "all" && check.category !== selectedCategory) return false;
    if (problemsOnly && check.status !== "error" && check.status !== "warning") return false;
    return true;
  });

  const totalRecentErrors =
    recentErrors.emailFailures.length +
    recentErrors.aiErrors.length +
    recentErrors.domainRuns.filter((r) => r.status !== "ok").length;

  return (
    <div className="space-y-8">
      {/* Top summary KPI strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <AppCard className="p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm text-text-muted">Ready checks</p>
            <CheckCircle2 size={18} className="text-success-text" aria-hidden />
          </div>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-text">
            {audit.summary.ready}
            <span className="text-sm font-normal text-text-muted"> / {audit.summary.total}</span>
          </p>
          <p className="mt-1 text-xs text-text-muted">
            Environment: {audit.runtime.nodeEnv}
            {audit.runtime.isProduction ? " (live mode)" : " (local/dev)"}
          </p>
        </AppCard>

        <AppCard className="p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm text-text-muted">Errors / Missing</p>
            <XCircle size={18} className="text-danger-text" aria-hidden />
          </div>
          <p
            className={cn(
              "mt-1 font-mono text-2xl font-bold tabular-nums",
              audit.summary.error > 0 ? "text-danger-text" : "text-text",
            )}
          >
            {audit.summary.error}
          </p>
          <p className="mt-1 text-xs text-text-muted">
            Missing credentials or broken runtime settings
          </p>
        </AppCard>

        <AppCard className="p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm text-text-muted">Warnings / Fallbacks</p>
            <AlertTriangle size={18} className="text-warning-text" aria-hidden />
          </div>
          <p
            className={cn(
              "mt-1 font-mono text-2xl font-bold tabular-nums",
              audit.summary.warning > 0 ? "text-warning-text" : "text-text",
            )}
          >
            {audit.summary.warning}
          </p>
          <p className="mt-1 text-xs text-text-muted">
            Simulated / Off checks: <span className="font-mono tabular-nums">{audit.summary.off}</span>
          </p>
        </AppCard>

        <AppCard className="p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm text-text-muted">Logged provider errors</p>
            <Activity size={18} className="text-text-muted" aria-hidden />
          </div>
          <p
            className={cn(
              "mt-1 font-mono text-2xl font-bold tabular-nums",
              totalRecentErrors > 0 ? "text-danger-text" : "text-text",
            )}
          >
            {totalRecentErrors}
          </p>
          <p className="mt-1 text-xs text-text-muted">
            Email: {recentErrors.emailFailures.length} · AI: {recentErrors.aiErrors.length} ·
            Domains: {recentErrors.domainRuns.filter((r) => r.status !== "ok").length}
          </p>
        </AppCard>
      </div>

      {/* Active runtime summary strip */}
      <AppCard className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-text">Active Platform Routing</h2>
            <p className="text-xs text-text-muted">
              Origin <span className="font-mono text-text">{audit.runtime.appOrigin}</span> · Worker{" "}
              <span className="font-mono text-text">{audit.runtime.workerOrigin}</span> · Email{" "}
              <span className="font-mono text-text">
                {audit.runtime.emailEffectiveTransactional}/{audit.runtime.emailEffectiveMarketing}
              </span>{" "}
              · AI <span className="font-mono text-text">{audit.runtime.aiProvider}</span> · Domains{" "}
              <span className="font-mono text-text">{audit.runtime.domainsProvider}</span> · Billing{" "}
              <span className="font-mono text-text">{audit.runtime.paymentProvider}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={runningProbe === "all"}
              onClick={() => void refreshSnapshot()}
            >
              <RefreshCw size={15} strokeWidth={1.75} aria-hidden />
              Refresh config
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={runningProbe === "all"}
              loadingLabel="Running checks..."
              onClick={() => void runProbe("all")}
            >
              <Play size={15} strokeWidth={1.75} aria-hidden />
              Run live provider checks
            </Button>
          </div>
        </div>
      </AppCard>

      {probeBannerError ? (
        <InfoBox variant="danger">{probeBannerError}</InfoBox>
      ) : null}

      {/* Interactive Live Probes & Email Test */}
      <Section
        title="Live API & Provider Probes"
        description="Execute non-destructive checks against external APIs, credentials, and outbound email routing."
        action={
          <span className="font-mono text-xs tabular-nums text-text-muted">
            Audit generated {formatTime(audit.generatedAt)}
          </span>
        }
      >
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* Probes Table Card (2 cols) */}
          <AppCard className="overflow-hidden lg:col-span-2">
            <div className="divide-y divide-border">
              {PROBE_DEFINITIONS.map((def) => {
                const res = probeResults[def.id];
                const isRunning =
                  runningProbe === def.id || runningProbe === "all";
                const Icon = categoryIcon(def.category);

                return (
                  <div
                    key={def.id}
                    className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start sm:justify-between"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Icon
                          size={16}
                          strokeWidth={1.75}
                          className="shrink-0 text-text-muted"
                          aria-hidden
                        />
                        <span className="text-sm font-semibold text-text">
                          {def.label}
                        </span>
                        {res ? <StatusBadge status={res.status} /> : null}
                        {res ? (
                          <span className="font-mono text-xs tabular-nums text-text-muted">
                            {res.latencyMs} ms
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-xs text-text-muted">
                        {res ? res.summary : def.description}
                      </p>
                      {res?.detail ? (
                        <p
                          className={cn(
                            "mt-1 text-xs",
                            res.status === "error"
                              ? "text-danger-text"
                              : res.status === "warning"
                                ? "text-warning-text"
                                : "text-text-muted",
                          )}
                        >
                          {res.detail}
                        </p>
                      ) : null}
                    </div>

                    <div className="shrink-0">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        loading={isRunning}
                        onClick={() => void runProbe(def.id)}
                      >
                        Run test
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </AppCard>

          {/* Send Test Email Card */}
          <AppCard className="p-5">
            <div className="flex items-center gap-2">
              <Mail size={18} strokeWidth={1.75} className="text-primary" aria-hidden />
              <h3 className="text-base font-semibold text-text">
                Send Diagnostic Test Email
              </h3>
            </div>
            <p className="mt-1 text-xs text-text-muted">
              Dispatches a real <span className="font-mono">admin_alert</span> message
              through the active email pipeline to verify deliverability and inspect
              provider response.
            </p>

            <form
              className="mt-4 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                void runProbe("email_send_test");
              }}
            >
              <div>
                <Label htmlFor="diag-test-email">Recipient email</Label>
                <Input
                  id="diag-test-email"
                  type="email"
                  required
                  value={testEmailTo}
                  onChange={(e) => setTestEmailTo(e.target.value)}
                  placeholder="admin@get-on.tech"
                  className="mt-1.5 h-10 text-sm"
                />
              </div>

              <Button
                type="submit"
                variant="primary"
                size="sm"
                className="w-full"
                loading={runningProbe === "email_send_test"}
                loadingLabel="Sending..."
              >
                <Send size={15} strokeWidth={1.75} aria-hidden />
                Send test email
              </Button>
            </form>

            {emailTestResult ? (
              <div className="mt-4 border-t border-border pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <StatusBadge status={emailTestResult.status} />
                  <span className="font-mono text-xs tabular-nums text-text-muted">
                    {emailTestResult.latencyMs} ms
                  </span>
                </div>
                <p className="mt-2 text-xs font-semibold text-text">
                  {emailTestResult.summary}
                </p>
                <p
                  className={cn(
                    "mt-1 text-xs",
                    emailTestResult.status === "error"
                      ? "text-danger-text"
                      : "text-text-muted",
                  )}
                >
                  {emailTestResult.detail}
                </p>
              </div>
            ) : null}

            <div className="mt-5 flex flex-wrap gap-3 border-t border-border pt-3 text-xs">
              <Link href="/admin/email" className="font-semibold text-primary hover:underline">
                Email settings
              </Link>
              <Link href="/admin/ai" className="font-semibold text-primary hover:underline">
                AI telemetry
              </Link>
              <Link href="/admin/operations" className="font-semibold text-primary hover:underline">
                Domain ops
              </Link>
            </div>
          </AppCard>
        </div>
      </Section>

      {/* Configuration & Missing Environment Checks */}
      <Section
        title="Configuration & Environment Audit"
        description="Checks active providers, fallback modes, missing environment variables, and insecure defaults. Raw secrets are never exposed."
        action={
          <label className="flex cursor-pointer items-center gap-2 text-sm text-text">
            <input
              type="checkbox"
              checked={problemsOnly}
              onChange={(e) => setProblemsOnly(e.target.checked)}
              className="h-4 w-4 rounded border-border-strong accent-primary"
            />
            <span>Problems only</span>
          </label>
        }
      >
        {/* Category filter bar */}
        <div className="mb-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSelectedCategory("all")}
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-input border px-3 text-xs font-semibold transition-colors",
              selectedCategory === "all"
                ? "border-primary bg-primary text-on-primary"
                : "border-border bg-surface text-text hover:bg-surface-muted",
            )}
          >
            All ({audit.summary.total})
          </button>
          {DIAGNOSTIC_CATEGORIES.map((cat) => {
            const counts = audit.summary.byCategory[cat.id];
            const issues = counts.error + counts.warning;
            const active = selectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className={cn(
                  "inline-flex h-9 items-center gap-1.5 rounded-input border px-3 text-xs font-semibold transition-colors",
                  active
                    ? "border-primary bg-primary text-on-primary"
                    : "border-border bg-surface text-text hover:bg-surface-muted",
                )}
              >
                <span>{cat.label}</span>
                {issues > 0 ? (
                  <span
                    className={cn(
                      "rounded px-1.5 py-0.5 font-mono text-[11px] tabular-nums",
                      active
                        ? "bg-white/20 text-on-primary"
                        : counts.error > 0
                          ? "bg-danger-soft text-danger-text"
                          : "bg-warning-soft text-warning-text",
                    )}
                  >
                    {issues}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {visibleChecks.length === 0 ? (
          <AppCard className="p-6 text-center">
            <p className="text-sm font-semibold text-text">
              No checks match this filter.
            </p>
            <p className="mt-1 text-xs text-text-muted">
              {problemsOnly
                ? "All checks in this category are ready or intentionally disabled."
                : "Try selecting another category."}
            </p>
          </AppCard>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {visibleChecks.map((check) => {
              const Icon = categoryIcon(check.category);
              return (
                <AppCard
                  key={check.id}
                  className={cn(
                    "p-5",
                    check.status === "error"
                      ? "border-danger-border"
                      : check.status === "warning"
                        ? "border-warning-border"
                        : undefined,
                  )}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Icon
                        size={17}
                        strokeWidth={1.75}
                        className="shrink-0 text-text-muted"
                        aria-hidden
                      />
                      <h3 className="text-sm font-semibold text-text">{check.title}</h3>
                    </div>
                    <StatusBadge status={check.status} />
                  </div>

                  <p className="mt-2 font-mono text-xs font-semibold text-text">
                    {check.activeSummary}
                  </p>
                  <p className="mt-1.5 text-sm text-text-muted">{check.details}</p>

                  {check.missingVars.length > 0 ? (
                    <div className="mt-3 rounded-input border border-danger-border bg-danger-soft/40 px-3 py-2">
                      <p className="text-xs font-semibold text-danger-text">
                        Missing or needs attention:
                      </p>
                      <p className="mt-0.5 font-mono text-xs text-danger-text">
                        {check.missingVars.join(", ")}
                      </p>
                    </div>
                  ) : null}

                  {check.remediation ? (
                    <p className="mt-2.5 text-xs text-text">
                      <span className="font-semibold">Fix:</span> {check.remediation}
                    </p>
                  ) : null}

                  <div className="mt-3 border-t border-border pt-2.5">
                    <p className="font-mono text-[11px] leading-relaxed text-text-muted">
                      Keys: {check.envVars.join(" · ")}
                    </p>
                  </div>
                </AppCard>
              );
            })}
          </div>
        )}
      </Section>

      {/* Recent Provider Errors & Job Runs */}
      <Section
        title="Recent Provider Errors & Health Telemetry"
        description="Latest failed email sends, failed or refused AI model requests, and domain automation runs."
      >
        <div className="mb-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setErrorTab("email")}
            className={cn(
              "inline-flex h-9 items-center gap-2 rounded-input border px-3 text-xs font-semibold transition-colors",
              errorTab === "email"
                ? "border-primary bg-primary text-on-primary"
                : "border-border bg-surface text-text hover:bg-surface-muted",
            )}
          >
            Email failures ({recentErrors.emailFailures.length})
          </button>
          <button
            type="button"
            onClick={() => setErrorTab("ai")}
            className={cn(
              "inline-flex h-9 items-center gap-2 rounded-input border px-3 text-xs font-semibold transition-colors",
              errorTab === "ai"
                ? "border-primary bg-primary text-on-primary"
                : "border-border bg-surface text-text hover:bg-surface-muted",
            )}
          >
            AI errors & refusals ({recentErrors.aiErrors.length})
          </button>
          <button
            type="button"
            onClick={() => setErrorTab("domains")}
            className={cn(
              "inline-flex h-9 items-center gap-2 rounded-input border px-3 text-xs font-semibold transition-colors",
              errorTab === "domains"
                ? "border-primary bg-primary text-on-primary"
                : "border-border bg-surface text-text hover:bg-surface-muted",
            )}
          >
            Domains & circuit health ({recentErrors.domainRuns.length})
          </button>
        </div>

        <AppCard className="overflow-hidden">
          {errorTab === "email" ? (
            recentErrors.emailFailures.length === 0 ? (
              <div className="p-6 text-sm text-text-muted">
                No recent failed or cancelled emails recorded in <span className="font-mono">email_log</span>.
                {db.emailSummary ? (
                  <span className="ml-1">
                    (Queued: <span className="font-mono tabular-nums">{db.emailSummary.queued ?? 0}</span> ·
                    Suppressions:{" "}
                    <span className="font-mono tabular-nums">{db.emailSummary.suppressions ?? 0}</span>)
                  </span>
                ) : null}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border bg-surface-muted text-xs text-text-muted">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Kind</th>
                      <th className="px-4 py-3 font-semibold">Recipient</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                      <th className="px-4 py-3 font-semibold">Attempts</th>
                      <th className="px-4 py-3 font-semibold">Error detail</th>
                      <th className="px-4 py-3 font-semibold">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {recentErrors.emailFailures.map((row) => (
                      <tr key={row.id}>
                        <td className="px-4 py-3 font-mono text-xs text-text">{row.kind}</td>
                        <td className="px-4 py-3 font-mono text-xs text-text-muted">{row.toMasked}</td>
                        <td className="px-4 py-3">
                          <Badge variant="danger">{row.status}</Badge>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs tabular-nums text-text-muted">
                          {row.attempts}
                        </td>
                        <td className="max-w-md px-4 py-3 text-xs text-danger-text">
                          {row.error ?? "No error message recorded"}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-xs tabular-nums text-text-muted">
                          {formatTime(row.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : null}

          {errorTab === "ai" ? (
            recentErrors.aiErrors.length === 0 ? (
              <div className="p-6 text-sm text-text-muted">
                No recent failed or refused AI requests logged in <span className="font-mono">ai_requests</span>.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border bg-surface-muted text-xs text-text-muted">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Task</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                      <th className="px-4 py-3 font-semibold">Error code</th>
                      <th className="px-4 py-3 font-semibold">Detail</th>
                      <th className="px-4 py-3 font-semibold">Models</th>
                      <th className="px-4 py-3 font-semibold">Latency</th>
                      <th className="px-4 py-3 font-semibold">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {recentErrors.aiErrors.map((row) => (
                      <tr key={row.id}>
                        <td className="px-4 py-3 font-mono text-xs text-text">{row.task}</td>
                        <td className="px-4 py-3">
                          <Badge variant={row.status === "refused" ? "draft" : "danger"}>
                            {row.status}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-danger-text">
                          {row.errorCode ?? "—"}
                        </td>
                        <td className="max-w-md px-4 py-3 text-xs text-danger-text">
                          {row.detail ?? "—"}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-text-muted">
                          {row.modelIds.length > 0 ? row.modelIds.join(", ") : "—"}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-xs tabular-nums text-text-muted">
                          {row.latencyMs != null ? `${row.latencyMs} ms` : "—"}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-xs tabular-nums text-text-muted">
                          {formatTime(row.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : null}

          {errorTab === "domains" ? (
            <div>
              {db.domainHealth ? (
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border bg-surface-muted/60 px-5 py-3 text-xs">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-semibold text-text">
                      Provider: <span className="font-mono">{db.domainHealth.provider ?? "unknown"}</span>
                    </span>
                    <Badge variant={db.domainHealth.circuit_open ? "danger" : "live"}>
                      {db.domainHealth.circuit_open ? "Circuit OPEN" : "Circuit closed"}
                    </Badge>
                  </div>
                  <div className="font-mono tabular-nums text-text-muted">
                    Requests: {db.domainHealth.total_requests ?? 0} · Failures:{" "}
                    {db.domainHealth.total_failures ?? 0} · Consecutive:{" "}
                    {db.domainHealth.consecutive_failures ?? 0}
                  </div>
                </div>
              ) : null}
              {recentErrors.domainRuns.length === 0 ? (
                <div className="p-6 text-sm text-text-muted">
                  No domain job runs recorded yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-border bg-surface-muted text-xs text-text-muted">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Job</th>
                        <th className="px-4 py-3 font-semibold">Status</th>
                        <th className="px-4 py-3 font-semibold">Items</th>
                        <th className="px-4 py-3 font-semibold">Duration</th>
                        <th className="px-4 py-3 font-semibold">Error</th>
                        <th className="px-4 py-3 font-semibold">Started</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {recentErrors.domainRuns.map((run) => (
                        <tr key={run.id}>
                          <td className="px-4 py-3 font-mono text-xs text-text">{run.job}</td>
                          <td className="px-4 py-3">
                            <Badge variant={run.status === "ok" ? "live" : "danger"}>
                              {run.status}
                            </Badge>
                          </td>
                          <td className="px-4 py-3 font-mono text-xs tabular-nums text-text-muted">
                            {run.count}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs tabular-nums text-text-muted">
                            {run.durationMs} ms
                          </td>
                          <td className="max-w-md px-4 py-3 text-xs text-danger-text">
                            {run.error ?? "—"}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 font-mono text-xs tabular-nums text-text-muted">
                            {formatTime(run.startedAt)}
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
      </Section>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-xs text-text-muted">
        <span>
          Diagnostic probes and test emails are recorded in the staff audit log.
        </span>
        <Link href="/admin" className={buttonVariants({ variant: "ghost", size: "sm" })}>
          Back to Admin Overview
        </Link>
      </div>
    </div>
  );
}
