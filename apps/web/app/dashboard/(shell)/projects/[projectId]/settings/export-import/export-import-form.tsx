"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AppCard } from "@/components/app/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";

type ValidatedImport = {
  importId: string;
  summary: {
    sourceName?: string;
    sourceAddress?: string;
    createdAt?: string | null;
    pages?: number;
    pictures?: number;
    kind?: string;
  };
};

function friendlyImportError(code: unknown): string {
  switch (String(code ?? "")) {
    case "IMPORT_TOO_BIG":
      return "That file is too big. The limit is 10 MB.";
    case "IMPORT_EXPIRED":
      return "That upload expired. Please select the file again.";
    case "IMPORT_NOT_VALID":
      return "Only valid Get-On website content JSON files can be imported.";
    case "STORAGE_NOT_CONFIGURED":
      return "Cloudflare storage is not configured on the server.";
    case "PAGE_LIMIT":
      return "Adding those pages would exceed your plan’s page limit.";
    case "PROJECT_BUSY":
      return "Another import or update is running. Please try again in a moment.";
    default:
      return "Something went wrong. Please try again.";
  }
}

export function ExportImportForm({ projectId }: { projectId: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [downloadState, setDownloadState] = useState<"idle" | "working" | "done">("idle");
  const [exportingKind, setExportingKind] = useState<"content" | "backup" | "site_zip" | null>(null);
  const [reading, setReading] = useState(false);
  const [applyingMode, setApplyingMode] = useState<"replace" | "add" | null>(null);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [validatedImport, setValidatedImport] = useState<ValidatedImport | null>(null);
  const importRef = useRef<HTMLInputElement>(null);

  async function handleDownload(kind: "content" | "backup" | "site_zip") {
    setDownloadState("working");
    setExportingKind(kind);
    try {
      const res = await fetch(`/api/projects/${projectId}/exports`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind }),
      });
      if (res.status === 403) {
        toast(kind === "site_zip" ? "Your plan does not include downloading your full website." : "Not allowed.");
        setDownloadState("idle");
        setExportingKind(null);
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        downloadUrl?: string;
        fileName?: string;
        error?: string;
      };
      if (!res.ok || !data.downloadUrl) {
        throw new Error(data.error ?? "EXPORT_FAILED");
      }
      const link = document.createElement("a");
      link.href = data.downloadUrl;
      link.download = data.fileName ?? "download";
      link.click();
      setDownloadState("done");
      setExportingKind(null);
      toast("Download started.");
      window.setTimeout(() => setDownloadState("idle"), 3000);
    } catch {
      setDownloadState("idle");
      setExportingKind(null);
      toast("Something went wrong. Please try again.");
    }
  }

  async function handleImport() {
    if (!importFile) {
      toast("Please choose a file first.");
      return;
    }
    if (!importFile.name.toLowerCase().endsWith(".json")) {
      toast("Please choose a file ending in .json.");
      return;
    }
    if (importFile.size > 10 * 1024 * 1024) {
      toast("That file is too big. The limit is 10 MB.");
      return;
    }
    setReading(true);
    setValidatedImport(null);
    try {
      const bytes = new Uint8Array(await importFile.arrayBuffer());
      const presignRes = await fetch("/api/imports/presign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId,
          name: importFile.name,
          size: bytes.byteLength,
        }),
      });
      const presignData = (await presignRes.json().catch(() => ({}))) as {
        importId?: string;
        uploadUrl?: string;
        error?: string;
      };
      if (!presignRes.ok || !presignData.uploadUrl) {
        toast(friendlyImportError(presignData.error));
        return;
      }

      const uploadRes = await fetch(presignData.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: bytes,
      });
      const uploadData = (await uploadRes.json().catch(() => ({}))) as {
        importId?: string;
        summary?: ValidatedImport["summary"];
        error?: string;
      };
      if (uploadRes.ok && uploadData.importId && uploadData.summary) {
        setValidatedImport({
          importId: uploadData.importId,
          summary: uploadData.summary,
        });
        toast("File validated. Choose how to apply it below.");
      } else {
        toast(friendlyImportError(uploadData.error));
      }
    } catch {
      toast("Something went wrong.");
    } finally {
      setReading(false);
    }
  }

  async function handleApply(mode: "replace" | "add") {
    if (!validatedImport) return;
    setApplyingMode(mode);
    try {
      const applyRes = await fetch("/api/imports/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          importId: validatedImport.importId,
          mode,
        }),
      });
      const applyData = (await applyRes.json().catch(() => ({}))) as {
        ok?: boolean;
        pages?: number;
        error?: string;
      };
      if (!applyRes.ok || !applyData.ok) {
        toast(friendlyImportError(applyData.error));
        return;
      }
      setValidatedImport(null);
      setImportFile(null);
      if (importRef.current) {
        importRef.current.value = "";
      }
      toast(
        mode === "replace"
          ? `Website replaced (${applyData.pages ?? 0} pages).`
          : `Added ${applyData.pages ?? 0} imported pages.`,
      );
      router.refresh();
    } catch {
      toast("Could not apply the import. Please try again.");
    } finally {
      setApplyingMode(null);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <AppCard className="max-w-[760px] p-6">
        <h2 className="text-[17px] font-semibold text-text">Download my website</h2>
        <p className="mt-1 text-[14px] text-text-muted">Keep your own copy and bring it back any time. Pictures and tracked links are kept separately.</p>
        <div className="mt-4 grid gap-3 md:grid-cols-3 md:gap-4">
          <div className="rounded-info border border-border bg-surface-muted p-4">
            <div className="text-sm font-semibold text-text">Content (JSON)</div>
            <p className="mt-1 text-xs text-text-muted">Pages, text, settings and design.</p>
            <Button
              size="sm"
              className="mt-3"
              onClick={() => handleDownload("content")}
              loading={exportingKind === "content"}
              loadingLabel="Preparing..."
              disabled={downloadState === "working"}
            >
              Download content
            </Button>
          </div>
          <div className="rounded-info border border-border bg-surface-muted p-4">
            <div className="text-sm font-semibold text-text">Full backup (ZIP)</div>
            <p className="mt-1 text-xs text-text-muted">Everything: content, pictures and files.</p>
            <Button
              size="sm"
              className="mt-3"
              onClick={() => handleDownload("backup")}
              loading={exportingKind === "backup"}
              loadingLabel="Preparing..."
              disabled={downloadState === "working"}
            >
              Download backup
            </Button>
          </div>
          <div className="rounded-info border border-border bg-surface-muted p-4">
            <div className="text-sm font-semibold text-text">Website ZIP (paid)</div>
            <p className="mt-1 text-xs text-text-muted">A ready-to-host copy of your published website.</p>
            <Button
              size="sm"
              className="mt-3"
              onClick={() => handleDownload("site_zip")}
              loading={exportingKind === "site_zip"}
              loadingLabel="Preparing..."
              disabled={downloadState === "working"}
            >
              Download ZIP
            </Button>
          </div>
        </div>
        {downloadState === "working" && (
          <div className="mt-3 rounded-input border border-border-strong bg-surface-muted p-3 text-sm text-text-muted">Preparing your download...</div>
        )}
        {downloadState === "done" && (
          <div className="mt-3 rounded-input border border-border-strong bg-surface-muted p-3 text-sm text-text-muted">Ready. It may take a moment to start.</div>
        )}
      </AppCard>
      <AppCard className="max-w-[760px] p-6">
        <h2 className="text-[17px] font-semibold text-text">Bring back a website file</h2>
        <p className="mt-1 text-[14px] text-text-muted">Only content JSON files made by Get-On can be imported. ZIP backups keep your pictures and files.</p>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[16rem]">
            <Label htmlFor="import-file">Choose a .json file</Label>
            <input
              id="import-file"
              ref={importRef}
              type="file"
              accept=".json,application/json"
              className="mt-1.5 block w-full text-sm text-text file:mr-3 file:h-9 file:rounded-input file:border-[1.5px] file:border-border-strong file:bg-surface file:px-3 file:text-sm file:text-text file:transition-colors hover:file:bg-row-hover"
              onChange={(e) => {
                setImportFile(e.target.files?.[0] ?? null);
                setValidatedImport(null);
              }}
            />
          </div>
          <Button size="md" onClick={handleImport} loading={reading} loadingLabel="Reading..." disabled={applyingMode !== null}>
            Read file
          </Button>
        </div>
        <p className="mt-2 text-xs text-text-muted">Up to 10 MB. We check the file before changing anything.</p>

        {validatedImport && (
          <div className="mt-4 rounded-info border border-border-strong bg-surface-muted p-4">
            <div className="text-sm font-semibold text-text">
              Ready to import {validatedImport.summary.sourceName || "website content"}
            </div>
            <p className="mt-1 text-xs text-text-muted">
              {validatedImport.summary.pages ?? 0} page(s)
              {validatedImport.summary.sourceAddress ? ` • From ${validatedImport.summary.sourceAddress}` : ""}. A safety backup will be created automatically before applying.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                size="sm"
                onClick={() => handleApply("replace")}
                loading={applyingMode === "replace"}
                loadingLabel="Replacing..."
                disabled={applyingMode !== null}
              >
                Replace website
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => handleApply("add")}
                loading={applyingMode === "add"}
                loadingLabel="Adding..."
                disabled={applyingMode !== null}
              >
                Add pages
              </Button>
            </div>
          </div>
        )}
      </AppCard>
    </div>
  );
}
