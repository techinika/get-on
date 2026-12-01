"use client";

import * as React from "react";
import { Check, CreditCard, RefreshCw } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  checkoutAction,
  previewCheckoutAction,
  type CheckoutSummaryData,
} from "./actions";

export type CheckoutPlanTermOption = {
  months: number;
  label: string;
  totalLabel: string;
  savingsLabel: string | null;
};

function formatCurrency(cents: number, currency = "USD"): string {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currency || "USD",
    }).format(cents / 100);
  } catch {
    return `${currency} ${(cents / 100).toFixed(2)}`;
  }
}

function formatDateLabel(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

export function CheckoutPlanForm({
  planId,
  termOptions,
}: {
  planId: string;
  termOptions: CheckoutPlanTermOption[];
}) {
  const [months, setMonths] = React.useState<string>("12");
  const [coupon, setCoupon] = React.useState("");
  const [loadingPreview, setLoadingPreview] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [summary, setSummary] = React.useState<CheckoutSummaryData | null>(null);
  const [autoRenew, setAutoRenew] = React.useState(true);

  async function handleContinue(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLoadingPreview(true);
    try {
      const result = await previewCheckoutAction({
        plan: planId,
        months,
        coupon,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSummary(result.summary);
    } catch {
      setError("We could not load the checkout summary. Please try again.");
    } finally {
      setLoadingPreview(false);
    }
  }

  return (
    <>
      <form onSubmit={handleContinue} className="mt-5 flex flex-col gap-3">
        <label className="flex flex-col gap-1.5 text-sm font-medium text-text">
          Payment period
          <select
            name="months"
            value={months}
            onChange={(event) => setMonths(event.target.value)}
            className="h-11 rounded-md border border-border bg-surface px-3 text-sm text-text"
          >
            {termOptions.map((term) => (
              <option key={term.months} value={String(term.months)}>
                {term.label} — {term.totalLabel}
                {term.savingsLabel ? ` (save ${term.savingsLabel})` : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-text">
          Discount code (optional)
          <input
            name="coupon"
            value={coupon}
            onChange={(event) => setCoupon(event.target.value)}
            autoComplete="off"
            className="h-11 rounded-md border border-border bg-surface px-3 text-sm text-text"
          />
        </label>
        {error ? (
          <p className="text-sm text-danger-text" role="alert">
            {error}
          </p>
        ) : null}
        <Button
          type="submit"
          variant="primary"
          size="md"
          className="w-full"
          loading={loadingPreview}
          loadingLabel="Preparing checkout..."
        >
          Continue to payment
        </Button>
      </form>

      <Dialog
        open={Boolean(summary)}
        onClose={() => {
          if (!submitting) setSummary(null);
        }}
        title="Checkout summary"
        width="form"
        dismissible={!submitting}
      >
        {summary ? (
          <div className="space-y-5">
            <div className="rounded-app-card border border-border bg-surface-muted p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                    {summary.teamName}
                  </p>
                  <p className="mt-1 font-heading text-lg font-bold text-text">
                    {summary.planName} plan · {summary.termLabel}
                  </p>
                  <p className="mt-1 text-xs text-text-muted">
                    Coverage: {formatDateLabel(summary.coverageStart)} –{" "}
                    {formatDateLabel(summary.coverageEnd)}
                  </p>
                </div>
                <p className="shrink-0 font-heading text-lg font-bold text-text">
                  {formatCurrency(summary.totalCents, summary.currency)}
                </p>
              </div>
              {summary.features.length > 0 ? (
                <ul className="mt-3 grid grid-cols-1 gap-1.5 border-t border-border pt-3 text-xs text-text-muted">
                  {summary.features.map((feature) => (
                    <li key={feature} className="flex items-center gap-2">
                      <Check size={14} className="shrink-0 text-success" aria-hidden />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>

            {summary.couponMessage ? (
              <p className="rounded-md border border-border bg-warning-soft px-3 py-2 text-xs text-text">
                {summary.couponMessage}
              </p>
            ) : null}

            <dl className="space-y-2 text-sm">
              <div className="flex items-center justify-between text-text-muted">
                <dt>Subtotal</dt>
                <dd>{formatCurrency(summary.subtotalCents, summary.currency)}</dd>
              </div>
              {summary.discountCents > 0 ? (
                <div className="flex items-center justify-between text-success-text">
                  <dt>
                    Discount
                    {summary.couponCode ? ` (${summary.couponCode})` : ""}
                  </dt>
                  <dd>−{formatCurrency(summary.discountCents, summary.currency)}</dd>
                </div>
              ) : null}
              {summary.taxCents > 0 ? (
                <div className="flex items-center justify-between text-text-muted">
                  <dt>Tax</dt>
                  <dd>{formatCurrency(summary.taxCents, summary.currency)}</dd>
                </div>
              ) : null}
              {summary.accountCreditCents > 0 ? (
                <div className="flex items-center justify-between text-success-text">
                  <dt>Account credit</dt>
                  <dd>−{formatCurrency(summary.accountCreditCents, summary.currency)}</dd>
                </div>
              ) : null}
              <div className="flex items-center justify-between border-t border-border pt-2 font-semibold text-text">
                <dt>Total due today</dt>
                <dd>{formatCurrency(summary.totalCents, summary.currency)}</dd>
              </div>
            </dl>

            <label className="flex cursor-pointer items-start gap-3 rounded-app-card border border-border bg-surface p-3.5 text-sm">
              <input
                type="checkbox"
                checked={autoRenew}
                onChange={(event) => setAutoRenew(event.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-border accent-primary"
              />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 font-semibold text-text">
                  <RefreshCw size={14} className="text-primary" aria-hidden />
                  Automatic renewal via Pesapal
                </span>
                <span className="mt-1 block text-xs text-text-muted">
                  Authorize recurring billing so your plan renews automatically with no
                  interruption.
                </span>
              </span>
            </label>

            {summary.debtCents > 0 ? (
              <p className="rounded-md bg-warning-soft px-3 py-2 text-xs font-medium text-text">
                Please settle your unpaid months before starting a new subscription period.
              </p>
            ) : null}

            <form
              action={checkoutAction}
              onSubmit={() => setSubmitting(true)}
              className="flex flex-wrap justify-end gap-2 pt-1"
            >
              <input type="hidden" name="plan" value={summary.planId} />
              <input type="hidden" name="months" value={String(summary.months)} />
              <input type="hidden" name="coupon" value={coupon.trim()} />
              <input type="hidden" name="autoRenew" value={autoRenew ? "true" : "false"} />
              <Button
                type="button"
                variant="secondary"
                size="md"
                disabled={submitting}
                onClick={() => setSummary(null)}
              >
                Cancel
              </Button>
              <button
                type="submit"
                disabled={submitting || summary.debtCents > 0}
                className={cn(
                  buttonVariants({ variant: "primary", size: "md" }),
                  "gap-2 disabled:cursor-not-allowed disabled:opacity-50",
                )}
              >
                <CreditCard size={16} aria-hidden />
                {submitting ? "Redirecting to Pesapal..." : "Proceed to payment"}
              </button>
            </form>
          </div>
        ) : null}
      </Dialog>
    </>
  );
}
