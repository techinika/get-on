import { PLAN_COPY } from "@/lib/plan-copy";
import type { PlanId } from "@/lib/plans";
import { formatMoney } from "./format";

type InvoiceRow = Record<string, unknown>;
type LineRow = Record<string, unknown>;

function text(value: unknown): string {
  return String(value ?? "");
}

function pdfText(value: string): string {
  const ascii = value
    .replace(/[\u2018\u2019\u201a\u2032]/g, "'")
    .replace(/[\u201c\u201d\u201e\u2033]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, "-")
    .replace(/[\u2022\u25cf]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u20ac/g, "EUR ")
    .replace(/\u00a3/g, "GBP ")
    .replace(/\u00a9/g, "(c)")
    .replace(/\u00a0/g, " ")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "");
  return ascii
    .replace(/[^\x20-\x7e]/g, "?")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function wrapWords(line: string, maxChars: number): string[] {
  const trimmed = line.trim();
  if (trimmed.length <= maxChars) return [trimmed];
  const words = trimmed.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function money(cents: unknown, currency: string): string {
  return formatMoney(Number(cents ?? 0), currency);
}

function date(value: unknown): string {
  if (!value) return "-";
  const parsed = new Date(String(value));
  if (!Number.isFinite(parsed.getTime())) return "-";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(parsed);
}

function resolvePlanFeatures(planIdRaw: unknown): { name: string; features: string[] } | null {
  const planId = text(planIdRaw).toLowerCase() as PlanId;
  if (planId === "free" || planId === "basic" || planId === "pro" || planId === "enterprise") {
    const label = planId.charAt(0).toUpperCase() + planId.slice(1);
    return { name: label, features: PLAN_COPY[planId].features };
  }
  return null;
}

export function invoicePdf(input: {
  invoice: InvoiceRow;
  lines: LineRow[];
  teamName: string;
}): Uint8Array {
  const invoice = input.invoice;
  const currency = text(invoice.currency || "USD");
  const statusLabel = text(invoice.status || "open").replace(/_/g, " ").toUpperCase();
  const planInfo = resolvePlanFeatures(invoice.plan_id);
  const autoRenew =
    invoice.metadata &&
    typeof invoice.metadata === "object" &&
    (invoice.metadata as Record<string, unknown>).auto_renew === true;

  const commands: string[] = [];

  // Brand top accent bar & header block
  commands.push("0.85 0.31 0.14 rg 48 748 516 4 re f");
  commands.push("0.11 0.09 0.08 rg");
  commands.push(`BT /F2 20 Tf 48 720 Td (${pdfText("GET-ON")}) Tj ET`);
  commands.push(`BT /F1 9 Tf 48 706 Td (${pdfText("team@get-on.tech  |  https://get-on.tech")}) Tj ET`);

  const invHeading = `INVOICE ${text(invoice.number)}`;
  const invX = Math.max(300, 564 - invHeading.length * 7.5);
  commands.push(`BT /F2 13 Tf ${invX} 724 Td (${pdfText(invHeading)}) Tj ET`);
  const statusX = Math.max(300, 564 - statusLabel.length * 6);
  commands.push(`BT /F2 10 Tf ${statusX} 708 Td (${pdfText(statusLabel)}) Tj ET`);

  // Horizontal rule
  commands.push("0.88 0.86 0.84 RG 0.8 w 48 692 m 564 692 l S");
  commands.push("0.11 0.09 0.08 rg");

  // Left & Right Metadata Columns
  let y = 668;
  commands.push(`BT /F2 9 Tf 48 ${y} Td (${pdfText("BILLED TO")}) Tj ET`);
  commands.push(`BT /F2 9 Tf 330 ${y} Td (${pdfText("INVOICE DETAILS")}) Tj ET`);
  y -= 16;
  commands.push(`BT /F2 11 Tf 48 ${y} Td (${pdfText(text(invoice.billing_name || input.teamName))}) Tj ET`);
  commands.push(`BT /F1 10 Tf 330 ${y} Td (${pdfText(`Plan: ${planInfo?.name ?? (text(invoice.plan_id) || "-")}`)}) Tj ET`);
  y -= 15;
  commands.push(`BT /F1 10 Tf 48 ${y} Td (${pdfText(text(invoice.billing_email || "Billing email not set"))}) Tj ET`);
  commands.push(
    `BT /F1 10 Tf 330 ${y} Td (${pdfText(`Period: ${invoice.months ? `${text(invoice.months)} months` : "-"}`)}) Tj ET`,
  );
  y -= 15;
  commands.push(`BT /F1 10 Tf 48 ${y} Td (${pdfText(`Team: ${input.teamName}`)}) Tj ET`);
  commands.push(`BT /F1 10 Tf 330 ${y} Td (${pdfText(`Issued: ${date(invoice.created_at)}`)}) Tj ET`);
  y -= 15;
  commands.push(
    `BT /F1 10 Tf 330 ${y} Td (${pdfText(`Due: ${date(invoice.due_at)}`)}) Tj ET`,
  );

  y -= 24;
  // Itemized table header bar
  commands.push(`0.96 0.95 0.94 rg 48 ${y - 6} 516 22 re f`);
  commands.push("0.11 0.09 0.08 rg");
  commands.push(`BT /F2 9 Tf 56 ${y} Td (${pdfText("DESCRIPTION")}) Tj ET`);
  commands.push(`BT /F2 9 Tf 516 ${y} Td (${pdfText("AMOUNT")}) Tj ET`);
  y -= 24;

  for (const line of input.lines) {
    const desc = pdfText(text(line.description));
    const amt = pdfText(money(line.amount_cents, currency));
    const amtX = Math.max(360, 558 - amt.length * 5.8);
    commands.push(`BT /F1 10 Tf 56 ${y} Td (${desc}) Tj ET`);
    commands.push(`BT /F1 10 Tf ${amtX} ${y} Td (${amt}) Tj ET`);
    commands.push(`0.92 0.91 0.90 RG 0.5 w 48 ${y - 6} m 564 ${y - 6} l S`);
    commands.push("0.11 0.09 0.08 rg");
    y -= 20;
  }

  y -= 6;
  const summaryRows: Array<[string, string, boolean]> = [
    ["Subtotal", money(invoice.subtotal_cents ?? invoice.total_cents, currency), false],
    ["Discount", `-${money(invoice.discount_cents, currency)}`, false],
    ["Tax", money(invoice.tax_cents, currency), false],
    ["Total", money(invoice.total_cents, currency), true],
  ];
  for (const [label, value, isTotal] of summaryRows) {
    const f = isTotal ? "/F2" : "/F1";
    const size = isTotal ? 12 : 10;
    const val = pdfText(value);
    const valX = Math.max(400, 558 - val.length * (isTotal ? 6.8 : 5.8));
    if (isTotal) {
      commands.push(`0.88 0.86 0.84 RG 0.8 w 330 ${y + 12} m 564 ${y + 12} l S`);
      commands.push("0.11 0.09 0.08 rg");
    }
    commands.push(`BT ${f} ${size} Tf 350 ${y} Td (${pdfText(label)}) Tj ET`);
    commands.push(`BT ${f} ${size} Tf ${valX} ${y} Td (${val}) Tj ET`);
    y -= isTotal ? 26 : 16;
  }

  if (planInfo && planInfo.features.length > 0 && y > 130) {
    commands.push(`BT /F2 10 Tf 48 ${y} Td (${pdfText(`${planInfo.name} plan features included`)}) Tj ET`);
    y -= 15;
    for (const feature of planInfo.features) {
      for (const wrapped of wrapWords(`- ${feature}`, 86)) {
        if (y < 86) break;
        commands.push(`BT /F1 9.5 Tf 56 ${y} Td (${pdfText(wrapped)}) Tj ET`);
        y -= 13;
      }
      if (y < 86) break;
    }
    y -= 8;
  }

  const footerY = Math.min(Math.max(y, 64), 108);
  commands.push(`0.88 0.86 0.84 RG 0.5 w 48 ${footerY + 18} m 564 ${footerY + 18} l S`);
  commands.push("0.42 0.39 0.36 rg");
  const billingNote = autoRenew
    ? "Recurring Pesapal billing selected for eligible cycles. Manage billing any time in your dashboard."
    : "Prepaid invoice issued by Get-On. Manual renewal with no automatic charges unless recurring billing is enabled.";
  commands.push(`BT /F1 8.5 Tf 48 ${footerY + 4} Td (${pdfText(billingNote)}) Tj ET`);
  commands.push(
    `BT /F1 8.5 Tf 48 ${footerY - 10} Td (${pdfText("Need help? Email team@get-on.tech")}) Tj ET`,
  );

  const content = commands.join("\n");

  const objects: string[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefOffset = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(pdf, "latin1"));
}
