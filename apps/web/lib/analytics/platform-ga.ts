export const DEFAULT_PLATFORM_GA_ID = "G-R0QNFGTEX0";

export function resolvePlatformMeasurementId(raw = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID): string {
  const candidate = (raw || DEFAULT_PLATFORM_GA_ID).trim();
  return /^G-[A-Z0-9]{4,20}$/i.test(candidate) ? candidate : DEFAULT_PLATFORM_GA_ID;
}
