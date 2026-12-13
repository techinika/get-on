export type CreditReasonValidation =
  | { ok: true; reason: string }
  | { ok: false; error: string };

const DEFAULT_MIN = 3;
const DEFAULT_MAX = 500;

/**
 * Validates and normalises a human-readable reason required whenever staff
 * grant free credits, adjust balances, or issue complimentary access.
 */
export function validateCreditGrantReason(
  raw: unknown,
  options?: { min?: number; max?: number },
): CreditReasonValidation {
  const min = options?.min ?? DEFAULT_MIN;
  const max = options?.max ?? DEFAULT_MAX;
  const cleaned = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";

  if (cleaned.length < min || cleaned.length > max) {
    return {
      ok: false,
      error: `Add a reason between ${min} and ${max} characters.`,
    };
  }

  const compact = cleaned.replace(/\s+/g, "");
  const hasLetterOrDigit = /[\p{L}\p{N}]/u.test(compact);
  const distinctChars = new Set(compact.toLowerCase()).size;
  if (!hasLetterOrDigit || distinctChars < 2) {
    return {
      ok: false,
      error: `Describe why these credits are being given (at least ${min} readable characters).`,
    };
  }

  return { ok: true, reason: cleaned };
}
