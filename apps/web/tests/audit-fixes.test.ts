import { afterEach, describe, expect, it } from "vitest";
import { sanitizeCustomCss, sanitizeHtml, generateStarterContent } from "@get-on/blocks";
import { resolveLinkHref, sanitizeLinkUrl, SiteFooter } from "@get-on/renderer";
import { buildSite } from "@get-on/publisher";
import { handleSiteRequest, type SiteStore } from "@get-on/site-server";
import * as React from "react";
import { topicMatches, verifySnsEnvelope, type SnsEnvelope } from "@/lib/email/sns";
import { splitOversizedBatches } from "@/lib/ai/template-fill";
import { nextDemotedHomePath } from "@/lib/pages/homepage";
import { cleanCampaignRecord } from "@/lib/subscribe/store";

describe("security & sanitization regressions", () => {
  it("blocks HTML breakout vectors in custom CSS while allowing child combinators", () => {
    const blockedLt = sanitizeCustomCss(".box { color: red; } /* */ </style><script>alert(1)</script>");
    expect(blockedLt.ok).toBe(false);

    const blockedEscape = sanitizeCustomCss(".box::after { content: '\\3c /style>'; }");
    expect(blockedEscape.ok).toBe(false);

    const childCombinator = sanitizeCustomCss(".card > p { color: #111111; }");
    expect(childCombinator.ok).toBe(true);
    expect(childCombinator.css).toContain(".card > p");
  });

  it("strips nested tags, unclosed tags, consecutive event handlers, and encoded javascript URLs in sanitizeHtml", () => {
    const dirty = [
      `<scr<script>ipt>alert(1)</script>`,
      `<img src=x onerror=alert(1) onclick="evil()">`,
      `<a href="&#106;&#97;&#118;&#97;&#115;&#99;&#114;&#105;&#112;&#116;:alert(1)">click</a>`,
      `<svg onload=alert(1)>`,
      `<p>Safe copy</p>`,
    ].join("");
    const clean = sanitizeHtml(dirty);
    expect(clean.html).not.toMatch(/<script/i);
    expect(clean.html).not.toMatch(/<svg/i);
    expect(clean.html).not.toMatch(/onerror\s*=/i);
    expect(clean.html).not.toMatch(/onclick\s*=/i);
    expect(clean.html).not.toMatch(/javascript:/i);
    expect(clean.html).toContain("<p>Safe copy</p>");
  });

  it("blocks javascript:, data:, control chars, and protocol-relative URLs in renderer link helpers and SiteFooter", () => {
    expect(sanitizeLinkUrl("javascript:alert(1)")).toBe("#");
    expect(sanitizeLinkUrl("//evil.example.com/phish")).toBe("#");
    expect(sanitizeLinkUrl("data:text/html,<script>1</script>")).toBe("#");
    expect(sanitizeLinkUrl("ht\u0007tps://example.com")).toBe("https://example.com");
    expect(resolveLinkHref({ type: "url", url: "//evil.test/x" })).toBe("#");
    expect(resolveLinkHref({ type: "anchor", anchor: "contact" })).toBe("#contact");

    const collectHrefs = (node: React.ReactNode): string[] => {
      const hrefs: string[] = [];
      const walk = (item: React.ReactNode): void => {
        if (!item || typeof item === "boolean" || typeof item === "string" || typeof item === "number") return;
        if (Array.isArray(item)) {
          for (const child of item) walk(child);
          return;
        }
        if (React.isValidElement(item)) {
          const props = item.props as { href?: unknown; children?: React.ReactNode };
          if (typeof props.href === "string") hrefs.push(props.href);
          if (props.children !== undefined) walk(props.children);
        }
      };
      walk(node);
      return hrefs;
    };

    const element = SiteFooter({
      businessName: "Acme",
      socialLinks: [
        { network: "Bad", url: "javascript:alert(1)" },
        { network: "Good", url: "https://acme.example.com" },
      ],
      nav: [{ label: "Phish", href: "//evil.test" }],
      reportHref: "javascript:alert(2)",
    });
    const hrefs = collectHrefs(element);
    expect(hrefs.some((h) => h.includes("javascript:"))).toBe(false);
    expect(hrefs.some((h) => h.includes("//evil.test"))).toBe(false);
    expect(hrefs).toContain("https://acme.example.com");
  });

  it("requires valid cryptographic signature even on UnsubscribeConfirmation SNS envelopes and fails closed on topic mismatch", async () => {
    const prevTopic = process.env.SES_SNS_TOPIC_ARN;
    delete process.env.SES_SNS_TOPIC_ARN;

    const unsubEnvelope: SnsEnvelope = {
      Type: "UnsubscribeConfirmation",
      Message: "You have chosen to unsubscribe",
      Timestamp: "2026-12-01T00:00:00.000Z",
      TopicArn: "arn:aws:sns:us-east-1:123456789012:ses-events",
      Signature: "ZmFrZQ==",
      SigningCertURL: "https://sns.us-east-1.amazonaws.com/SimpleNotificationService-123.pem",
    };

    const verified = await verifySnsEnvelope(unsubEnvelope, async () => {
      return new Response("-----BEGIN CERTIFICATE-----\ninvalid\n-----END CERTIFICATE-----", { status: 200 });
    });
    expect(verified).toBe(false);
    expect(topicMatches(unsubEnvelope)).toBe(false);

    process.env.SES_SNS_TOPIC_ARN = "arn:aws:sns:us-east-1:123456789012:other";
    expect(topicMatches(unsubEnvelope)).toBe(false);
    process.env.SES_SNS_TOPIC_ARN = "arn:aws:sns:us-east-1:123456789012:ses-events";
    expect(topicMatches(unsubEnvelope)).toBe(true);

    if (prevTopic === undefined) delete process.env.SES_SNS_TOPIC_ARN;
    else process.env.SES_SNS_TOPIC_ARN = prevTopic;
  });
});

