import type { DnsRecord } from "./types";

export const VERIFICATION_LABEL = "_geton-verify";
export const CAA_ISSUERS = ["pki.goog", "letsencrypt.org", "ssl.com"] as const;

export function verificationName(registrable: string): string {
  return `${VERIFICATION_LABEL}.${registrable}`;
}

export function verificationValue(token: string): string {
  return token.startsWith("geton-verify=") ? token : `geton-verify=${token}`;
}

export function relativeName(hostname: string, registrable: string): string {
  if (hostname === registrable) return "@";
  if (hostname.endsWith(`.${registrable}`)) {
    return hostname.slice(0, -(registrable.length + 1));
  }
  return hostname;
}

/**
 * Turns a user-entered subdomain label, full hostname, or URL into a clean
 * relative label for `registrable` (e.g., "shop", "app.eu", or "@").
 */
export function extractHostnameLabel(input: string, registrable: string): string {
  let value = input.trim().toLowerCase();
  const scheme = value.indexOf("://");
  if (scheme >= 0) value = value.slice(scheme + 3);
  value = value.split(/[/?#]/, 1)[0] ?? "";
  value = value.replace(/:\d+$/, "").replace(/\.+$/, "");
  const root = registrable.trim().toLowerCase().replace(/\.+$/, "");
  if (!value) return "";
  if (value === "@" || (root && value === root)) return "@";
  if (root && value.endsWith(`.${root}`)) {
    value = value.slice(0, -(root.length + 1));
  }
  return value.replace(/\.+$/, "");
}

export function verificationRecord(
  registrable: string,
  token: string,
): DnsRecord {
  return {
    type: "TXT",
    name: verificationName(registrable),
    value: verificationValue(token),
  };
}

export function cnameRecord(
  hostname: string,
  registrable: string,
  target: string,
): DnsRecord {
  return {
    type: "CNAME",
    name: relativeName(hostname, registrable),
    value: target,
  };
}

export function caaRecords(hostname: string): DnsRecord[] {
  return CAA_ISSUERS.map((issuer) => ({
    type: "CAA",
    name: relativeName(hostname, hostname),
    value: `0 issue "${issuer}"`,
  }));
}

export function recordFullName(record: DnsRecord, registrable: string): string {
  if (record.name === "@") return registrable;
  return `${record.name}.${registrable}`;
}
