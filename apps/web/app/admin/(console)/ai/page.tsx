import Link from "next/link";
import type { AiModel, AiPurpose } from "@get-on/ai";
import { modelFor } from "@get-on/ai";
import { Activity, ArrowLeft, Clock, Coins, Cpu, Sparkles } from "lucide-react";
import { AppCard } from "@/components/app/card";
import { AppPage } from "@/components/app/app-page";
import { InfoBox } from "@/components/app/info-box";
import { PageHeader } from "@/components/app/page-header";
import { Section } from "@/components/app/section";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { getAiOverview, listTeams } from "@/lib/admin";
import type { AdminAiModel } from "@/lib/admin/screens";
import { canStaff, requireStaff } from "@/lib/admin/staff";
import { RequestApprovalLink } from "@/components/admin/request-approval-link";
import { cn } from "@/lib/utils";
import {
  ANALYTICS_WINDOWS,
  generationHealth,
  loadBedrockAnalytics,
  loadRecentCreditGrants,
  parseAnalyticsWindow,
} from "@/lib/ai/analytics";
import { aiConfig } from "@/lib/ai/config";
import { ensureBedrockCatalogSynced, loadAiModelCatalog } from "@/lib/ai/settings";
import { AiCreditForm } from "./ai-credit-form";
import { saveAiSettings, toggleAiModel, toggleAssistant } from "./actions";

export const dynamic = "force-dynamic";

const ERROR_COPY: Record<string, string> = {
  GATEWAY: "The Gateway id is too long.",
  LANGUAGE: "Use a language code like en or en-gb.",
  CREDIT_NEURONS: "Credits per neuron must be between 1 and 100,000.",
  DAILY_CAP: "The daily cap must be between 0 and 1,000,000.",
  FREE_GRANT: "The free grant must be between 0 and 10,000.",
  PROMPT_CHARS: "The prompt limit must be between 100 and 200,000.",
  RETENTION: "Payload retention must be between 1 and 365 days.",
  SAVE_FAILED: "Settings could not be saved.",
  ASSISTANT_SAVE_FAILED: "The assistant could not be changed.",
  MODEL: "That model is not valid.",
  MODEL_SAVE_FAILED: "The model could not be changed.",
};

function formatNumber(value: unknown): string {
  return Number(value ?? 0).toLocaleString("en-GB");
}

function formatMs(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  if (value >= 1000) {
    return `${(value / 1000).toFixed(2)}s (${formatNumber(value)} ms)`;
  }
  return `${formatNumber(value)} ms`;
}

function formatCompactMs(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return `${formatNumber(value)} ms`;
}

function formatUsd(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "$0.00";
  if (value < 0.01) return `$${value.toFixed(4)}`;
  return `$${value.toFixed(2)}`;
}

function dayLabel(value: unknown): string {
  const text = String(value ?? "");
  if (!text) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
  }).format(new Date(`${text}T00:00:00Z`));
}

function formatCompactTokens(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value) || value <= 0) {
    return "—";
  }
  if (value >= 1_000_000) {
    const millions = value / 1_000_000;
    return `${Number.isInteger(millions) ? millions : millions.toFixed(2).replace(/\.?0+$/, "")}M`;
  }
  if (value >= 1000) {
    return `${Math.round(value / 1000)}K`;
  }
  return String(value);
}

function formatTokenPriceRate(
  neuronsIn: number | null | undefined,
  neuronsOut: number | null | undefined,
): string | null {
  if (
    neuronsIn === null ||
    neuronsIn === undefined ||
    neuronsOut === null ||
    neuronsOut === undefined ||
    !Number.isFinite(neuronsIn) ||
    !Number.isFinite(neuronsOut)
  ) {
    return null;
  }
  const usdIn = neuronsIn / 1000;
  const usdOut = neuronsOut / 1000;
  const fmt = (v: number) => (v < 1 ? `$${v.toFixed(2)}` : `$${v.toFixed(2)}`);
  return `${fmt(usdIn)} / ${fmt(usdOut)} per 1M`;
}