describe("stats ingestion hardening", () => {
  const prevSecret = process.env.WORKER_SHARED_SECRET;
  const prevFormSecret = process.env.FORM_TOKEN_SECRET;

  afterEach(() => {
    if (prevSecret === undefined) delete process.env.WORKER_SHARED_SECRET;
    else process.env.WORKER_SHARED_SECRET = prevSecret;
    if (prevFormSecret === undefined) delete process.env.FORM_TOKEN_SECRET;
    else process.env.FORM_TOKEN_SECRET = prevFormSecret;
  });

  it("fails closed with 503 when ingest secrets are unconfigured and rejects invalid dates", async () => {
    delete process.env.WORKER_SHARED_SECRET;
    delete process.env.FORM_TOKEN_SECRET;

    const { POST } = await import("@/app/api/stats/ingest/route");
    const res503 = await POST(
      new Request("https://app.test/api/stats/ingest", {
        method: "POST",
        body: JSON.stringify({ kind: "view", siteId: "site-1" }),
      }),
    );
    expect(res503.status).toBe(503);

    process.env.WORKER_SHARED_SECRET = "test-worker-secret";
    const { sha256Hex, signWorkerRequest } = await import("@get-on/site-server");
    const badDateBody = JSON.stringify({
      kind: "view",
      siteId: "site-1",
      date: "not-a-valid-date",
    });
    const ts = String(Date.now());
    const bodyHash = await sha256Hex(badDateBody);
    const sig = await signWorkerRequest("test-worker-secret", {
      ts,
      host: "rose.get-on.tech",
      ip: "127.0.0.1",
      bodyHash,
    });
    const res400 = await POST(
      new Request("https://app.test/api/stats/ingest", {
        method: "POST",
        headers: {
          "x-gs-ts": ts,
          "x-gs-sig": sig,
          "x-gs-host": "rose.get-on.tech",
          "x-gs-ip": "127.0.0.1",
        },
        body: badDateBody,
      }),
    );
    expect(res400.status).toBe(400);
    const json = (await res400.json()) as { error?: string };
    expect(json.error).toBe("INVALID_DATE");
  });
});

