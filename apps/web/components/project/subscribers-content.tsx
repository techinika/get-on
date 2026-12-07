"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Download,
  MailPlus,
  Plus,
  Search,
  Settings,
  Trash2,
  Upload,
  UserCheck,
  UserX,
} from "lucide-react";
import { AppPage } from "@/components/app/app-page";
import { PageHeader } from "@/components/app/page-header";
import { AppCard } from "@/components/app/card";
import { InfoBox } from "@/components/app/info-box";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label, Textarea } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import type { CampaignRecord, SubscribeSettings, SubscriberRecord } from "@/lib/subscribe/types";
import {
  inferCsvMapping,
  parseCsvTable,
  parseMappedCsvSubscribers,
  type CsvImportMapping,
} from "@/lib/subscribe/validation";
import {
  addSubscriberAction,
  exportSubscribersCsvAction,
  importSubscribersCsvAction,
  removeSubscriberAction,
  toggleSubscriberStatusAction,
} from "@/app/dashboard/(shell)/projects/[projectId]/subscribers/actions";
import { CampaignDesigner } from "./campaign-designer";

export function SubscribersContent({
  projectId,
  projectName,
  teamName,
  enabled,
  canEdit,
  initialSubscribers,
  initialCampaigns,
  settings,
}: {
  projectId: string;
  projectName: string;
  teamName: string;
  enabled: boolean;
  canEdit: boolean;
  initialSubscribers: SubscriberRecord[];
  initialCampaigns: CampaignRecord[];
  settings: SubscribeSettings;
}) {
  const router = useRouter();
  const { toast } = useToast();

  const [tab, setTab] = React.useState<"subscribers" | "campaigns">("subscribers");
  const [subscribers, setSubscribers] = React.useState<SubscriberRecord[]>(initialSubscribers);
  const [campaigns, setCampaigns] = React.useState<CampaignRecord[]>(initialCampaigns);
  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<"all" | "active" | "unsubscribed">("all");

  // Add subscriber dialog
  const [addOpen, setAddOpen] = React.useState(false);
  const [newName, setNewName] = React.useState("");
  const [newEmail, setNewEmail] = React.useState("");
  const [newPhone, setNewPhone] = React.useState("");
  const [adding, setAdding] = React.useState(false);

  // Import CSV dialog
  const [importOpen, setImportOpen] = React.useState(false);
  const [csvRawText, setCsvRawText] = React.useState("");
  const [csvHasHeader, setCsvHasHeader] = React.useState(true);
  const [csvMapping, setCsvMapping] = React.useState<CsvImportMapping>({
    nameCol: null,
    emailCol: 0,
    phoneCol: null,
  });
  const [importing, setImporting] = React.useState(false);
  const [exporting, setExporting] = React.useState(false);

  const activeSubscribers = React.useMemo(
    () => subscribers.filter((s) => s.status === "active"),
    [subscribers],
  );
  const activeEmailSubscribers = React.useMemo(
    () => activeSubscribers.filter((s) => Boolean(s.email)),
    [activeSubscribers],
  );
  const phoneOnlyCount = activeSubscribers.length - activeEmailSubscribers.length;

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return subscribers.filter((sub) => {
      if (statusFilter !== "all" && sub.status !== statusFilter) return false;
      if (!q) return true;
      return (
        (sub.name ?? "").toLowerCase().includes(q) ||
        (sub.email ?? "").toLowerCase().includes(q) ||
        (sub.phone ?? "").toLowerCase().includes(q) ||
        sub.sourcePage.toLowerCase().includes(q)
      );
    });
  }, [subscribers, search, statusFilter]);

  const parsedCsv = React.useMemo(() => parseCsvTable(csvRawText), [csvRawText]);
  const csvHeaders = React.useMemo(() => {
    if (parsedCsv.length === 0) return [];
    const first = parsedCsv[0]!;
    return csvHasHeader
      ? first.map((h, i) => h.trim() || `Column ${i + 1}`)
      : first.map((_, i) => `Column ${i + 1}`);
  }, [parsedCsv, csvHasHeader]);

  const csvDataRows = React.useMemo(
    () => (csvHasHeader ? parsedCsv.slice(1) : parsedCsv),
    [parsedCsv, csvHasHeader],
  );

  const mappedPreview = React.useMemo(
    () => parseMappedCsvSubscribers(csvDataRows, csvMapping),
    [csvDataRows, csvMapping],
  );
  const validImportRows = React.useMemo(
    () => mappedPreview.filter((r) => r.valid),
    [mappedPreview],
  );

  function loadCsvText(text: string) {
    setCsvRawText(text);
    const table = parseCsvTable(text);
    if (table.length > 0) {
      setCsvMapping(inferCsvMapping(table[0]!));
    }
  }

  async function handleExportCsv() {
    setExporting(true);
    const res = await exportSubscribersCsvAction(projectId);
    setExporting(false);
    if (!res.ok) {
      toast(res.error, "error");
      return;
    }
    const blob = new Blob([res.csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = res.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast("Subscribers exported to CSV.", "success");
  }

  async function handleImportCsv() {
    if (validImportRows.length === 0) {
      toast("No valid subscriber rows match your selected columns.", "error");
      return;
    }
    setImporting(true);
    const res = await importSubscribersCsvAction(
      projectId,
      validImportRows.map((r) => ({ name: r.name, email: r.email, phone: r.phone })),
    );
    setImporting(false);
    if (!res.ok) {
      toast(res.error, "error");
      return;
    }
    setImportOpen(false);
    setCsvRawText("");
    toast(
      `Imported CSV: ${res.added} added, ${res.updated} updated${res.skipped > 0 ? `, ${res.skipped} skipped` : ""}.`,
      "success",
    );
    router.refresh();
  }

  async function handleAddSubscriber(event: React.FormEvent) {
    event.preventDefault();
    setAdding(true);
    const res = await addSubscriberAction(projectId, {
      name: newName,
      email: newEmail,
      phone: newPhone,
    });
    setAdding(false);
    if (!res.ok) {
      toast(res.error, "error");
      return;
    }
    setSubscribers((prev) => {
      const exists = prev.some((s) => s.id === res.subscriber.id);
      return exists
        ? prev.map((s) => (s.id === res.subscriber.id ? res.subscriber : s))
        : [res.subscriber, ...prev];
    });
    setAddOpen(false);
    setNewName("");
    setNewEmail("");
    setNewPhone("");
    toast(res.action === "updated" ? "Subscriber updated." : "Subscriber added.", "success");
  }

  async function handleToggleStatus(sub: SubscriberRecord) {
    const nextStatus = sub.status === "active" ? "unsubscribed" : "active";
    const res = await toggleSubscriberStatusAction(projectId, sub.id, nextStatus);
    if (!res.ok) {
      toast(res.error, "error");
      return;
    }
    setSubscribers((prev) =>
      prev.map((item) => (item.id === sub.id ? { ...item, status: nextStatus } : item)),
    );
    toast(
      nextStatus === "unsubscribed" ? "Subscriber marked unsubscribed." : "Subscriber reactivated.",
      "success",
    );
  }

  async function handleRemove(sub: SubscriberRecord) {
    const res = await removeSubscriberAction(projectId, sub.id);
    if (!res.ok) {
      toast(res.error, "error");
      return;
    }
    setSubscribers((prev) => prev.filter((item) => item.id !== sub.id));
    toast("Subscriber removed.", "success");
  }

  if (!enabled) {
    return (
      <AppPage>
        <PageHeader
          breadcrumbs={[
            { label: teamName, href: "/dashboard" },
            { label: projectName, href: `/dashboard/projects/${projectId}` },
            { label: "Subscribers" },
          ]}
          title="Subscribers"
          description="Collect signups on your website and run clean email campaigns."
        />
        <InfoBox variant="info">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>Turn on the Subscriptions plugin to manage subscribers and send campaigns.</span>
            <Link
              href={`/dashboard/projects/${projectId}/plugins?enable=subscribe`}
              className={buttonVariants({ variant: "primary", size: "sm" })}
            >
              Turn on plugin
            </Link>
          </div>
        </InfoBox>
      </AppPage>
    );
  }

  return (
    <AppPage>
      <PageHeader
        breadcrumbs={[
          { label: teamName, href: "/dashboard" },
          { label: projectName, href: `/dashboard/projects/${projectId}` },
          { label: "Subscribers" },
        ]}
        title="Subscribers"
        description="Manage your website signup list, import or export CSVs, and send rich email campaigns."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/dashboard/projects/${projectId}/plugins/subscribe`}
              className={buttonVariants({ variant: "secondary", size: "md" })}
            >
              <Settings size={17} strokeWidth={1.75} aria-hidden />
              Form defaults
            </Link>
            {canEdit && tab === "subscribers" ? (
              <Button type="button" variant="primary" size="md" onClick={() => setAddOpen(true)}>
                <Plus size={18} strokeWidth={1.75} aria-hidden />
                Add subscriber
              </Button>
            ) : null}
          </div>
        }
      />

      {/* Metrics Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <AppCard className="p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            Active subscribers
          </p>
          <p className="mt-1 text-2xl font-bold text-text tabular-nums">
            {activeSubscribers.length}
          </p>
        </AppCard>
        <AppCard className="p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            Campaigns sent
          </p>
          <p className="mt-1 text-2xl font-bold text-text tabular-nums">{campaigns.length}</p>
        </AppCard>
        <AppCard className="p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
            Default signup fields
          </p>
          <p className="mt-1 text-sm font-semibold text-text">
            {[
              settings.showName ? "Name" : null,
              settings.showEmail ? "Email" : null,
              settings.showPhone ? "Phone" : null,
            ]
              .filter(Boolean)
              .join(", ")}
          </p>
        </AppCard>
      </div>

      {/* Tab Bar */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTab("subscribers")}
            className={cn(
              "inline-flex h-10 items-center gap-2 rounded-input px-4 text-sm font-semibold transition-colors",
              tab === "subscribers"
                ? "bg-primary text-on-primary"
                : "border border-border bg-surface text-text hover:bg-surface-muted",
            )}
          >
            Subscribers ({subscribers.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("campaigns")}
            className={cn(
              "inline-flex h-10 items-center gap-2 rounded-input px-4 text-sm font-semibold transition-colors",
              tab === "campaigns"
                ? "bg-primary text-on-primary"
                : "border border-border bg-surface text-text hover:bg-surface-muted",
            )}
          >
            <MailPlus size={16} aria-hidden />
            Email campaigns ({campaigns.length})
          </button>
        </div>

        {tab === "subscribers" ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={exporting}
              loadingLabel="Exporting..."
              disabled={subscribers.length === 0}
              onClick={() => void handleExportCsv()}
            >
              <Download size={15} strokeWidth={1.75} aria-hidden />
              Download CSV
            </Button>
            {canEdit ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setImportOpen(true)}
              >
                <Upload size={15} strokeWidth={1.75} aria-hidden />
                Import CSV
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      {tab === "subscribers" ? (
        <AppCard className="mt-5 p-5">
          {/* Search & Status Filters */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative min-w-[220px] flex-1 sm:max-w-sm">
              <Search
                size={16}
                aria-hidden
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted"
              />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, email, phone..."
                className="h-10 pl-9 text-sm"
              />
            </div>

            <div className="flex items-center gap-1.5">
              {(["all", "active", "unsubscribed"] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setStatusFilter(status)}
                  className={cn(
                    "h-9 rounded-input px-3 text-xs font-semibold capitalize transition-colors",
                    statusFilter === status
                      ? "bg-primary-soft text-primary"
                      : "border border-border bg-surface text-text-muted hover:bg-surface-muted",
                  )}
                >
                  {status}
                </button>
              ))}
            </div>
          </div>

          {/* Subscribers List Table */}
          {filtered.length === 0 ? (
            <div className="mt-6 rounded-app-card border border-dashed border-border-strong p-8 text-center">
              <p className="text-base font-semibold text-text">
                {subscribers.length === 0
                  ? "No subscribers yet"
                  : "No subscribers match your search"}
              </p>
              <p className="mt-1 text-sm text-text-muted">
                {subscribers.length === 0
                  ? "Add a subscribe form in your page editor, add someone manually, or import a CSV."
                  : "Try clearing your search or switching the status filter."}
              </p>
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-xs font-semibold uppercase tracking-wide text-text-muted">
                    <th className="py-2.5 pr-4">Subscriber</th>
                    <th className="py-2.5 pr-4">Phone</th>
                    <th className="py-2.5 pr-4">Source</th>
                    <th className="py-2.5 pr-4">Status</th>
                    <th className="py-2.5 pr-4">Joined</th>
                    {canEdit ? <th className="py-2.5 text-right">Actions</th> : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filtered.map((sub) => (
                    <tr key={sub.id} className="hover:bg-surface-muted/50">
                      <td className="py-3 pr-4">
                        <p className="font-semibold text-text">
                          {sub.name || sub.email || sub.phone || "Subscriber"}
                        </p>
                        {sub.email ? (
                          <p className="text-xs text-text-muted">{sub.email}</p>
                        ) : null}
                      </td>
                      <td className="py-3 pr-4 text-text tabular-nums">{sub.phone || "—"}</td>
                      <td className="py-3 pr-4 text-xs text-text-muted">{sub.sourcePage || "/"}</td>
                      <td className="py-3 pr-4">
                        <Badge variant={sub.status === "active" ? "live" : "neutral"}>
                          {sub.status === "active" ? "Active" : "Unsubscribed"}
                        </Badge>
                      </td>
                      <td className="py-3 pr-4 text-xs text-text-muted tabular-nums">
                        {new Date(sub.createdAt).toLocaleDateString()}
                      </td>
                      {canEdit ? (
                        <td className="py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleToggleStatus(sub)}
                              title={
                                sub.status === "active"
                                  ? "Mark unsubscribed"
                                  : "Reactivate subscriber"
                              }
                              aria-label={
                                sub.status === "active"
                                  ? "Mark unsubscribed"
                                  : "Reactivate subscriber"
                              }
                              className="flex h-8 w-8 items-center justify-center rounded-input text-text-muted hover:bg-surface-muted hover:text-text"
                            >
                              {sub.status === "active" ? (
                                <UserX size={16} aria-hidden />
                              ) : (
                                <UserCheck size={16} aria-hidden />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleRemove(sub)}
                              title="Remove subscriber"
                              aria-label="Remove subscriber"
                              className="flex h-8 w-8 items-center justify-center rounded-input text-text-muted hover:bg-danger-soft hover:text-danger-text"
                            >
                              <Trash2 size={16} aria-hidden />
                            </button>
                          </div>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </AppCard>
      ) : (
        <div className="mt-5">
          {!canEdit ? (
            <InfoBox variant="info">
              Only team editors, admins, and owners can design and send email campaigns.
            </InfoBox>
          ) : (
            <CampaignDesigner
              projectId={projectId}
              projectName={projectName}
              initialFromName={settings.fromName}
              initialBrandingMode={settings.brandingMode}
              initialBrandLogoUrl={settings.brandLogoUrl}
              activeEmailSubscribersCount={activeEmailSubscribers.length}
              phoneOnlyCount={phoneOnlyCount}
              campaigns={campaigns}
              onCampaignSent={(campaign) => setCampaigns((prev) => [campaign, ...prev])}
            />
          )}
        </div>
      )}

      {/* Manual Add Subscriber Dialog */}
      <Dialog
        open={addOpen}
        onClose={() => (adding ? undefined : setAddOpen(false))}
        title="Add subscriber"
        width="form"
        dismissible={!adding}
      >
        <form onSubmit={(e) => void handleAddSubscriber(e)} className="space-y-4">
          <p className="text-sm text-text-muted">
            Provide at least one contact method (name, email, or phone).
          </p>
          <div>
            <Label htmlFor="manual-sub-name" optional>
              Name
            </Label>
            <Input
              id="manual-sub-name"
              className="mt-1.5"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Sam Taylor"
            />
          </div>
          <div>
            <Label htmlFor="manual-sub-email" optional>
              Email
            </Label>
            <Input
              id="manual-sub-email"
              type="email"
              className="mt-1.5"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="sam@example.com"
            />
          </div>
          <div>
            <Label htmlFor="manual-sub-phone" optional>
              Phone
            </Label>
            <Input
              id="manual-sub-phone"
              type="tel"
              className="mt-1.5"
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
              placeholder="+1 555 234 5678"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              size="md"
              disabled={adding}
              onClick={() => setAddOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              loading={adding}
              loadingLabel="Saving..."
            >
              Save subscriber
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Import CSV Dialog */}
      <Dialog
        open={importOpen}
        onClose={() => (importing ? undefined : setImportOpen(false))}
        title="Import subscribers from CSV"
        width="form"
        dismissible={!importing}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              size="md"
              disabled={importing}
              onClick={() => setImportOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="md"
              disabled={validImportRows.length === 0}
              loading={importing}
              loadingLabel="Importing..."
              onClick={() => void handleImportCsv()}
            >
              <CheckCircle2 size={16} aria-hidden />
              Import {validImportRows.length} subscriber
              {validImportRows.length === 1 ? "" : "s"}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-input border border-dashed border-border-strong bg-surface-muted p-3.5">
            <span className="text-sm text-text">Choose a `.csv` file or paste CSV rows below.</span>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-input border border-border-strong bg-surface px-3 py-1.5 text-xs font-semibold text-text hover:bg-row-hover">
              <Upload size={14} aria-hidden />
              Upload CSV file
              <input
                type="file"
                accept=".csv,text/csv,text/plain"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  void file.text().then(loadCsvText);
                  e.target.value = "";
                }}
              />
            </label>
          </div>

          <div>
            <Label htmlFor="csv-paste">CSV content</Label>
            <Textarea
              id="csv-paste"
              className="mt-1.5 min-h-[110px] font-mono text-xs"
              value={csvRawText}
              onChange={(e) => loadCsvText(e.target.value)}
              placeholder={"Name,Email,Phone\nAlex Morgan,alex@example.com,+15551234567"}
            />
            <label className="mt-2 inline-flex items-center gap-2 text-xs font-medium text-text">
              <input
                type="checkbox"
                checked={csvHasHeader}
                onChange={(e) => setCsvHasHeader(e.target.checked)}
              />
              First row contains column headers
            </label>
          </div>

          {csvHeaders.length > 0 ? (
            <div className="space-y-3 rounded-input border border-border bg-surface-muted p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                Map columns ({csvDataRows.length} data row{csvDataRows.length === 1 ? "" : "s"} ·{" "}
                {validImportRows.length} valid)
              </p>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-text" htmlFor="map-name">
                    Name
                  </label>
                  <select
                    id="map-name"
                    value={csvMapping.nameCol ?? ""}
                    onChange={(e) =>
                      setCsvMapping((m) => ({
                        ...m,
                        nameCol: e.target.value === "" ? null : Number(e.target.value),
                      }))
                    }
                    className="mt-1 h-9 w-full rounded-input border border-border-strong bg-surface px-2 text-xs text-text"
                  >
                    <option value="">Ignore</option>
                    {csvHeaders.map((h, i) => (
                      <option key={i} value={i}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-text" htmlFor="map-email">
                    Email
                  </label>
                  <select
                    id="map-email"
                    value={csvMapping.emailCol ?? ""}
                    onChange={(e) =>
                      setCsvMapping((m) => ({
                        ...m,
                        emailCol: e.target.value === "" ? null : Number(e.target.value),
                      }))
                    }
                    className="mt-1 h-9 w-full rounded-input border border-border-strong bg-surface px-2 text-xs text-text"
                  >
                    <option value="">Ignore</option>
                    {csvHeaders.map((h, i) => (
                      <option key={i} value={i}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-text" htmlFor="map-phone">
                    Phone
                  </label>
                  <select
                    id="map-phone"
                    value={csvMapping.phoneCol ?? ""}
                    onChange={(e) =>
                      setCsvMapping((m) => ({
                        ...m,
                        phoneCol: e.target.value === "" ? null : Number(e.target.value),
                      }))
                    }
                    className="mt-1 h-9 w-full rounded-input border border-border-strong bg-surface px-2 text-xs text-text"
                  >
                    <option value="">Ignore</option>
                    {csvHeaders.map((h, i) => (
                      <option key={i} value={i}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </Dialog>
    </AppPage>
  );
}
