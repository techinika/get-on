"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  Circle,
  Share2,
} from "lucide-react";
import { AppCard } from "@/components/app/card";
import { CopyValue } from "@/components/app/copy-value";
import { InfoBox } from "@/components/app/info-box";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import {
  extractHostnameLabel,
  recordFullName,
  relativeName,
  verificationRecord,
} from "@/lib/domains/records";
import type { DnsRecord, Domain, DomainHostname, HostnameMode } from "@/lib/domains/types";
import type { DomainValidationReport } from "@/lib/domains/service";
import type {
  CaaCheck,
  HostnameDnsCheck,
  PrepareTxtCheck,
} from "@/lib/domains/diagnostics";
import { CaaNotice } from "../caa-notice";
import { DnsChecks } from "../dns-checks";
import { RecordCard } from "../record-card";
import { HostnameStatusBadge } from "../address-status";
import {
  addAddressAction,
  removeDomainAction,
  refreshAddressAction,
  startDomainAction,
  validateDomainAction,
  verifyDomainAction,
} from "../actions";

type Step = 1 | 2 | 3 | 4;
type Choice = "www" | "bare" | "custom";

const STEPS = [
  "Your domain",
  "Prove it is yours",
  "Your address",
  "Connect your website",
] as const;

function initialStep(domain: Domain | null, hosts: DomainHostname[]): Step {
  if (!domain) return 1;
  // Always surface TXT verification right after adding a domain so getting
  // the verification record is never blocked by address setup or other steps.
  if (!domain.verifiedAt) return 2;
  if (hosts.length === 0) return 3;
  return 4;
}

function customSubdomainFromDomain(domain: Domain | null): string {
  if (!domain || !domain.registrable || domain.displayName === domain.registrable) {
    return "";
  }
  const label = extractHostnameLabel(domain.displayName, domain.registrable);
  if (!label || label === "@" || label === "www") return "";
  return label;
}

