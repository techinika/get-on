// @vitest-environment jsdom
import * as React from "react";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_PLATFORM_GA_ID,
  AnalyticsLoader,
  resolvePlatformMeasurementId,
  sanitizePageLocation,
} from "@/components/analytics/analytics-loader";

let mockPathname = "/pricing";

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname,
}));

afterEach(() => {
  mockPathname = "/pricing";
  delete window.__gsGaConfigured;
  delete (window as { dataLayer?: unknown[] }).dataLayer;
  delete (window as { gtag?: (...args: unknown[]) => void }).gtag;
  document.head.innerHTML = "";
  document.body.innerHTML = "";
  document.cookie = "";
});

describe("platform Google Analytics loader", () => {
  it("defaults measurement id to G-R0QNFGTEX0 when env var is blank or invalid", () => {
    expect(DEFAULT_PLATFORM_GA_ID).toBe("G-R0QNFGTEX0");
    expect(resolvePlatformMeasurementId("")).toBe("G-R0QNFGTEX0");
    expect(resolvePlatformMeasurementId(undefined)).toBe("G-R0QNFGTEX0");
    expect(resolvePlatformMeasurementId("invalid-id")).toBe("G-R0QNFGTEX0");
    expect(resolvePlatformMeasurementId("G-CUSTOM123")).toBe("G-CUSTOM123");
  });

  it("loads gtag.js for G-R0QNFGTEX0 without requiring cookie consent and tracks route changes", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(React.createElement(AnalyticsLoader));
    });

    const script = document.querySelector<HTMLScriptElement>(
      'script[src*="googletagmanager.com/gtag/js?id=G-R0QNFGTEX0"]',
    );
    expect(script).not.toBeNull();
    expect(window.__gsGaConfigured).toBe(true);
    expect(Array.isArray(window.dataLayer)).toBe(true);

    const calls = window.dataLayer!.map((entry) => Array.from(entry as unknown[]));
    expect(calls.some((args) => args[0] === "config" && args[1] === "G-R0QNFGTEX0")).toBe(true);

    mockPathname = "/templates";
    await act(async () => {
      root.render(React.createElement(AnalyticsLoader));
    });

    const afterNav = window.dataLayer!.map((entry) => Array.from(entry as unknown[]));
    expect(afterNav.some((args) => args[0] === "event" && args[1] === "page_view")).toBe(true);

    await act(async () => {
      root.unmount();
    });
  });

  it("sanitizes page_location and preserves allowed utm params only", () => {
    const result = sanitizePageLocation(
      "https://get-on.tech/pricing?email=test@example.com&phone=12345678&utm_source=google&utm_medium=cpc",
    );
    expect(result.page_location).toBe("https://get-on.tech/pricing?utm_source=google&utm_medium=cpc");
  });
});