function toRuntimeModel(row: AdminAiModel): AiModel {
  return {
    id: String(row.id),
    provider: String(row.provider ?? (String(row.id).startsWith("bedrock-") ? "bedrock" : "workers-ai")),
    modelId: String(row.model_id ?? ""),
    purposes: Array.isArray(row.purposes) ? (row.purposes as AiPurpose[]) : [],
    neuronsPerMInput: row.neurons_per_m_input ?? null,
    neuronsPerMOutput: row.neurons_per_m_output ?? null,
    neuronsPerImage: null,
    contextTokens: Number(row.context_tokens ?? 1),
    maxOutputTokens: Number(row.max_output_tokens ?? 0),
    supportsJson: row.supports_json === true,
    supportsVision: row.supports_vision === true,
    enabled: row.enabled !== false,
    fallbackId: row.fallback_id ?? null,
    notes: row.notes ?? null,
    verifiedAt: null,
  };
}

function timestampLabel(value: string): string {
  if (!value) return "—";
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(parsed);
}

export default async function AdminAiPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string; error?: string; window?: string }>;
}) {
  const params = await searchParams;
  const staff = await requireStaff();
  const canDirectCredits = canStaff(staff.role, "ai.credits.direct");
  const canRequestCredits = canStaff(staff.role, "ai.credits.request");
  const analyticsWindow = parseAnalyticsWindow(params.window);
  const config = aiConfig();
  if (config.provider === "bedrock") {
    await ensureBedrockCatalogSynced(config.bedrock.region).catch(() => undefined);
  }
  const [overview, teamRows, bedrockAnalytics, recentGrants, generation] =
    await Promise.all([
      getAiOverview(),
      canDirectCredits ? listTeams(500) : Promise.resolve([]),
      loadBedrockAnalytics(analyticsWindow),
      loadRecentCreditGrants(20),
      generationHealth(analyticsWindow),
    ]);
  const { settings, daily, failures } = overview;
  const models = await loadAiModelCatalog(config, overview.models);
  const teams = (teamRows as Array<{ id: string; name: string }>).map((team) => ({
    id: String(team.id),
    name: String(team.name),
  }));
  const today = daily.find((row) => row.day === new Date().toISOString().slice(0, 10));
  const weekCredits = daily.reduce((sum, row) => sum + Number(row.credits ?? 0), 0);
  const weekRequests = daily.reduce((sum, row) => sum + Number(row.requests ?? 0), 0);
  const bTotals = bedrockAnalytics.totals;
  const runtimeModels = models
    .map(toRuntimeModel)
    .filter((m) => m.enabled && (config.provider === "bedrock" ? m.provider === "bedrock" : m.provider !== "bedrock"));
  const activeQualityModel =
    modelFor("writer", { preferQuality: true }, runtimeModels)?.modelId ??
    config.bedrock.models.quality;
  const activeFastModel =
    modelFor("writer", { preferCheap: true }, runtimeModels)?.modelId ??
    config.bedrock.models.fast;
  const activeGuardModel =
    modelFor("guard", {}, runtimeModels)?.modelId ??
    activeFastModel ??
    config.bedrock.models.guard;

  return (
    <AppPage width="wide">
      <PageHeader
        breadcrumbs={[
          { label: "Admin", href: "/admin" },
          { label: "AI" },
        ]}
        title="AI"
        description="Settings, Amazon Bedrock telemetry, credit grants, and usage for the whole platform."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              href="/admin/ai/design"
              className={cn(buttonVariants({ variant: "secondary", size: "md" }))}
            >
              Design accuracy
            </Link>
            <Link
              href="/admin"
              className={cn(buttonVariants({ variant: "ghost", size: "md" }))}
            >
              <ArrowLeft size={20} strokeWidth={1.75} aria-hidden />
              Admin
            </Link>
          </div>
        }
      />

      {params.saved ? (
        <InfoBox variant="success" className="mb-6">
          {params.saved === "model"
            ? "Model updated."
            : params.saved === "assistant-on"
              ? "Assistant switched on."
              : params.saved === "assistant-off"
                ? "Assistant switched off."
                : "AI settings saved."}
        </InfoBox>
      ) : null}
      {params.error ? (
        <InfoBox variant="danger" className="mb-6">
          {ERROR_COPY[params.error] ?? "That change could not be saved."}
        </InfoBox>
      ) : null}

      {!settings.enabled ? (
        <InfoBox variant="danger" className="mb-6">
          AI is switched off for everyone. Existing content is unchanged.
        </InfoBox>
      ) : null}
      {!settings.assistantEnabled ? (
        <InfoBox variant="danger" className="mb-6">
          The assistant is switched off. People can still use the Help tab.
        </InfoBox>
      ) : null}

      <InfoBox variant="info" className="mb-6">
        Active AI supplier:{" "}
        <span className="font-semibold">
          {config.provider === "bedrock"
            ? `Amazon Bedrock (${config.bedrock.region})`
            : config.provider === "workers-ai"
              ? "Cloudflare Workers AI"
              : "Fake local AI provider"}
        </span>
        {config.provider === "bedrock" ? (
          <span>
            {" · "}Quality coding model:{" "}
            <code className="text-xs">{activeQualityModel}</code>
            {" · "}Fast / guard model:{" "}
            <code className="text-xs">{activeFastModel}</code>
            {activeGuardModel !== activeFastModel ? (
              <>
                {" · "}Guard: <code className="text-xs">{activeGuardModel}</code>
              </>
            ) : null}
            {" · "}Image model:{" "}
            <code className="text-xs">
              {config.imageProvider === "workers-ai"
                ? "@cf/black-forest-labs/flux-1-schnell (Workers AI)"
                : config.bedrock.models.image}
            </code>
          </span>
        ) : null}
      </InfoBox>

      <div className="grid grid-cols-1 gap-4 min-[768px]:grid-cols-4">
        <AppCard className="p-5">
          <p className="text-sm text-text-muted">Credits today</p>
          <p className="text-stat-number mt-1 tabular-nums text-text">
            {formatNumber(today?.credits)}
          </p>
        </AppCard>
        <AppCard className="p-5">
          <p className="text-sm text-text-muted">Requests today</p>
          <p className="text-stat-number mt-1 tabular-nums text-text">
            {formatNumber(today?.requests)}
          </p>
        </AppCard>
        <AppCard className="p-5">
          <p className="text-sm text-text-muted">Credits in 7 days</p>
          <p className="text-stat-number mt-1 tabular-nums text-text">{formatNumber(weekCredits)}</p>
        </AppCard>
        <AppCard className="p-5">
          <p className="text-sm text-text-muted">Failed or refused</p>
          <p className="text-stat-number mt-1 tabular-nums text-text">{formatNumber(failures)}</p>
        </AppCard>
      </div>

      <Section
        title="Amazon Bedrock latency & tokens"
        description={`Per-model latency percentiles and token consumption for Amazon Bedrock (${bedrockAnalytics.windowLabel.toLowerCase()}).${bedrockAnalytics.truncated ? " Showing latest 5,000 requests." : ""}`}
        action={
          <div className="inline-flex rounded-input border border-border bg-surface p-0.5">
            {ANALYTICS_WINDOWS.map((win) => {
              const active = win.id === analyticsWindow;
              return (
                <Link
                  key={win.id}
                  href={`/admin/ai?window=${win.id}`}
                  className={cn(
                    "rounded px-3 py-1.5 text-xs font-semibold transition-colors",
                    active
                      ? "bg-primary text-white"
                      : "text-text-muted hover:text-text",
                  )}
                >
                  {win.label}
                </Link>
              );
            })}
          </div>
        }
      >
        <div className="grid grid-cols-1 gap-4 min-[768px]:grid-cols-4">
          <AppCard className="p-5">
            <div className="flex items-center justify-between gap-2 text-sm text-text-muted">
              <span>Bedrock requests</span>
              <Activity size={16} strokeWidth={1.75} aria-hidden />
            </div>
            <p className="text-stat-number mt-1 tabular-nums text-text">
              {formatNumber(bTotals.requests)}
            </p>
            <p className="mt-1.5 text-xs tabular-nums text-text-muted">
              {bTotals.requests > 0
                ? `${bTotals.successRatePct}% succeeded · ${formatNumber(bTotals.failed)} failed · ${formatNumber(bTotals.refused)} refused`
                : "No Bedrock requests in this window"}
            </p>
          </AppCard>

          <AppCard className="p-5">
            <div className="flex items-center justify-between gap-2 text-sm text-text-muted">
              <span>Latency (avg / p95)</span>
              <Clock size={16} strokeWidth={1.75} aria-hidden />
            </div>
            <p className="text-stat-number mt-1 tabular-nums text-text">
              {formatCompactMs(bTotals.avgLatencyMs)}
            </p>
            <p className="mt-1.5 text-xs tabular-nums text-text-muted">
              {bTotals.latencySamples > 0
                ? `P50 ${formatCompactMs(bTotals.p50LatencyMs)} · P95 ${formatCompactMs(bTotals.p95LatencyMs)} · Max ${formatCompactMs(bTotals.maxLatencyMs)}`
                : "No latency samples yet"}
            </p>
          </AppCard>

          <AppCard className="p-5">
            <div className="flex items-center justify-between gap-2 text-sm text-text-muted">
              <span>Tokens consumed</span>
              <Cpu size={16} strokeWidth={1.75} aria-hidden />
            </div>
            <p className="text-stat-number mt-1 tabular-nums text-text">
              {formatNumber(bTotals.totalTokens)}
            </p>
            <p className="mt-1.5 text-xs tabular-nums text-text-muted">
              In {formatNumber(bTotals.inputTokens)} · Out {formatNumber(bTotals.outputTokens)} · Safety {formatNumber(bTotals.moderationTotalTokens)}
            </p>
          </AppCard>

          <AppCard className="p-5">
            <div className="flex items-center justify-between gap-2 text-sm text-text-muted">
              <span>Neurons &amp; est. cost</span>
              <Coins size={16} strokeWidth={1.75} aria-hidden />
            </div>
            <p className="text-stat-number mt-1 tabular-nums text-text">
              {formatUsd(bTotals.estimatedUsd)}
            </p>
            <p className="mt-1.5 text-xs tabular-nums text-text-muted">
              {formatNumber(bTotals.totalNeurons)} neurons · {formatNumber(bTotals.chargedCredits)} credits charged
            </p>
          </AppCard>
        </div>

        <AppCard className="mt-4 overflow-x-auto p-0">
          <table className="w-full min-w-[980px] text-sm">
            <thead>
              <tr className="border-b border-border">
                <th className="px-5 py-3 text-left text-label-caps text-text-muted">Bedrock model</th>
                <th className="px-5 py-3 text-right text-label-caps text-text-muted">Requests</th>
                <th className="px-5 py-3 text-right text-label-caps text-text-muted">Avg</th>
                <th className="px-5 py-3 text-right text-label-caps text-text-muted">P50</th>
                <th className="px-5 py-3 text-right text-label-caps text-text-muted">P95</th>
                <th className="px-5 py-3 text-right text-label-caps text-text-muted">Min – Max</th>
                <th className="px-5 py-3 text-right text-label-caps text-text-muted">Input tokens</th>
                <th className="px-5 py-3 text-right text-label-caps text-text-muted">Output tokens</th>
                <th className="px-5 py-3 text-right text-label-caps text-text-muted">Safety tokens</th>
                <th className="px-5 py-3 text-right text-label-caps text-text-muted">Total tokens</th>
                <th className="px-5 py-3 text-right text-label-caps text-text-muted">Est. cost / credits</th>
              </tr>
            </thead>
            <tbody>
              {bedrockAnalytics.byModel.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-5 py-6 text-text-muted">
                    No Amazon Bedrock models configured or recorded in this window.
                  </td>
                </tr>
              ) : (
                bedrockAnalytics.byModel.map((row) => (
                  <tr key={row.id} className="border-b border-border last:border-b-0">
                    <td className="px-5 py-3.5 align-top">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-text">{row.id}</span>
                        {!row.enabled ? <Badge variant="neutral">Off</Badge> : null}
                      </div>
                      <p className="mt-0.5 break-all text-xs text-text-muted">
                        {row.awsModelId}
                      </p>
                    </td>
                    <td className="px-5 py-3.5 text-right align-top tabular-nums">
                      <span className="font-semibold text-text">{formatNumber(row.requests)}</span>
                      {row.requests > 0 ? (
                        <p className="mt-0.5 text-xs text-text-muted">
                          {row.successRatePct}% ok
                          {row.failed + row.refused > 0
                            ? ` · ${formatNumber(row.failed + row.refused)} err`
                            : ""}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-5 py-3.5 text-right align-top tabular-nums text-text">
                      {formatMs(row.avgLatencyMs)}
                    </td>
                    <td className="px-5 py-3.5 text-right align-top tabular-nums text-text-muted">
                      {formatCompactMs(row.p50LatencyMs)}
                    </td>
                    <td className="px-5 py-3.5 text-right align-top tabular-nums text-text">
                      {formatCompactMs(row.p95LatencyMs)}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-right align-top tabular-nums text-xs text-text-muted">
                      {row.latencySamples > 0
                        ? `${formatCompactMs(row.minLatencyMs)} – ${formatCompactMs(row.maxLatencyMs)}`
                        : "—"}
                    </td>
                    <td className="px-5 py-3.5 text-right align-top tabular-nums text-text">
                      {formatNumber(row.inputTokens)}
                    </td>
                    <td className="px-5 py-3.5 text-right align-top tabular-nums text-text">
                      {formatNumber(row.outputTokens)}
                    </td>
                    <td className="px-5 py-3.5 text-right align-top tabular-nums text-text-muted">
                      {formatNumber(row.moderationTotalTokens)}
                    </td>
                    <td className="px-5 py-3.5 text-right align-top tabular-nums">
                      <span className="font-semibold text-text">
                        {formatNumber(row.totalTokens)}
                      </span>
                      {row.requests > 0 ? (
                        <p className="mt-0.5 text-xs text-text-muted">
                          ~{formatNumber(row.avgTokensPerRequest)} / req
                        </p>
                      ) : null}
                    </td>
                    <td className="px-5 py-3.5 text-right align-top tabular-nums">
                      <span className="font-semibold text-text">
                        {formatUsd(row.estimatedUsd)}
                      </span>
                      <p className="mt-0.5 text-xs text-text-muted">
                        {formatNumber(row.chargedCredits)} cr · {formatNumber(row.totalNeurons)} n
                      </p>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </AppCard>

        {bedrockAnalytics.byTask.length > 0 ? (
          <AppCard className="mt-4 overflow-x-auto p-0">
            <div className="border-b border-border px-5 py-3">
              <h3 className="text-sm font-semibold text-text">
                Bedrock breakdown by task ({bedrockAnalytics.windowLabel.toLowerCase()})
              </h3>
            </div>
            <table className="w-full min-w-[780px] text-sm">
              <thead>
                <tr className="border-b border-border">
                  <th className="px-5 py-3 text-left text-label-caps text-text-muted">Task</th>
                  <th className="px-5 py-3 text-right text-label-caps text-text-muted">Requests</th>
                  <th className="px-5 py-3 text-right text-label-caps text-text-muted">Success</th>
                  <th className="px-5 py-3 text-right text-label-caps text-text-muted">Avg / P95 latency</th>
                  <th className="px-5 py-3 text-right text-label-caps text-text-muted">Input tokens</th>
                  <th className="px-5 py-3 text-right text-label-caps text-text-muted">Output tokens</th>
                  <th className="px-5 py-3 text-right text-label-caps text-text-muted">Total tokens</th>
                  <th className="px-5 py-3 text-right text-label-caps text-text-muted">Credits</th>
                </tr>
              </thead>
              <tbody>
                {bedrockAnalytics.byTask.map((taskRow) => (
                  <tr key={taskRow.task} className="border-b border-border last:border-b-0">
                    <td className="px-5 py-3 font-medium text-text">
                      <code className="text-xs">{taskRow.task}</code>
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums text-text">
                      {formatNumber(taskRow.requests)}
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums text-text-muted">
                      {taskRow.successRatePct}%
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums text-text-muted">
                      {formatCompactMs(taskRow.avgLatencyMs)} / {formatCompactMs(taskRow.p95LatencyMs)}
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums text-text">
                      {formatNumber(taskRow.inputTokens)}
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums text-text">
                      {formatNumber(taskRow.outputTokens)}
                    </td>
                    <td className="px-5 py-3 text-right font-semibold tabular-nums text-text">
                      {formatNumber(taskRow.totalTokens)}
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums text-text-muted">
                      {formatNumber(taskRow.chargedCredits)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </AppCard>
        ) : null}
      </Section>

      {generation && <Section title={`Website generation · ${analyticsWindow}`}>
        <AppCard>
          <p>{generation.finished} completed out of {generation.count} recent drafts · {generation.failed} stopped ({generation.partial} partly saved) · {generation.overdue} overdue</p>
          <p>{generation.retries} automatic retries · 95th percentile: {formatMs(generation.p95)} · {generation.finished?(generation.credits/generation.finished).toFixed(1):"—"} credits per completed draft</p>
          {generation.errors.map(([code,count])=><p key={code}>{code}: {count}</p>)}
        </AppCard>
      </Section>}
      <Section title="Settings">
        <AppCard className="p-6">
          <form action={saveAiSettings} className="flex flex-col gap-6">
            <div className="grid grid-cols-1 gap-3 min-[768px]:grid-cols-3">
              <label className="flex items-start gap-3 rounded-input border border-border p-3">
                <input
                  type="checkbox"
                  name="enabled"
                  defaultChecked={settings.enabled}
                  className="mt-0.5 h-5 w-5 shrink-0 rounded border-border-strong accent-primary"
                />
                <span>
                  <span className="block text-sm font-semibold text-text">AI is on</span>
                  <span className="text-sm text-text-muted">
                    Turning this off stops every AI action.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-3 rounded-input border border-border p-3">
                <input
                  type="checkbox"
                  name="moderation_enabled"
                  defaultChecked={settings.moderationEnabled}
                  className="mt-0.5 h-5 w-5 shrink-0 rounded border-border-strong accent-primary"
                />
                <span>
                  <span className="block text-sm font-semibold text-text">Safety checks</span>
                  <span className="text-sm text-text-muted">
                    Check input and output before and after AI.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-3 rounded-input border border-border p-3">
                <input
                  type="checkbox"
                  name="images_enabled"
                  defaultChecked={settings.imagesEnabled}
                  className="mt-0.5 h-5 w-5 shrink-0 rounded border-border-strong accent-primary"
                />
                <span>
                  <span className="block text-sm font-semibold text-text">AI pictures</span>
                  <span className="text-sm text-text-muted">
                    Allow teams to generate pictures unless AI_IMAGES_ENABLED=false.
                  </span>
                </span>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-4 min-[640px]:grid-cols-2 min-[1024px]:grid-cols-4">
              <div>
                <Label htmlFor="credit_neurons">Neurons per credit</Label>
                <Input
                  id="credit_neurons"
                  name="credit_neurons"
                  type="number"
                  min={1}
                  max={100000}
                  defaultValue={settings.creditNeurons}
                  className="mt-1.5"
                />
              </div>
              <div>
                <Label htmlFor="daily_cap_credits">Daily platform cap</Label>
                <Input
                  id="daily_cap_credits"
                  name="daily_cap_credits"
                  type="number"
                  min={0}
                  max={1000000}
                  defaultValue={settings.dailyCapCredits}
                  className="mt-1.5"
                />
              </div>
              <div>
                <Label htmlFor="free_grant_credits">Free grant</Label>
                <Input
                  id="free_grant_credits"
                  name="free_grant_credits"
                  type="number"
                  min={0}
                  max={10000}
                  defaultValue={settings.freeGrantCredits}
                  className="mt-1.5"
                />
              </div>
              <div>
                <Label htmlFor="max_prompt_chars">Longest request</Label>
                <Input
                  id="max_prompt_chars"
                  name="max_prompt_chars"
                  type="number"
                  min={100}
                  max={200000}
                  defaultValue={settings.maxPromptChars}
                  className="mt-1.5"
                />
              </div>
              <div>
                <Label htmlFor="payload_retention_days">Keep AI content (days)</Label>
                <Input
                  id="payload_retention_days"
                  name="payload_retention_days"
                  type="number"
                  min={1}
                  max={365}
                  defaultValue={settings.payloadRetentionDays}
                  className="mt-1.5"
                />
              </div>
              <div>
                <Label htmlFor="default_language">Default language</Label>
                <Input
                  id="default_language"
                  name="default_language"
                  defaultValue={settings.defaultLanguage}
                  maxLength={5}
                  className="mt-1.5"
                />
              </div>
              <div className="min-[640px]:col-span-2">
                <Label htmlFor="gateway_id" optional>
                  AI Gateway id
                </Label>
                <Input
                  id="gateway_id"
                  name="gateway_id"
                  defaultValue={settings.gatewayId ?? ""}
                  maxLength={120}
                  placeholder="get-on"
                  className="mt-1.5"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                className={cn(buttonVariants({ variant: "primary", size: "md" }))}
              >
                Save settings
              </button>
              <p className="text-sm text-text-muted">
                Changes apply to new AI actions right away.
              </p>
            </div>
          </form>
        </AppCard>

        <AppCard className="mt-4 p-6">
          <div className="flex flex-col gap-4 min-[768px]:flex-row min-[768px]:items-center min-[768px]:justify-between">
            <div>
              <p className="font-semibold text-text">Assistant dock</p>
              <p className="mt-1 text-sm text-text-muted">
                {settings.assistantEnabled
                  ? "The assistant is available on signed-in pages. Turning it off hides the Assistant tab and stops new chat messages."
                  : "The assistant is switched off for everyone. The Help tab still works."}
              </p>
            </div>
            <form action={toggleAssistant}>
              <input type="hidden" name="enabled" value={settings.assistantEnabled ? "false" : "true"} />
              <button
                type="submit"
                className={cn(
                  buttonVariants({
                    variant: settings.assistantEnabled ? "danger-outline" : "secondary",
                    size: "md",
                  }),
                )}
              >
                {settings.assistantEnabled ? "Turn assistant off" : "Turn assistant on"}
              </button>
            </form>
          </div>
        </AppCard>
      </Section>

      <Section
        title="Credits for a team"
        description="Give free or complimentary AI credits to any team. A clear reason is required on every grant and is recorded in both the team ledger and the staff audit log."
      >
        <AppCard className="p-6">
          {canDirectCredits ? (
            <AiCreditForm teams={teams} />
          ) : canRequestCredits ? (
            <div>
              <p className="text-sm text-text-muted">
                A Super admin adds credits directly. You can start a request with
                the team and a reason.
              </p>
              <RequestApprovalLink
                kind="ai_credits"
                label="Request AI credits"
                className="mt-3"
              />
            </div>
          ) : (
            <p className="text-sm text-text-muted">
              You do not have permission to add AI credits.
            </p>
          )}
        </AppCard>

        <AppCard className="mt-4 overflow-x-auto p-0">
          <div className="border-b border-border px-5 py-3">
            <h3 className="text-sm font-semibold text-text">Recent credit grants &amp; reasons</h3>
          </div>
          <table className="w-full min-w-[680px] text-sm">
            <thead>
              <tr className="border-b border-border">
                <th className="px-5 py-3 text-left text-label-caps text-text-muted">Date</th>
                <th className="px-5 py-3 text-left text-label-caps text-text-muted">Team</th>
                <th className="px-5 py-3 text-left text-label-caps text-text-muted">Type</th>
                <th className="px-5 py-3 text-right text-label-caps text-text-muted">Credits</th>
                <th className="px-5 py-3 text-left text-label-caps text-text-muted">Reason</th>
              </tr>
            </thead>
            <tbody>
              {recentGrants.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-6 text-text-muted">
                    No credit grants recorded yet.
                  </td>
                </tr>
              ) : (
                recentGrants.map((grant) => (
                  <tr key={grant.id} className="border-b border-border last:border-b-0">
                    <td className="whitespace-nowrap px-5 py-3 text-text-muted">
                      {timestampLabel(grant.createdAt)}
                    </td>
                    <td className="px-5 py-3 font-medium text-text">{grant.teamName}</td>
                    <td className="px-5 py-3 text-text-muted">
                      {grant.kind === "adjust" ? "Adjustment" : "Grant"}
                    </td>
                    <td className="px-5 py-3 text-right font-semibold tabular-nums text-success-text">
                      +{formatNumber(grant.credits)}
                    </td>
                    <td className="px-5 py-3 text-text">
                      {grant.reason ?? (
                        <span className="text-warning-text">No reason recorded</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </AppCard>
      </Section>

      <Section
        title="Usage by day"
        description={`${formatNumber(weekRequests)} requests in the last 7 days.`}
      >
        <AppCard className="overflow-x-auto p-0">
          <table className="w-full min-w-[520px] text-sm">
            <thead>
              <tr className="border-b border-border">
                <th className="px-5 py-3 text-left text-label-caps text-text-muted">Day</th>
                <th className="px-5 py-3 text-right text-label-caps text-text-muted">Credits</th>
                <th className="px-5 py-3 text-right text-label-caps text-text-muted">Requests</th>
                <th className="px-5 py-3 text-right text-label-caps text-text-muted">Neurons</th>
              </tr>
            </thead>
            <tbody>
              {daily.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-5 py-6 text-text-muted">
                    No AI use in the last 7 days.
                  </td>
                </tr>
              ) : (
                daily.map((row) => (
                  <tr key={String(row.day)} className="border-b border-border last:border-b-0">
                    <td className="px-5 py-3 text-text">{dayLabel(row.day)}</td>
                    <td className="px-5 py-3 text-right tabular-nums text-text">
                      {formatNumber(row.credits)}
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums text-text-muted">
                      {formatNumber(row.requests)}
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums text-text-muted">
                      {formatNumber(row.neurons)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </AppCard>
      </Section>

      <Section
        title="Models"
        description="Enable or disable models from your approved AWS Bedrock catalog. Active models control live routing right away."
      >
        <AppCard className="overflow-x-auto p-0">
          <table className="w-full min-w-[980px] text-sm">
            <thead>
              <tr className="border-b border-border">
                <th className="px-5 py-3 text-left text-label-caps text-text-muted">Model</th>
                <th className="px-5 py-3 text-left text-label-caps text-text-muted">Limits &amp; rate</th>
                <th className="px-5 py-3 text-left text-label-caps text-text-muted">Used for</th>
                <th className="px-5 py-3 text-left text-label-caps text-text-muted">Features</th>
                <th className="px-5 py-3 text-left text-label-caps text-text-muted">Fallback</th>
                <th className="px-5 py-3 text-right text-label-caps text-text-muted">Status</th>
                <th className="px-5 py-3" />
              </tr>
            </thead>
            <tbody>
              {models.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-6 text-text-muted">
                    No models are set up.
                  </td>
                </tr>
              ) : (
                models.map((row) => {
                  const id = String(row.id);
                  const enabled = row.enabled !== false;
                  const purposes = Array.isArray(row.purposes) ? row.purposes : [];
                  const modelIdText = String(row.model_id ?? "");
                  const isBedrock =
                    row.provider === "bedrock" || id.startsWith("bedrock-");
                  const rateLabel = formatTokenPriceRate(
                    row.neurons_per_m_input,
                    row.neurons_per_m_output,
                  );
                  const ctxLabel = formatCompactTokens(row.context_tokens);
                  const outLabel = formatCompactTokens(row.max_output_tokens);
                  return (
                    <tr key={id} className="border-b border-border last:border-b-0">
                      <td className="px-5 py-4 align-top">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-text">{id}</span>
                          <Badge variant={isBedrock ? "info" : "neutral"}>
                            {isBedrock ? "Bedrock" : "Workers AI"}
                          </Badge>
                        </div>
                        <p className="mt-0.5 break-all text-xs text-text-muted">
                          <code>{modelIdText}</code>
                        </p>
                        {row.notes ? (
                          <p className="mt-1 text-xs text-text-muted">{row.notes}</p>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap px-5 py-4 align-top text-xs tabular-nums text-text-muted">
                        <p className="font-medium text-text">
                          {ctxLabel !== "—" ? `${ctxLabel} ctx` : "—"}
                          {outLabel !== "—" ? ` · ${outLabel} out` : ""}
                        </p>
                        {rateLabel ? <p className="mt-0.5">{rateLabel}</p> : null}
                      </td>
                      <td className="px-5 py-4 align-top">
                        <div className="flex flex-wrap gap-1">
                          {purposes.length === 0 ? (
                            <span className="text-text-muted">—</span>
                          ) : (
                            purposes.map((purpose: unknown) => (
                              <Badge key={String(purpose)} variant="neutral">
                                {String(purpose)}
                              </Badge>
                            ))
                          )}
                        </div>
                      </td>
                      <td className="px-5 py-4 align-top">
                        <div className="flex flex-wrap gap-1">
                          {row.supports_json === true ? (
                            <Badge variant="info">Structured</Badge>
                          ) : null}
                          {row.supports_vision === true ? (
                            <Badge variant="accent">Pictures</Badge>
                          ) : null}
                          {row.supports_json !== true && row.supports_vision !== true ? (
                            <span className="text-text-muted">Text</span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-5 py-4 align-top text-text-muted">
                        {row.fallback_id ? String(row.fallback_id) : "—"}
                      </td>
                      <td className="px-5 py-4 text-right align-top">
                        <Badge variant={enabled ? "live" : "neutral"} dot={enabled}>
                          {enabled ? "On" : "Off"}
                        </Badge>
                      </td>
                      <td className="px-5 py-4 text-right align-top">
                        <form action={toggleAiModel}>
                          <input type="hidden" name="id" value={id} />
                          <input
                            type="hidden"
                            name="enabled"
                            value={enabled ? "false" : "true"}
                          />
                          <button
                            type="submit"
                            className={cn(
                              buttonVariants({
                                variant: enabled ? "danger-outline" : "secondary",
                                size: "sm",
                              }),
                            )}
                          >
                            {enabled ? "Turn off" : "Turn on"}
                          </button>
                        </form>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </AppCard>
        <p className="mt-3 text-xs text-text-muted">
          Showing your Amazon Bedrock catalog (Anthropic Claude 5.x, OpenAI GPT-5/6 &amp; OSS, Moonshot Kimi, Z.AI GLM, Qwen3, Mistral, DeepSeek, and Amazon Nova, plus Workers AI image/fallback rows when configured).
        </p>
      </Section>

      <p className="mt-6 flex items-start gap-2 text-sm text-text-muted">
        <Sparkles size={16} strokeWidth={1.75} aria-hidden className="mt-0.5 shrink-0" />
        Every change is written to the admin history. Model prices are set in the model row.
      </p>
    </AppPage>
  );
}
