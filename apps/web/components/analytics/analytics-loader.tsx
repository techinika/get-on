"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { DEFAULT_PLATFORM_GA_ID, resolvePlatformMeasurementId } from "@/lib/analytics/platform-ga";

export { DEFAULT_PLATFORM_GA_ID, resolvePlatformMeasurementId };

type Gtag = (...args: unknown[]) => void;

/**
 * AnalyticsLoader - tracks client-side route transitions for get-on.tech
 * using Google Analytics without requiring cookie consent on the platform.
 * (End-user websites manage their own analytics and consent separately.)
 */
export function AnalyticsLoader() {
  const measurementId = resolvePlatformMeasurementId();
  const pathname = usePathname();
  const lastTrackedPath = useRef<string | null>(null);

  useEffect(() => {
    if (!measurementId || typeof window === "undefined") return;

    const gtag: Gtag = (...args) => {
      window.dataLayer.push(args);
    };
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag ?? gtag;

    loadAnalyticsScript(measurementId);

    if (lastTrackedPath.current === null) {
      lastTrackedPath.current = pathname;
      if (!window.__gsGaConfigured) {
        window.__gsGaConfigured = true;
        window.gtag("js", new Date());
        window.gtag("config", measurementId, {
          cookie_flags: "SameSite=Lax;Secure",
        });
      }
      return;
    }

    if (lastTrackedPath.current === pathname) return;
    lastTrackedPath.current = pathname;

    const sanitized = sanitizePageLocation(window.location.href);
    window.gtag("event", "page_view", {
      page_location: sanitized.page_location,
      page_referrer: sanitized.page_referrer,
      page_title: document.title,
    });
  }, [measurementId, pathname]);

  return null;
}

function loadAnalyticsScript(measurementId: string) {
  const existing = document.querySelector<HTMLScriptElement>(
    `script[src*="googletagmanager.com/gtag/js?id=${measurementId}"],script[data-get-on-ga="${measurementId}"]`,
  );
  if (existing) return;

  const script = document.createElement("script");
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
  script.crossOrigin = "anonymous";
  script.dataset.getOnGa = measurementId;
  document.head.appendChild(script);
}

/**
 * Sanitize page location for Google Analytics.
 * Removes personal data, keeps only allowed UTM parameters,
 * drops values containing @ or 7+ consecutive digits.
 */
export function sanitizePageLocation(rawUrl: string): {
  page_location: string;
  page_referrer: string;
} {
  const parsedUrl = new URL(rawUrl);
  const origin = parsedUrl.origin;
  const pathname = parsedUrl.pathname;

  const allowedUtm = new Set([
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_content",
    "utm_term",
  ]);

  function allowedUtmParams(params: URLSearchParams): string[] {
    const kept: string[] = [];
    for (const [key, value] of params.entries()) {
      if (
        allowedUtm.has(key) &&
        !value.includes("@") &&
        !/\b\d{7,}\b/.test(value)
      ) {
        kept.push(`${key}=${value}`);
      }
    }
    return kept;
  }

  const referrer = typeof document !== "undefined" ? document.referrer : "";
  let pageReferrer = origin;

  if (referrer && referrer !== origin) {
    try {
      const refUrl = new URL(referrer);
      pageReferrer = refUrl.origin + refUrl.pathname;
      const keptUtm = allowedUtmParams(refUrl.searchParams);
      if (keptUtm.length > 0) {
        pageReferrer += "?" + keptUtm.join("&");
      }
    } catch {
      pageReferrer = origin;
    }
  }

  const existingUtm = allowedUtmParams(parsedUrl.searchParams);
  const pageLocation =
    origin + pathname + (existingUtm.length > 0 ? "?" + existingUtm.join("&") : "");

  return {
    page_location: pageLocation.substring(0, 2000),
    page_referrer: pageReferrer.substring(0, 2000),
  };
}
