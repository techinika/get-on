"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { InfoBox } from "@/components/app/info-box";
import { RequestApprovalLink } from "@/components/admin/request-approval-link";
import type {
  DomainDiagnosticReport,
  DomainValidationReport,
} from "@/lib/domains/service";
import {
  approveDomainAction,
  deleteProviderHostnameAction,
  diagnoseDomainAction,
  pauseDomainAction,
  reassignHostnameAction,
  recheckDomainAction,
  rejectDomainAction,
  resumeDomainAction,
  restorePlanLapseAction,
  retryHostnameAction,
  simulatePlanLapseAction,
  validateDomainAdminAction,
} from "../actions";

export function AdminDomainActions({
  domainId,
  reviewState,
  status,
  canSimulate,
  hostnames,
  targets,
  canReviewDirect,
  canReviewRequest,
  canRemoveRequest,
}: {
  domainId: string;
  reviewState: string;
  status: string;
  canSimulate: boolean;
  hostnames: { id: string; hostname: string; providerId: string | null }[];
  targets: { id: string; name: string; teamName: string }[];
  canReviewDirect: boolean;
  canReviewRequest: boolean;
  canRemoveRequest: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [diagnostic, setDiagnostic] = useState<{
    ok: boolean;
    report?: DomainDiagnosticReport;
    error?: string;
  } | null>(null);
  const [validation, setValidation] = useState<DomainValidationReport | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteHostId, setDeleteHostId] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [planOpen, setPlanOpen] = useState(false);
  const [pauseOpen, setPauseOpen] = useState(false);
  const [reassignOpen, setReassignOpen] = useState(false);
  const [reassignHostId, setReassignHostId] = useState("");
  const [reassignProjectId, setReassignProjectId] = useState("");
  const [reassignNote, setReassignNote] = useState("");
  const [reassignConfirm, setReassignConfirm] = useState("");
  const deleteHost = hostnames.find((host) => host.id === deleteHostId) ?? null;
  const reassignHost =
    hostnames.find((host) => host.id === reassignHostId) ?? null;

  async function run(key: string, work: () => Promise<{ ok: boolean; error?: string }>, message: string) {
    setBusy(key);
    setError(null);
    const result = await work();
    setBusy(null);
    if (!result.ok) {
      setError(result.error ?? "That did not work.");
      return false;
    }
    toast(message);
    router.refresh();
    return true;
  }

  return (
    <div className="mt-4">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant={status === "live" ? "secondary" : "primary"}
          loading={busy === "validate"}
          loadingLabel="Validating & fixing..."
          onClick={() =>
            void run(
              "validate",
              async () => {
                const result = await validateDomainAdminAction(domainId);
                if (result.ok) setValidation(result.report);
                return result;
              },
              "Domain validated",
            )
          }
        >
          Validate &amp; fix domain
        </Button>
        <Button
          type="button"
          variant="secondary"
          loading={busy === "recheck"}
          loadingLabel="Checking..."
          onClick={() =>
            void run("recheck", () => recheckDomainAction(domainId), "Domain checked")
          }
        >
          Re-check now
        </Button>
        <Button
          type="button"
          variant="secondary"
          loading={busy === "diagnose"}
          loadingLabel="Diagnosing..."
          onClick={() =>
            void run(
              "diagnose",
              async () => {
                const result = await diagnoseDomainAction(domainId);
                if (result.ok && result.report) setDiagnostic({ ok: true, report: result.report });
                return result;
              },
              "Diagnostic complete"
            )
          }
        >
          Run self-diagnostic
        </Button>
        {hostnames.map((host) => (
          <Button
            key={host.id}
            type="button"
            variant="ghost"
            loading={busy === `host-${host.id}`}
            loadingLabel="Checking..."
            onClick={() =>
              void run(`host-${host.id}`, () => retryHostnameAction(host.id), "Validation retried")
            }
          >
            Retry {host.hostname}
          </Button>
        ))}
        {reviewState !== "approved" && canReviewDirect ? (
          <Button
            type="button"
            loading={busy === "approve"}
            loadingLabel="Saving..."
            onClick={() =>
              void run("approve", () => approveDomainAction(domainId), "Domain approved")
            }
          >
            Approve
          </Button>
        ) : null}
        {reviewState !== "approved" && !canReviewDirect && canReviewRequest ? (
          <RequestApprovalLink
            kind="domain_review"
            targetId={domainId}
            decision="approve"
            label="Request review decision"
          />
        ) : null}
        {["draft", "awaiting_txt", "unassigned", "removing", "removed", "failed"].includes(status) ? null : (
          <Button
            type="button"
            variant="secondary"
            onClick={() => setPauseOpen(true)}
          >
            {status === "paused" ? "Resume website" : "Pause website"}
          </Button>
        )}
        {canSimulate && status !== "paused" ? (
          <Button
            type="button"
            variant="secondary"
            onClick={() => setPlanOpen(true)}
          >
            {status === "plan_lapsed" ? "Restore plan" : "Simulate plan lapse"}
          </Button>
        ) : null}
        <Button
          type="button"
          variant="secondary"
          disabled={targets.length === 0}
          onClick={() => setReassignOpen(true)}
        >
          Reassign hostname
        </Button>
        {hostnames.some((host) => host.providerId) ? (
          <Button type="button" variant="danger-outline" onClick={() => setDeleteOpen(true)}>
            Delete provider hostname
          </Button>
        ) : null}
        {reviewState !== "rejected" && canReviewDirect ? (
          <Button type="button" variant="danger-outline" onClick={() => setRejectOpen(true)}>
            Reject
          </Button>
        ) : null}
        {canRemoveRequest ? (
          <RequestApprovalLink
            kind="domain_remove"
            targetId={domainId}
            label="Request removal"
            variant="danger-outline"
          />
        ) : null}
      </div>
      {error ? <p className="mt-2 text-sm text-danger-text" role="alert">{error}</p> : null}

      {validation ? (
        <section className="mt-5 grid gap-3">
          <InfoBox variant={validation.issues.length === 0 ? "success" : "info"}>
            <p className="font-semibold">
              Validation complete · Status: {validation.domain.status} ({validation.summary.liveCount}/{validation.summary.checkedHostnames} live)
            </p>
            {validation.fixed.length > 0 ? (
              <ul className="mt-2 grid gap-1">
                {validation.fixed.map((item) => (
                  <li key={item}>Fixed: {item}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-1">No automatic repairs were needed.</p>
            )}
          </InfoBox>
          {validation.issues.length > 0 ? (
            <InfoBox variant="warning">
              <p className="font-semibold">Remaining issues</p>
              <ul className="mt-1 grid gap-1">
                {validation.issues.map((item) => (
                  <li key={item}>• {item}</li>
                ))}
              </ul>
            </InfoBox>
          ) : null}
        </section>
      ) : null}

      {diagnostic && diagnostic.ok && diagnostic.report ? (
        <section className="mt-6">
          <h3 className="text-[15px] font-semibold text-text mb-3">Self-diagnostic results</h3>
          <p className="text-[13px] text-text-muted mb-3">
            Checked {diagnostic.report.summary.total} addresses ·{" "}
            {diagnostic.report.summary.fixed} KV pointer(s) created ·{" "}
            {diagnostic.report.summary.dnsMissing} missing CNAME ·{" "}
            {diagnostic.report.summary.healthy} healthy
          </p>          <div className="rounded-card border border-border bg-surface p-4">
            <table className="w-full text-left text-[13px] border-collapse">
              <thead>
                <tr className="border-b border-border">
                  <th className="pb-2 text-text-muted font-medium">Address</th>
                  <th className="pb-2 text-text-muted font-medium">Status</th>
                  <th className="pb-2 text-text-muted font-medium">CNAME</th>
                  <th className="pb-2 text-text-muted font-medium">Provider</th>
                  <th className="pb-2 text-text-muted font-medium">KV pointer</th>
                  <th className="pb-2 text-text-muted font-medium">Health</th>
                  <th className="pb-2 text-text-muted font-medium">Fixed</th>
                </tr>
              </thead>
              <tbody>
                {diagnostic.report.hostnames.map((row) => (
                  <tr key={row.hostnameId} className="border-b border-border">
                    <td className="py-2 break-all font-mono text-text">{row.hostname}</td>
                    <td className="py-2 text-text">{row.status}</td>
                    <td className="py-2">
                      {row.dns.status === "found" ? (
                        <span className="text-success-text">found → {row.dns.target}</span>
                      ) : row.dns.status === "wrong" ? (
                        <span className="text-danger-text">wrong value</span>
                      ) : (
                        <span className="text-danger-text">missing</span>
                      )}
                      {row.dns.error ? (
                        <span className="block text-[11px] text-danger-text mt-1">{row.dns.error}</span>
                      ) : null}
                    </td>
                    <td className="py-2 text-text">
                      {row.provider.ok ? row.provider.status : "error"}
                      {row.provider.error ? (
                        <span className="block text-[11px] text-danger-text mt-1">{row.provider.error}</span>
                      ) : null}
                    </td>
                    <td className="py-2">
                      {row.kv.exists ? (
                        <span className="text-success-text">yes → {row.kv.siteId}</span>
                      ) : (
                        <span className="text-danger-text">missing</span>
                      )}
                    </td>
                    <td className="py-2">
                      {row.health.checkedAt ? (
                        row.health.ok ? (
                          <span className="text-success-text">healthy</span>
                        ) : (
                          <span className="text-danger-text">failed</span>
                        )
                      ) : (
                        <span className="text-text-muted">not checked</span>
                      )}
                    </td>
                    <td className="py-2">
                      {row.fixed ? (
                        <span className="text-success-text">created</span>
                      ) : row.fixReason ? (
                        <span className="text-[11px] text-danger-text">{row.fixReason}</span>
                      ) : (
                        <span className="text-text-muted">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {diagnostic.report.summary.fixed > 0 && (
            <p className="mt-3 text-[13px] text-success-text">
              Missing KV pointer(s) were created automatically. Visitors should start
              reaching the site once Cloudflare propagates the CNAME and the health
              check passes.
            </p>
          )}
        </section>
      ) : null}

      <Dialog
        open={pauseOpen}
        onClose={() => setPauseOpen(false)}
        title={status === "paused" ? "Resume this website?" : "Pause this website?"}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setPauseOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant={status === "paused" ? "primary" : "danger"}
              loading={busy === "pause"}
              loadingLabel="Saving..."
              onClick={() =>
                void run(
                  "pause",
                  async () => {
                    const result =
                      status === "paused"
                        ? await resumeDomainAction(domainId)
                        : await pauseDomainAction(domainId);
                    if (result.ok) setPauseOpen(false);
                    return result;
                  },
                  status === "paused" ? "Website resumed" : "Website paused",
                )
              }
            >
              {status === "paused" ? "Resume website" : "Pause website"}
            </Button>
          </>
        }
      >
        <p className="text-[15px] text-text-muted">
          {status === "paused"
            ? "Visitors will see the website again as soon as the connection is ready."
            : "Visitors will see a short pause message until you resume the website."}
        </p>
      </Dialog>

      <Dialog
        open={planOpen}
        onClose={() => setPlanOpen(false)}
        title={status === "plan_lapsed" ? "Restore this domain?" : "Simulate a plan lapse?"}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setPlanOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant={status === "plan_lapsed" ? "primary" : "danger"}
              loading={busy === "plan"}
              loadingLabel="Saving..."
              onClick={() =>
                void run(
                  "plan",
                  async () => {
                    const result =
                      status === "plan_lapsed"
                        ? await restorePlanLapseAction(domainId)
                        : await simulatePlanLapseAction(domainId);
                    if (result.ok) setPlanOpen(false);
                    return result;
                  },
                  status === "plan_lapsed" ? "Domain restored" : "Plan lapse simulated",
                )
              }
            >
              {status === "plan_lapsed" ? "Restore domain" : "Simulate lapse"}
            </Button>
          </>
        }
      >
        <p className="text-[15px] text-text-muted">
          {status === "plan_lapsed"
            ? "This restores the addresses that were paused by the simulation."
            : "This pauses the domain the same way a plan lapse does. Use it only to test the paused state."}
        </p>
      </Dialog>

      <Dialog
        open={deleteOpen}
        onClose={() => {
          setDeleteOpen(false);
          setDeleteHostId("");
          setDeleteConfirm("");
        }}
        title="Delete provider hostname?"
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setDeleteOpen(false);
                setDeleteHostId("");
                setDeleteConfirm("");
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={!deleteHost || deleteConfirm.trim() !== deleteHost.hostname}
              loading={busy === "delete-host"}
              loadingLabel="Deleting..."
              onClick={() =>
                void run(
                  "delete-host",
                  async () => {
                    if (!deleteHost) return { ok: false, error: "Choose an address." };
                    const result = await deleteProviderHostnameAction(
                      deleteHost.id,
                      deleteConfirm,
                    );
                    if (result.ok) {
                      setDeleteOpen(false);
                      setDeleteHostId("");
                      setDeleteConfirm("");
                    }
                    return result;
                  },
                  "Provider hostname deleted",
                )
              }
            >
              Delete hostname
            </Button>
          </>
        }
      >
        <p className="text-[15px] text-text-muted">
          This removes the hostname from the provider and stops serving it. The customer must add it again to reconnect.
        </p>
        <label htmlFor="delete-host" className="mt-4 block text-sm font-semibold text-text">
          Address
        </label>
        <select
          id="delete-host"
          value={deleteHostId}
          onChange={(event) => {
            setDeleteHostId(event.target.value);
            setDeleteConfirm("");
          }}
          className="mt-2 h-11 w-full rounded-card border border-border bg-surface px-3 text-[15px] text-text"
        >
          <option value="">Choose an address</option>
          {hostnames
            .filter((host) => host.providerId)
            .map((host) => (
              <option key={host.id} value={host.id}>{host.hostname}</option>
            ))}
        </select>
        <label htmlFor="delete-confirm" className="mt-4 block text-sm font-semibold text-text">
          Type {deleteHost?.hostname ?? "the address"} to confirm
        </label>
        <Input
          id="delete-confirm"
          value={deleteConfirm}
          onChange={(event) => setDeleteConfirm(event.target.value)}
          className="mt-2"
          autoComplete="off"
          spellCheck={false}
        />
      </Dialog>


      <Dialog
        open={reassignOpen}
        onClose={() => {
          setReassignOpen(false);
          setReassignHostId("");
          setReassignProjectId("");
          setReassignNote("");
          setReassignConfirm("");
        }}
        title="Reassign a hostname to another team?"
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setReassignOpen(false);
                setReassignHostId("");
                setReassignProjectId("");
                setReassignNote("");
                setReassignConfirm("");
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={
                !reassignHost ||
                !reassignProjectId ||
                reassignNote.trim().length < 3 ||
                reassignConfirm.trim() !== reassignHost.hostname
              }
              loading={busy === "reassign"}
              loadingLabel="Moving..."
              onClick={() =>
                void run(
                  "reassign",
                  async () => {
                    if (!reassignHost) {
                      return { ok: false, error: "Choose an address." };
                    }
                    const result = await reassignHostnameAction(
                      reassignHost.id,
                      reassignProjectId,
                      reassignNote,
                    );
                    if (result.ok) {
                      setReassignOpen(false);
                      setReassignHostId("");
                      setReassignProjectId("");
                      setReassignNote("");
                      setReassignConfirm("");
                    }
                    return result;
                  },
                  "Hostname reassigned",
                )
              }
            >
              Reassign hostname
            </Button>
          </>
        }
      >
        <p className="text-[15px] text-text-muted">
          The address moves to a website in another team. The new team must have room
          for another domain, and the old website stops serving this address.
        </p>
        <label htmlFor="reassign-host" className="mt-4 block text-sm font-semibold text-text">
          Address
        </label>
        <select
          id="reassign-host"
          value={reassignHostId}
          onChange={(event) => {
            setReassignHostId(event.target.value);
            setReassignConfirm("");
          }}
          className="mt-2 h-11 w-full rounded-card border border-border bg-surface px-3 text-[15px] text-text"
        >
          <option value="">Choose an address</option>
          {hostnames.map((host) => (
            <option key={host.id} value={host.id}>{host.hostname}</option>
          ))}
        </select>
        <label htmlFor="reassign-project" className="mt-4 block text-sm font-semibold text-text">
          Website
        </label>
        <select
          id="reassign-project"
          value={reassignProjectId}
          onChange={(event) => setReassignProjectId(event.target.value)}
          className="mt-2 h-11 w-full rounded-card border border-border bg-surface px-3 text-[15px] text-text"
        >
          <option value="">Choose a website</option>
          {targets.map((target) => (
            <option key={target.id} value={target.id}>
              {target.teamName} · {target.name}
            </option>
          ))}
        </select>
        <label htmlFor="reassign-note" className="mt-4 block text-sm font-semibold text-text">
          Reason
        </label>
        <Input
          id="reassign-note"
          value={reassignNote}
          onChange={(event) => setReassignNote(event.target.value)}
          className="mt-2"
          maxLength={200}
        />
        <label htmlFor="reassign-confirm" className="mt-4 block text-sm font-semibold text-text">
          Type {reassignHost?.hostname ?? "the address"} to confirm
        </label>
        <Input
          id="reassign-confirm"
          value={reassignConfirm}
          onChange={(event) => setReassignConfirm(event.target.value)}
          className="mt-2"
          autoComplete="off"
          spellCheck={false}
        />
      </Dialog>

      <Dialog
        open={rejectOpen}
        onClose={() => setRejectOpen(false)}
        title="Reject this domain?"
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setRejectOpen(false)}>Cancel</Button>
            <Button
              type="button"
              variant="danger"
              disabled={reason.trim().length < 3}
              loading={busy === "reject"}
              loadingLabel="Rejecting..."
              onClick={() =>
                void run(
                  "reject",
                  async () => {
                    const result = await rejectDomainAction(domainId, reason);
                    if (result.ok) setRejectOpen(false);
                    return result;
                  },
                  "Domain rejected",
                )
              }
            >
              Reject domain
            </Button>
          </>
        }
      >
        <p className="text-[15px] text-text-muted">
          The claim will be marked as rejected and the website will stop using this domain. Add a short note for the history.
        </p>
        <label htmlFor="reject-reason" className="mt-4 block text-sm font-semibold text-text">Reason</label>
        <Input
          id="reject-reason"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          className="mt-2"
          maxLength={200}
        />
      </Dialog>
    </div>
  );
}