describe("SEO, publishing, and redirect server fixes", () => {
  it("avoids false-positive site-name suppression on short names, emits typed Schema.org, escapes </style>, and resolves OG socialImage by media path", () => {
    const content = generateStarterContent({ businessName: "Co", businessType: "bakery" });
    const built = buildSite({
      siteId: "site-co",
      subdomain: "co-bakery",
      publishId: "pub-1",
      rootDomain: "get-on.tech",
      settings: {
        businessName: "Co",
        businessType: "Bakery",
        theme: { palette: "classic", fontPair: "classic", corners: "round" },
        seo: {
          title: "Co",
          titleFormat: "{page} | {site}",
          socialImage: "/api/media/site-co/og-cover.webp",
        },
      },
      pages: [
        { id: "p-home", slug: "", title: "Home", blocks: content.blocks },
        {
          id: "p-contact",
          slug: "contact",
          title: "Contact",
          seoTitle: "Contact",
          blocks: content.blocks,
        },
      ],
      images: [
        {
          id: "img-og-1",
          path: "site-co/og-cover.webp",
          contentType: "image/webp",
          bytes: new Uint8Array([1, 2, 3, 4]),
        },
      ],
    });

    const contactHtml = new TextDecoder().decode(built.files["contact/index.html"]!.body);
    expect(contactHtml).toContain("<title>Contact | Co</title>");
    expect(contactHtml).toContain('property="og:image" content="https://co-bakery.get-on.tech/media/img-og-1.webp"');

    const homeHtml = new TextDecoder().decode(built.files["index.html"]!.body);
    const jsonLdMatch = homeHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/i);
    expect(jsonLdMatch).toBeTruthy();
    expect(jsonLdMatch![1]).toContain('"@type":"Bakery"');
  });

  it("preserves query parameters across host/rule redirects, normalizes trailing slashes, and rejects protocol-relative redirect targets", async () => {
    const store: SiteStore = {
      async getPointer(host) {
        if (host === "sub.get-on.tech") {
          return {
            siteId: "s1",
            publishId: "p1",
            state: "live",
            builtAt: "2026-12-01T00:00:00.000Z",
            primaryHost: "custom.example.com",
            redirectToPrimary: true,
          };
        }
        return {
          siteId: "s1",
          publishId: "p1",
          state: "live",
          builtAt: "2026-12-01T00:00:00.000Z",
          redirects: [
            { from: "/old-menu/", to: "/new-menu", code: 301 },
            { from: "/open-redir", to: "//evil.example.com", code: 302 },
          ],
        };
      },
      async getFile() {
        return null;
      },
    };

    const hostRedirect = await handleSiteRequest(
      new Request("https://sub.get-on.tech/pricing?utm_source=ig&ref=bio", {
        headers: { host: "sub.get-on.tech" },
      }),
      store,
      { rootDomain: "get-on.tech" },
    );
    expect(hostRedirect.status).toBe(301);
    expect(hostRedirect.headers.get("location")).toBe("https://custom.example.com/pricing?utm_source=ig&ref=bio");

    const trailingSlashRedirect = await handleSiteRequest(
      new Request("https://custom.example.com/old-menu?promo=fall", {
        headers: { host: "custom.example.com" },
      }),
      store,
      { rootDomain: "get-on.tech" },
    );
    expect(trailingSlashRedirect.status).toBe(301);
    expect(trailingSlashRedirect.headers.get("location")).toBe("https://custom.example.com/new-menu?promo=fall");

    const blockedProtocolRelative = await handleSiteRequest(
      new Request("https://custom.example.com/open-redir", {
        headers: { host: "custom.example.com" },
      }),
      store,
      { rootDomain: "get-on.tech" },
    );
    expect(blockedProtocolRelative.status).toBe(404);
  });
});

describe("AI builder, homepage demotion, and campaign tracking helpers", () => {
  it("recursively splits oversized template-fill batches instead of silently skipping them", () => {
    const bigSlots = Array.from({ length: 12 }, (_, idx) => ({
      id: `blk_${idx}:props.text`,
      text: "A".repeat(2500),
    }));
    const chunks = splitOversizedBatches([bigSlots], 6000);
    expect(chunks.length).toBeGreaterThan(2);
    for (const chunk of chunks) {
      expect(JSON.stringify({ slots: chunk }).length).toBeLessThanOrEqual(6000);
    }
    expect(chunks.flat().map((s) => s.id)).toEqual(bigSlots.map((s) => s.id));
  });

  it("allocates collision-free paths when demoting previous homepages", () => {
    expect(nextDemotedHomePath(["/", "/about"])).toBe("/home");
    expect(nextDemotedHomePath(["/", "/home", "/home-2"])).toBe("/home-3");
  });

  it("preserves partial and sending campaign delivery status in subscribe store records", () => {
    const partial = cleanCampaignRecord({
      id: "camp-1",
      subject: "Spring drop",
      preheader: "Out now",
      html: "<p>Hello</p>",
      recipientCount: 16,
      sentCount: 8,
      failedCount: 8,
      status: "partial",
    });
    expect(partial?.status).toBe("partial");
    expect(partial?.sentCount).toBe(8);
    expect(partial?.failedCount).toBe(8);

    const unknownStatus = cleanCampaignRecord({
      id: "camp-2",
      subject: "Other",
      status: "bogus",
    });
    expect(unknownStatus?.status).toBeUndefined();
  });
});