function stripInput(value: string): string {
  let host = value.trim().toLowerCase();
  const scheme = host.indexOf("://");
  if (scheme >= 0) host = host.slice(scheme + 3);
  host = host.split(/[/?#]/, 1)[0] ?? "";
  host = host.replace(/:\d+$/, "").replace(/\.$/, "");
  return host;
}

function formatDate(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
}

function formatTime(value: Date | null): string {
  if (!value) return "not yet";
  return value.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function StepIndicator({
  step,
  hasDomain,
  verified,
  hasHosts,
  onSelect,
}: {
  step: Step;
  hasDomain: boolean;
  verified: boolean;
  hasHosts: boolean;
  onSelect: (next: Step) => void;
}) {
  function canOpen(target: Step): boolean {
    if (target === 1) return true;
    if (target === 2) return hasDomain;
    if (target === 3) return hasDomain && verified && !hasHosts;
    return hasDomain && verified && hasHosts;
  }

  return (
    <div className="mt-3 flex flex-wrap items-center gap-2" aria-label={`Step ${step} of 4: ${STEPS[step - 1]}`}>
      {STEPS.map((name, index) => {
        const number = (index + 1) as Step;
        const state = number < step ? "done" : number === step ? "current" : "waiting";
        const enabled = canOpen(number);
        return (
          <button
            key={name}
            type="button"
            disabled={!enabled}
            onClick={() => enabled && onSelect(number)}
            aria-label={`Step ${number}: ${name}`}
            aria-current={number === step ? "step" : undefined}
            className={`h-2 rounded-pill transition-all ${
              state === "current"
                ? "w-6 bg-primary"
                : state === "done"
                  ? "w-2 bg-success"
                  : "w-2 bg-border-strong"
            } ${enabled ? "cursor-pointer hover:opacity-80" : "cursor-default"}`}
          />
        );
      })}
      <span className="ml-1 text-[13px] text-text-muted">
        Step {step} of 4: {STEPS[step - 1]}
      </span>
    </div>
  );
}

function Stepper({
  verified,
  connected,
  sslReady,
  live,
}: {
  verified: boolean;
  connected: boolean;
  sslReady: boolean;
  live: boolean;
}) {
  const rows = [
    { title: "Verification record found", done: verified, waiting: !verified },
    { title: "Connection record found", done: connected, waiting: !connected },
    {
      title: "Secure padlock (HTTPS) ready",
      done: sslReady || live,
      waiting: !sslReady && !live,
      helper: "Usually a few minutes after your record is found.",
    },
    { title: "Website connected", done: live, waiting: !live },
  ];
  return (
    <ol className="mt-6 grid gap-5" aria-live="polite">
      {rows.map((row) => (
        <li key={row.title} className="flex items-start gap-3">
          <span
            className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 ${
              row.done
                ? "border-success bg-success text-white"
                : "border-border-strong bg-surface text-text-muted"
            }`}
          >
            {row.done ? <Check className="h-4 w-4" aria-hidden /> : <Circle className="h-3 w-3" aria-hidden />}
          </span>
          <div>
            <p className="text-[15px] font-semibold text-text">{row.title}</p>
            {row.helper ? <p className="mt-0.5 text-sm text-text-muted">{row.helper}</p> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function ConnectWizard({
  projectId,
  initialDomain,
  initialHosts,
  caa,
  dnsChecks,
  prepareTxtChecks = [],
  autoPublish,
  freeUrl,
  published,
}: {
  projectId: string;
  initialDomain: Domain | null;
  initialHosts: DomainHostname[];
  caa: CaaCheck | null;
  dnsChecks: HostnameDnsCheck[];
  prepareTxtChecks?: PrepareTxtCheck[];
  autoPublish: "published" | "failed" | null;
  freeUrl: string;
  published: boolean;
}) {
  const initialCustomSubdomain = customSubdomainFromDomain(initialDomain);
  const router = useRouter();
  const { toast } = useToast();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [domain, setDomain] = useState<Domain | null>(initialDomain);
  const [hosts, setHosts] = useState<DomainHostname[]>(initialHosts);
  const hostsRef = useRef(hosts);
  const [step, setStep] = useState<Step>(() => initialStep(initialDomain, initialHosts));
  const [input, setInput] = useState(initialDomain?.displayName ?? "");
  const [choice, setChoice] = useState<Choice>(() => (initialCustomSubdomain ? "custom" : "www"));
  const [customLabel, setCustomLabel] = useState(initialCustomSubdomain);
  const [alsoConnect, setAlsoConnect] = useState(!initialCustomSubdomain);
  const [mode, setMode] = useState<HostnameMode>("prepare_first");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [validation, setValidation] = useState<DomainValidationReport | null>(null);
  const [lastChecked, setLastChecked] = useState<Date | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const addressHref = `/dashboard/projects/${projectId}/settings/address`;
  const verified = Boolean(domain?.verifiedAt);
  const liveHost = hosts.find((host) => host.role === "main" && host.status === "live")
    ?? hosts.find((host) => host.status === "live");
  const sslReady = hosts.some(
    (host) =>
      host.sslStatus === "active" ||
      host.status === "active" ||
      host.status === "ready_to_switch" ||
      host.status === "live",
  );

  function prepareRecords(host: DomainHostname): DnsRecord[] {
    return [host.ownershipTxt, host.validationTxt].filter(
      (record, index, all): record is DnsRecord =>
        record != null &&
        all.findIndex(
          (item) => item?.name === record.name && item?.value === record.value,
        ) === index,
    );
  }

  function prepareRecordStatus(
    host: DomainHostname,
    record: DnsRecord,
  ): "found" | "wrong" | "missing" | "optional" {
    if (sslReady) return "found";
    const check = prepareTxtChecks.find((item) => item.hostnameId === host.id);
    if (!check) return "optional";
    if (host.ownershipTxt && host.ownershipTxt.name === record.name && check.ownership) {
      return check.ownership;
    }
    if (host.validationTxt && host.validationTxt.name === record.name && check.validation) {
      return check.validation;
    }
    return "optional";
  }

  function cnameReady(host: DomainHostname): boolean {
    return (
      host.mode !== "prepare_first" ||
      host.cnameSeen ||
      ["ready_to_switch", "active", "live", "moved"].includes(host.status)
    );
  }

  useEffect(() => {
    headingRef.current?.focus();
  }, [step]);

  useEffect(() => {
    if (step !== 2 || !domain || domain.verifiedAt) return;
    let cancelled = false;
    const started = Date.now();
    async function tick() {
      if (cancelled || Date.now() - started > 10 * 60 * 1000) return;
      const result = await verifyDomainAction(projectId, domain!.id);
      if (cancelled) return;
      setLastChecked(new Date());
      if (result.ok) {
        setDomain(result.data.domain);
        if (result.data.domain.verifiedAt) {
          setNotice("Domain verified");
          setStep(hosts.length === 0 ? 3 : 4);
        } else if (result.data.status === "wrong") {
          setNotice("We found a record, but the value is different. Copy the value again.");
        }
      }
    }
    const timer = window.setInterval(() => void tick(), 20_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [step, domain, projectId, hosts.length]);

  useEffect(() => {
    hostsRef.current = hosts;
  }, [hosts]);

  useEffect(() => {
    if (step !== 4 || liveHost || hosts.length === 0) return;
    let cancelled = false;
    const started = Date.now();

    async function tick() {
      if (cancelled || Date.now() - started > 10 * 60 * 1000) return;
      const pendingIds = hostsRef.current
        .filter((host) => host.status !== "live")
        .map((host) => host.id);
      if (pendingIds.length === 0) return;
      let promoted = false;
      for (const hostId of pendingIds) {
        if (cancelled) return;
        const result = await refreshAddressAction(projectId, hostId);
        if (cancelled) return;
        if (result.ok) {
          setHosts((current) =>
            current.map((item) => (item.id === hostId ? result.data : item)),
          );
          if (result.data.status === "live") promoted = true;
        }
      }
      setLastChecked(new Date());
      if (promoted) {
        router.refresh();
      }
    }

    const initialTimer = window.setTimeout(() => void tick(), 1500);
    const timer = window.setInterval(() => void tick(), 12_000);
    return () => {
      cancelled = true;
      window.clearTimeout(initialTimer);
      window.clearInterval(timer);
    };
  }, [step, liveHost, hosts.length, projectId, router]);

  async function start() {
    const rawInput = stripInput(input);
    setBusy("start");
    setError(null);
    setNotice(null);
    const result = await startDomainAction(projectId, input);
    setBusy(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }

    const nextDomain = result.data;
    const subFromDomain = customSubdomainFromDomain(nextDomain);
    const labelFromInput = extractHostnameLabel(rawInput, nextDomain.registrable);
    const resolvedSub =
      subFromDomain ||
      (labelFromInput && labelFromInput !== "@" && labelFromInput !== "www"
        ? labelFromInput
        : "");

    if (resolvedSub) {
      setChoice("custom");
      setCustomLabel(resolvedSub);
      setAlsoConnect(false);
    } else if (labelFromInput === "@") {
      setChoice("bare");
      setCustomLabel("");
      setAlsoConnect(false);
    } else {
      setChoice("www");
      setCustomLabel("");
      setAlsoConnect(true);
    }

    setDomain(nextDomain);
    setInput(nextDomain.displayName);
    router.replace(`?domain=${nextDomain.id}`);
    setStep(nextDomain.verifiedAt ? (hosts.length === 0 ? 3 : 4) : 2);
  }

  async function addAddress() {
    if (!domain) return;
    const normalizedCustom = extractHostnameLabel(customLabel, domain.registrable);
    const label =
      choice === "www" ? "www" : choice === "bare" ? "@" : normalizedCustom;
    if (choice === "custom" && (!label || label === "@")) {
      setError("Enter the subdomain you want to use, such as shop or app.eu.");
      return;
    }
    setBusy("address");
    setError(null);
    const main = await addAddressAction(projectId, domain.id, label, "main", mode);
    if (!main.ok) {
      setBusy(null);
      setError(main.error);
      return;
    }
    const added = [main.data];
    if (alsoConnect && (choice === "www" || choice === "bare")) {
      const other = choice === "www" ? "@" : "www";
      const extra = await addAddressAction(projectId, domain.id, other, "extra", mode);
      if (!extra.ok) {
        setBusy(null);
        setError(extra.error);
        setHosts(added);
        return;
      }
      added.push(extra.data);
    }
    setHosts(added);
    setBusy(null);
    setStep(domain.verifiedAt ? 4 : 2);
  }

  async function checkTxt() {
    if (!domain) return;
    setBusy("txt");
    setError(null);
    const result = await verifyDomainAction(projectId, domain.id);
    setBusy(null);
    setLastChecked(new Date());
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setDomain(result.data.domain);
    if (result.data.domain.verifiedAt) {
      setNotice("Domain verified");
      setStep(hosts.length === 0 ? 3 : 4);
    } else if (result.data.status === "wrong") {
      setNotice("We found a record, but the value is different. Copy the value again.");
    } else {
      setNotice("We have not found the record yet. It can take a few minutes to show up.");
    }
  }

  async function checkHost(hostId: string) {
    setBusy(`host-${hostId}`);
    setError(null);
    const result = await refreshAddressAction(projectId, hostId);
    setBusy(null);
    setLastChecked(new Date());
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setHosts((current) => current.map((host) => (host.id === hostId ? result.data : host)));
    if (result.data.status === "live") {
      toast("Your website is live");
      router.refresh();
    }
  }

  async function checkAll() {
    setBusy("all");
    for (const host of hosts) {
      if (host.status === "live") continue;
      const result = await refreshAddressAction(projectId, host.id);
      if (result.ok) {
        setHosts((current) => current.map((item) => (item.id === host.id ? result.data : item)));
      }
    }
    setBusy(null);
    setLastChecked(new Date());
    router.refresh();
  }

  async function validateAndFix() {
    if (!domain) return;
    setBusy("validate");
    setError(null);
    setNotice(null);
    const result = await validateDomainAction(projectId, domain.id);
    setBusy(null);
    setLastChecked(new Date());
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const report = result.data;
    setValidation(report);
    setDomain(report.domain);
    if (report.hostnames.length > 0) {
      setHosts(report.hostnames);
    }
    if (step === 2 && report.domain.verifiedAt) {
      setNotice("Domain verified");
      setStep(report.hostnames.length === 0 ? 3 : 4);
    } else if (report.summary.fixedCount > 0) {
      toast(report.fixed[0] ?? "Domain issues repaired");
    } else {
      toast("Validation complete");
    }
    router.refresh();
  }

  async function removeDraft() {
    if (!domain) return;
    setBusy("delete");
    const result = await removeDomainAction(projectId, domain.id);
    setBusy(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setConfirmDelete(false);
    setDomain(null);
    setHosts([]);
    setInput("");
    setChoice("www");
    setCustomLabel("");
    setAlsoConnect(true);
    setStep(1);
    router.replace(addressHref);
  }

  const hostnamePreview = stripInput(input);
  const txtRecord = domain
    ? verificationRecord(domain.registrable, domain.verificationValue)
    : null;
  const removable = domain && ["draft", "awaiting_txt", "verified"].includes(domain.status);
  const customSubdomainLabel = domain
    ? extractHostnameLabel(customLabel, domain.registrable)
    : "";
  const customSubdomainHost =
    domain && customSubdomainLabel && customSubdomainLabel !== "@"
      ? `${customSubdomainLabel}.${domain.registrable}`
      : "";
  const isRequestedSubdomain = Boolean(customSubdomainHost) || customSubdomainFromDomain(domain) !== "";
  const subdomainOnlyHosts =
    hosts.length > 0 && hosts.every((host) => host.label !== "@" && host.label !== "www");

  return (
    <div>
      <h1 className="mt-2 text-[28px] font-bold text-text">Connect your domain</h1>
      <StepIndicator
        step={step}
        hasDomain={Boolean(domain)}
        verified={verified}
        hasHosts={hosts.length > 0}
        onSelect={(next) => {
          setError(null);
          setStep(next);
        }}
      />

      <AppCard className="mt-6 p-6 sm:p-8">
        <h2 ref={headingRef} tabIndex={-1} className="text-[22px] font-bold text-text outline-none" aria-live="polite">
          {step === 1 ? "What is your domain?" : null}
          {step === 2 && domain ? `Prove you own ${domain.registrable}` : null}
          {step === 3 && domain
            ? customSubdomainHost && choice === "custom"
              ? `Configure ${customSubdomainHost}`
              : "Which address should open your website?"
            : null}
          {step === 4 && liveHost ? `Your website is live on ${liveHost.hostname}!` : null}
          {step === 4 && !liveHost ? `Now connect ${hosts[0]?.hostname ?? "your address"}` : null}
        </h2>

        {step === 1 ? (
          <div className="mt-4">
            <p className="text-[15px] text-text-muted">
              Enter a domain like <span className="font-medium text-text">yourbusiness.com</span> or your own subdomain like <span className="font-medium text-text">shop.yourbusiness.com</span>.
            </p>
            <label htmlFor="domain-input" className="mt-5 block text-sm font-semibold text-text">
              Domain or subdomain
            </label>
            <Input
              id="domain-input"
              value={input}
              onChange={(event) => {
                setInput(event.target.value);
                setError(null);
                setDomain(null);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && input.trim() && !busy) void start();
              }}
              autoFocus
              inputMode="url"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              placeholder="yourbusiness.com or shop.yourbusiness.com"
              className="mt-2 h-14 text-lg"
            />
            {hostnamePreview ? (
              <p className="mt-3 inline-flex rounded-pill bg-surface-muted px-3 py-1.5 text-[13px] text-text-muted">
                We will verify ownership first, then configure: <span className="ml-1 font-semibold text-text">{hostnamePreview}</span>
              </p>
            ) : null}
            <p className="mt-4 text-sm text-text-muted">
              Next, you will get the TXT verification record right away. If you enter a subdomain, we configure only that subdomain and leave the rest of your domain to you.
            </p>
          </div>
        ) : null}

        {step === 2 && domain && txtRecord ? (
          <div className="mt-4">
            <p className="text-[15px] leading-6 text-text-muted">
              Add this record in your DNS settings. It is a short note that only the owner of the domain can add.
            </p>
            {isRequestedSubdomain && customSubdomainHost ? (
              <InfoBox variant="info" className="mt-4">
                This TXT record only proves you own {domain.registrable}. It will not affect your root website or other addresses — next we will configure only{" "}
                <span className="font-semibold text-text">{customSubdomainHost}</span>.
              </InfoBox>
            ) : null}
            {domain.reviewState === "pending" ? (
              <InfoBox variant="warning" className="mt-4">
                You can add the verification record below right now. Our team will finish a quick review of {domain.registrable} before verification completes.
              </InfoBox>
            ) : null}
            {verified ? (
              <p className="mt-5 flex items-center gap-2 rounded-card bg-success-soft p-4 text-sm font-semibold text-success-text" aria-live="polite">
                <CheckCircle2 className="h-5 w-5" aria-hidden /> Domain verified
              </p>
            ) : null}
            <div className="mt-5">
              <RecordCard
                type="TXT"
                title={`Prove you own ${domain.registrable}`}
                name={txtRecord.name}
                fullName={recordFullName(txtRecord, domain.registrable)}
                value={txtRecord.value}
                status={verified ? "found" : "missing"}
              />
            </div>
            {(domain.registrar.name || domain.registrar.expiresAt || domain.dnsProviderHint) ? (
              <div className="mt-4 rounded-card bg-surface-muted p-4 text-sm">
                <dl className="grid gap-2">
                  <div className="flex flex-wrap justify-between gap-2">
                    <dt className="text-text-muted">Registered with</dt>
                    <dd className="font-medium text-text">{domain.registrar.name ?? "Your domain provider"}</dd>
                  </div>
                  {domain.registrar.expiresAt ? (
                    <div className="flex flex-wrap justify-between gap-2">
                      <dt className="text-text-muted">Expires</dt>
                      <dd className="font-medium text-text">{formatDate(domain.registrar.expiresAt)}</dd>
                    </div>
                  ) : null}
                  <div className="flex flex-wrap justify-between gap-2">
                    <dt className="text-text-muted">DNS settings</dt>
                    <dd className="font-medium text-text">{domain.dnsProviderHint ?? "At your domain provider"}</dd>
                  </div>
                </dl>
              </div>
            ) : null}
            {!verified ? (
              <>
                <div className="mt-4 rounded-card bg-surface-muted p-4">
                  <p className="font-semibold text-text">Where do I add this?</p>
                  <ol className="mt-3 grid gap-2 text-[15px] leading-6 text-text-muted">
                    <li>1. Log in to {domain.dnsProviderHint ?? "the company that manages your domain"}.</li>
                    <li>2. Open the DNS settings (they may be called DNS records, DNS zone or Advanced DNS).</li>
                    <li>3. Add a new record and choose type TXT.</li>
                    <li>4. Paste the name and the value above. If your provider adds your domain automatically, use only {txtRecord.name}.</li>
                    <li>5. Save.</li>
                  </ol>
                  <p className="mt-3 text-sm text-text-muted">Menu names can look a little different.</p>
                </div>
                <InfoBox variant="info" className="mt-4">
                  It can take a few minutes, sometimes up to an hour, to show up.
                </InfoBox>
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <Button type="button" onClick={checkTxt} loading={busy === "txt"} loadingLabel="Checking...">
                    Check now
                  </Button>
                  <Button type="button" variant="secondary" onClick={validateAndFix} loading={busy === "validate"} loadingLabel="Validating & fixing...">
                    Taking too long? Validate &amp; fix
                  </Button>
                  <p className="text-sm text-text-muted" aria-live="polite">
                    Checking automatically. Last checked {formatTime(lastChecked)}.
                  </p>
                </div>
              </>
            ) : null}
            {notice && !verified ? <p className="mt-3 text-sm text-warning-text" aria-live="polite">{notice}</p> : null}
          </div>
        ) : null}

        {step === 3 && domain ? (
          <div className="mt-4">
            {choice === "custom" ? (
              <div>
                <p className="text-[15px] text-text-muted">
                  Only this subdomain will point to your Get-On website. Everything else on{" "}
                  <span className="font-medium text-text">{domain.registrable}</span> stays untouched and under your control.
                </p>
                <label htmlFor="custom-subdomain-input" className="mt-5 block text-sm font-semibold text-text">
                  Subdomain address
                </label>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Input
                    id="custom-subdomain-input"
                    value={customLabel}
                    onChange={(event) => {
                      setCustomLabel(event.target.value);
                      setAlsoConnect(false);
                      setError(null);
                    }}
                    placeholder="shop or app.eu"
                    autoCapitalize="off"
                    autoCorrect="off"
                    spellCheck={false}
                    className="max-w-[240px]"
                  />
                  <span className="text-sm font-medium text-text-muted">.{domain.registrable}</span>
                </div>
                {customSubdomainHost ? (
                  <InfoBox variant="info" className="mt-4">
                    We will configure only <span className="font-semibold text-text">{customSubdomainHost}</span>.{" "}
                    {domain.registrable}, www.{domain.registrable}, and all other subdomains are left to you.
                  </InfoBox>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    setChoice("www");
                    setAlsoConnect(true);
                    setError(null);
                  }}
                  className="mt-4 inline-flex text-sm font-semibold text-primary hover:underline"
                >
                  Want to connect {domain.registrable} or www.{domain.registrable} instead?
                </button>
              </div>
            ) : (
              <div>
                <p className="text-[15px] text-text-muted">
                  Choose a standard address or enter your own subdomain.
                </p>
                <div className="mt-5 grid gap-3" role="radiogroup" aria-label="Address">
                  {[
                    { id: "www" as const, title: `www.${domain.registrable}`, helper: "Works with every domain provider.", recommended: true },
                    { id: "bare" as const, title: domain.registrable, helper: "No www. Your provider must allow an ALIAS, ANAME or CNAME at the bare domain. If it does not, choose www." },
                    { id: "custom" as const, title: "Use my own subdomain", helper: "Configure only a subdomain like shop or app.eu and leave everything else to you." },
                  ].map((option) => (
                    <label
                      key={option.id}
                      className={`flex min-h-[88px] cursor-pointer items-start gap-3 rounded-card border-[1.5px] p-4 transition-colors ${
                        choice === option.id
                          ? "border-2 border-primary bg-primary-soft"
                          : "border-border-strong bg-surface hover:bg-surface-muted"
                      }`}
                    >
                      <input
                        type="radio"
                        name="address-choice"
                        value={option.id}
                        checked={choice === option.id}
                        onChange={() => {
                          setChoice(option.id);
                          setAlsoConnect(option.id === "www");
                          setError(null);
                        }}
                        className="mt-1 h-[22px] w-[22px] accent-primary"
                      />
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="break-all text-[15px] font-semibold text-text">{option.title}</span>
                          {option.recommended ? <Badge variant="accent">Recommended</Badge> : null}
                        </span>
                        <span className="mt-1 block text-sm text-text-muted">{option.helper}</span>
                      </span>
                    </label>
                  ))}
                </div>

                <label className="mt-5 flex items-start gap-3 text-sm">
                  <input
                    type="checkbox"
                    checked={alsoConnect}
                    onChange={(event) => setAlsoConnect(event.target.checked)}
                    className="mt-1 h-[18px] w-[18px] accent-primary"
                  />
                  <span>
                    <span className="block font-semibold text-text">
                      Also connect {choice === "www" ? domain.registrable : `www.${domain.registrable}`} and send visitors here
                    </span>
                    <span className="mt-0.5 block text-text-muted">
                      People who type {choice === "www" ? domain.registrable : `www.${domain.registrable}`} still arrive.
                    </span>
                  </span>
                </label>
              </div>
            )}

            <p className="mt-5 text-sm font-semibold text-text">How do you want to switch?</p>
            <div className="mt-2 grid gap-2" role="radiogroup" aria-label="Switch method">
              <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-card border border-border p-3">
                <input
                  type="radio"
                  name="switch-mode"
                  checked={mode === "prepare_first"}
                  onChange={() => setMode("prepare_first")}
                  className="mt-1 h-[20px] w-[20px] accent-primary"
                />
                <span>
                  <span className="block text-sm font-semibold text-text">Prepare first (recommended)</span>
                  <span className="mt-0.5 block text-sm text-text-muted">
                    Keeps any existing website online while we prepare the secure connection.
                  </span>
                </span>
              </label>
              <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-card border border-border p-3">
                <input
                  type="radio"
                  name="switch-mode"
                  checked={mode === "switch_now"}
                  onChange={() => setMode("switch_now")}
                  className="mt-1 h-[20px] w-[20px] accent-primary"
                />
                <span>
                  <span className="block text-sm font-semibold text-text">Switch now</span>
                  <span className="mt-0.5 block text-sm text-text-muted">
                    Visitors may see an error for a few minutes while we connect it.
                  </span>
                </span>
              </label>
            </div>
            <p className="mt-3 text-sm text-text-muted">You can change this later.</p>
          </div>
        ) : null}

        {step === 4 && domain ? (
          liveHost ? (
            <div className="mt-5 text-center">
              <span className="mx-auto flex h-[72px] w-[72px] items-center justify-center rounded-full bg-success-soft text-success-text">
                <CheckCircle2 className="h-9 w-9" aria-hidden />
              </span>
              <p className="mt-4 text-[15px] text-text-muted">It may take a minute to show everywhere.</p>
              {autoPublish === "published" ? (
                <p className="mt-2 text-[15px] font-semibold text-success-text">
                  We updated your website for you.
                </p>
              ) : null}
              {autoPublish === "failed" ? (
                <p className="mt-2 text-[15px] text-text-muted">
                  We could not update your website automatically. Publish when you are ready.
                </p>
              ) : null}
              <div className="mt-4 flex justify-center">
                <CopyValue value={`https://${liveHost.hostname}`} label="website address" />
              </div>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                <Button type="button" size="lg" onClick={() => window.open(`https://${liveHost.hostname}`, "_blank", "noopener,noreferrer")}>
                  Open my website <ArrowUpRight className="h-4 w-4" aria-hidden />
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={async () => {
                    const url = `https://${liveHost.hostname}`;
                    try {
                      if (navigator.share) await navigator.share({ url });
                      else {
                        await navigator.clipboard.writeText(url);
                        toast("Copied");
                      }
                    } catch {
                      // The share sheet was closed.
                    }
                  }}
                >
                  <Share2 className="h-4 w-4" aria-hidden /> Share
                </Button>
              </div>
              <div className="mt-6 rounded-card bg-surface-muted p-4 text-left">
                <p className="text-sm font-semibold text-text">What to do next</p>
                <ul className="mt-2 grid gap-2 text-sm text-text-muted">
                  <li>Publish your website so the latest changes appear.</li>
                  <li>You can delete the verification record now if you like. Keeping it is fine.</li>
                </ul>
                <Link href={`/dashboard/projects/${projectId}/publish`} className="mt-3 inline-flex text-sm font-semibold text-primary hover:underline">
                  Go to Publish
                </Link>
              </div>
            </div>
          ) : (
            <div className="mt-4">
              <p className="text-[15px] leading-6 text-text-muted">
                Add this record so your address points to your Get-On website.
              </p>
              {subdomainOnlyHosts ? (
                <InfoBox variant="info" className="mt-4">
                  Only {hosts.map((host) => host.hostname).join(", ")} is configured here. Leave {domain.registrable} and all your other DNS records as they are.
                </InfoBox>
              ) : null}
              {caa?.blocking ? (
                <CaaNotice records={caa.suggested} registrable={domain.registrable} />
              ) : null}
              <DnsChecks checks={dnsChecks} />
              <div className="mt-5 grid gap-4">
                {hosts.map((host) => {
                  const record = {
                    type: "CNAME" as const,
                    name: relativeName(host.hostname, domain.registrable),
                    value: host.cnameTarget,
                  };
                  const status =
                    host.status === "moved"
                      ? "wrong"
                      : host.status === "live" || host.cnameSeen || host.status === "active" || host.status === "ready_to_switch"
                        ? "found"
                        : "missing";
                  return (
                    <div key={host.id}>
                      <div className="mb-2 flex flex-wrap items-center gap-2">
                        <HostnameStatusBadge status={host.status} />
                        <Badge variant={host.role === "main" ? "primary" : "neutral"}>
                          {host.role === "main" ? "Main address" : "Also redirects"}
                        </Badge>
                      </div>
                      {prepareRecords(host).map((item) => (
                        <div key={`${host.id}-${item.name}`} className="mb-3">
                          <RecordCard
                            type="TXT"
                            title={`Prepare ${host.hostname}`}
                            name={item.name}
                            fullName={recordFullName(item, domain.registrable)}
                            value={item.value}
                            status={prepareRecordStatus(host, item)}
                          />
                        </div>
                      ))}
                      {cnameReady(host) ? (
                        <RecordCard
                          type="CNAME"
                          title={`Connect ${host.hostname}`}
                          name={record.name}
                          fullName={recordFullName(record, domain.registrable)}
                          value={record.value}
                          status={status}
                          onCheck={() => void checkHost(host.id)}
                          checking={busy === `host-${host.id}`}
                        />
                      ) : (
                        <InfoBox variant="info">
                          Wait until we say it is ready, then add the connection
                          record for {host.hostname}.
                        </InfoBox>
                      )}
                      {host.verificationErrors.length > 0 ? (
                        <InfoBox variant="warning" className="mt-3">
                          {host.verificationErrors[0]}
                        </InfoBox>
                      ) : null}
                      {record.name === "@" ? (
                        <InfoBox variant="info" className="mt-3">
                          Some providers call this an ALIAS or ANAME record. If your provider does not allow it, connect www instead and forward {domain.registrable} to www in your provider&apos;s forwarding settings.
                        </InfoBox>
                      ) : null}
                    </div>
                  );
                })}
              </div>
              <Stepper
                verified={Boolean(domain.verifiedAt)}
                connected={hosts.some((host) => host.cnameSeen || host.status === "active" || host.status === "live")}
                sslReady={sslReady}
                live={Boolean(liveHost)}
              />
              {hosts.some((host) => host.status === "active") ? (
                <InfoBox variant="info" className="mt-4">
                  Your DNS records and secure padlock (HTTPS) are ready. We are finishing the final reachability check on your new domain now.
                </InfoBox>
              ) : hosts.some((host) => host.cnameSeen && host.status === "preparing") ? (
                <InfoBox variant="info" className="mt-4">
                  Your connection record was detected. We are waiting for the SSL certificate authority to finish validating your secure padlock (HTTPS).
                </InfoBox>
              ) : null}
              {!published ? (
                <InfoBox variant="warning" className="mt-4">
                  Remember to publish your website so visitors see your pages when opening {hosts[0]?.hostname ?? "this address"}.
                </InfoBox>
              ) : null}
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <Button type="button" variant="secondary" onClick={checkAll} loading={busy === "all"} loadingLabel="Checking...">
                  Check now
                </Button>
                <Button type="button" onClick={validateAndFix} loading={busy === "validate"} loadingLabel="Validating & fixing...">
                  Taking too long? Validate &amp; fix
                </Button>
                <p className="text-sm text-text-muted" aria-live="polite">
                  Checking automatically. Last checked {formatTime(lastChecked)}.
                </p>
              </div>
              {validation ? (
                <div className="mt-4 grid gap-2">
                  {validation.fixed.length > 0 ? (
                    <InfoBox variant="success">
                      <p className="font-semibold">Fixed automatically</p>
                      <ul className="mt-1 grid gap-0.5">
                        {validation.fixed.map((item) => (
                          <li key={item}>• {item}</li>
                        ))}
                      </ul>
                    </InfoBox>
                  ) : null}
                  {validation.issues.length > 0 ? (
                    <InfoBox variant="warning">
                      <p className="font-semibold">Remaining issues</p>
                      <ul className="mt-1 grid gap-0.5">
                        {validation.issues.map((item) => (
                          <li key={item}>• {item}</li>
                        ))}
                      </ul>
                    </InfoBox>
                  ) : null}
                </div>
              ) : null}
              <InfoBox variant="info" className="mt-4">
                It can take a few minutes for the connection to show up. The secure padlock is usually ready shortly after.
              </InfoBox>
            </div>
          )
        ) : null}

        {error ? <p className="mt-4 text-sm text-danger-text" role="alert">{error}</p> : null}
        {notice && step !== 2 ? <p className="mt-4 text-sm text-success-text" role="status">{notice}</p> : null}
      </AppCard>

      {removable ? (
        <button
          type="button"
          onClick={() => setConfirmDelete(true)}
          className="mt-4 inline-flex h-11 items-center text-sm text-danger-text hover:underline"
        >
          Cancel and delete this draft
        </button>
      ) : null}

      <div className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-3 border-t border-border bg-surface px-5 py-3 pb-[calc(12px+env(safe-area-inset-bottom))] md:static md:mt-6 md:border-0 md:bg-transparent md:p-0">
        <Link href={addressHref}>
          <Button type="button" variant="ghost">Back</Button>
        </Link>
        {step === 1 ? (
          domain ? (
            <Button type="button" size="lg" onClick={() => setStep(verified ? (hosts.length === 0 ? 3 : 4) : 2)}>
              Continue
            </Button>
          ) : (
            <Button type="button" size="lg" onClick={start} loading={busy === "start"} loadingLabel="Checking..." disabled={!input.trim()}>
              Continue
            </Button>
          )
        ) : null}
        {step === 2 ? (
          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" onClick={() => router.push(addressHref)}>I will do this later</Button>
            <Button type="button" size="lg" onClick={() => setStep(hosts.length === 0 ? 3 : 4)} disabled={!verified}>Continue</Button>
          </div>
        ) : null}
        {step === 3 ? (
          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" onClick={() => setStep(2)}>View verification TXT</Button>
            <Button type="button" size="lg" onClick={addAddress} loading={busy === "address"} loadingLabel="Saving...">
              Continue
            </Button>
          </div>
        ) : null}
        {step === 4 && !liveHost ? (
          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" onClick={() => setStep(2)}>View verification TXT</Button>
            <Button type="button" size="lg" variant="secondary" onClick={() => router.push(addressHref)}>Close and come back later</Button>
          </div>
        ) : null}
        {step === 4 && liveHost ? (
          <Link href={addressHref}><Button type="button" size="lg">Done</Button></Link>
        ) : null}
      </div>

      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete this draft?"
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setConfirmDelete(false)}>Keep it</Button>
            <Button type="button" variant="danger" onClick={removeDraft} loading={busy === "delete"} loadingLabel="Deleting...">
              Delete draft
            </Button>
          </>
        }
      >
        <p className="text-[15px] text-text-muted">
          We will remove this domain setup. Your website and DNS records stay where they are.
        </p>
      </Dialog>

      {!published && freeUrl ? (
        <p className="mt-4 text-sm text-text-muted">Your free address {freeUrl} is ready now.</p>
      ) : null}
      <span className="sr-only" aria-live="polite">{notice}</span>
    </div>
  );
}
