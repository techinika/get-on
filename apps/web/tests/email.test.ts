import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EMAIL_CATALOGUE,
  ResendSender,
  button,
  EMAIL_STREAMS,
  describeEmailKind,
  emailLayout,
  findBannedWords,
  formatFromAddress,
  gradeLevel,
  lintEmailCopy,
  marketingCampaignEmail,
  resetTransportCache,
  sanitizeFromName,
  streamForKind,
  subscriberCampaignEmail,
  transportForMessage,
  type EmailMessage,
  type EmailStream,
} from "@get-on/email";

function messageFor(stream: EmailStream): EmailMessage {
  return {
    to: "person@example.com",
    subject: "Hello",
    text: "Hello",
    html: "<p>Hello</p>",
    kind: stream === "marketing" ? "marketing_campaign" : stream === "billing" ? "billing_receipt" : "team_invite",
    stream,
  };
}

describe("email catalogue", () => {
  it("sends billing mail from the billing identity", () => {
    expect(describeEmailKind("billing_receipt").stream).toBe("billing");
    expect(EMAIL_STREAMS.billing.from).toBe("billing@contact.get-on.tech");
    expect(EMAIL_STREAMS.billing.configurationSet).toBe("gs-billing");
  });

  it("sends marketing mail only through the marketing stream and consent", () => {
    expect(describeEmailKind("marketing_campaign")).toMatchObject({
      stream: "marketing",
      requiresMarketingConsent: true,
    });
    expect(EMAIL_STREAMS.marketing.from).toBe("no-reply@contact.get-on.tech");
    expect(EMAIL_STREAMS.marketing.replyTo).toBe("team@get-on.tech");
    expect(EMAIL_STREAMS.marketing.configurationSet).toBe("gs-marketing");
  });

  it("uses the transactional identity for product mail", () => {
    for (const kind of [
      "contact_notification",
      "team_invite",
      "website_suspended",
      "account_welcome",
      "approval_requested",
    ]) {
      expect(describeEmailKind(kind).stream, kind).toBe("transactional");
      expect(EMAIL_STREAMS[describeEmailKind(kind).stream].from).toBe(
        "no-reply@contact.get-on.tech",
      );
    }
  });

  it("falls back to the kind prefix for unknown kinds", () => {
    expect(streamForKind("billing_something_new")).toBe("billing");
    expect(streamForKind("campaign_something_new")).toBe("marketing");
    expect(streamForKind("something_new")).toBe("transactional");
  });

  it("gives every catalogue entry a matching kind and stream", () => {
    for (const [key, value] of Object.entries(EMAIL_CATALOGUE)) {
      expect(value.kind, key).toBe(key);
      expect(["transactional", "billing", "marketing"]).toContain(value.stream);
    }
  });
});

describe("email transport routing", () => {
  beforeEach(() => {
    delete process.env.EMAIL_PROVIDER;
    delete process.env.EMAIL_TRANSPORT;
    delete process.env.WORKER_SHARED_SECRET;
    delete process.env.AI_WORKER_URL;
    delete process.env.API_ORIGIN;
    delete process.env.APP_ORIGIN;
    delete process.env.NEXT_PUBLIC_SITE_URL;
    resetTransportCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.RESEND_API_KEY;
    delete process.env.WORKER_SHARED_SECRET;
    delete process.env.AI_WORKER_URL;
    delete process.env.API_ORIGIN;
    delete process.env.APP_ORIGIN;
    delete process.env.NEXT_PUBLIC_SITE_URL;
    resetTransportCache();
  });

  it("sends one-person mail through Resend and campaigns through SES when worker is unconfigured", () => {
    expect(transportForMessage(messageFor("transactional"))).toBe("resend");
    expect(transportForMessage(messageFor("billing"))).toBe("resend");
    expect(transportForMessage(messageFor("marketing"))).toBe("ses");
  });

  it("routes all mail through Cloudflare api-worker when worker credentials are configured", () => {
    process.env.AI_WORKER_URL = "https://api.get-on.tech";
    process.env.WORKER_SHARED_SECRET = "worker-secret";
    expect(transportForMessage(messageFor("transactional"))).toBe("worker");
    expect(transportForMessage(messageFor("billing"))).toBe("worker");
    expect(transportForMessage(messageFor("marketing"))).toBe("worker");
  });

  it("honours an explicit provider override", () => {
    process.env.EMAIL_PROVIDER = "ses";
    resetTransportCache();
    expect(transportForMessage(messageFor("transactional"))).toBe("ses");
  });

  it("uses the mail.get-on.tech domain for Resend senders", () => {
    expect(EMAIL_STREAMS.transactional.resendFrom).toBe("no-reply@mail.get-on.tech");
    expect(EMAIL_STREAMS.billing.resendFrom).toBe("billing@mail.get-on.tech");
  });

  it("posts the right payload to the Resend API", async () => {
    process.env.RESEND_API_KEY = "re_test";
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ id: "re_123" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await new ResendSender({ baseUrl: "https://api.resend.test" }).send(
      messageFor("transactional"),
    );

    expect(result.id).toBe("re_123");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.test/emails");
    expect(init.headers).toMatchObject({ Authorization: "Bearer re_test" });
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body.from).toContain("no-reply@mail.get-on.tech");
    expect(body.reply_to).toBe("team@get-on.tech");
    expect(body.tags).toEqual([
      { name: "kind", value: "team_invite" },
      { name: "stream", value: "transactional" },
    ]);
  });

  it("marks Resend rate limits as retryable", async () => {
    process.env.RESEND_API_KEY = "re_test";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ message: "Too many requests" }), { status: 429 }),
      ),
    );

    await expect(
      new ResendSender({ baseUrl: "https://api.resend.test" }).send(messageFor("transactional")),
    ).rejects.toMatchObject({ name: "TooManyRequestsException", statusCode: 429 });
  });
});

describe("email copy rules", () => {
  it("finds banned hype words", () => {
    expect(findBannedWords("Leverage our seamless platform")).toEqual([
      "leverage",
      "seamless",
    ]);
  });

  it("flags a long subject, a long sentence and a placeholder", () => {
    const issues = lintEmailCopy({
      subject: "A".repeat(61),
      preheader: "Hi {{first_name}}, here is a short summary of what changed.",
      body: `Hi {{first_name}}, ${"word ".repeat(25)}.`,
    });
    const codes = issues.map((issue) => issue.code);
    expect(codes).toContain("SUBJECT_TOO_LONG");
    expect(codes).toContain("SENTENCE_TOO_LONG");
    expect(codes).toContain("PLACEHOLDER");
  });

  it("keeps simple copy at a low grade", () => {
    expect(gradeLevel("We saved your changes. You can publish now.")).toBeLessThanOrEqual(8);
  });
});

describe("email layout", () => {
  const html = emailLayout({
    title: "Your receipt",
    preheader: "Here is what you paid and what happens next.",
    body: `<p>Hello.</p>${button("https://get-on.tech", "Open Get-On")}`,
  });

  it("uses the approved colours and a 600px card", () => {
    expect(html).toContain("#F4F1EA");
    expect(html).toContain("#FFFFFF");
    expect(html).toContain("#E8DFD0");
    expect(html).toContain("#0B6B4F");
    expect(html).toContain("max-width:600px");
  });

  it("uses a hosted PNG logo, never inline SVG", () => {
    expect(html).toContain("<img");
    expect(html).toContain("/brand/logo.png");
    expect(html).not.toContain("<svg");
  });
});

describe("marketing campaign email", () => {
  const rendered = marketingCampaignEmail({
    subject: "What is new at Get-On",
    preheader: "A short summary of the changes we made this month.",
    content: {
      heading: "A calmer website",
      intro: "We made a few small changes.",
      blocks: [
        { type: "paragraph", text: "Your pages load faster." },
        { type: "button", label: "Open Get-On", url: "https://get-on.tech" },
        { type: "paragraph", text: "<script>alert(1)</script>" },
        { type: "button", label: "Bad link", url: "javascript:alert(1)" },
      ],
    },
    unsubscribeUrl: "https://get-on.tech/email/unsubscribe?token=abc",
    physicalAddress: "Get-On, Nairobi",
  });

  it("escapes plain content and drops unsafe links", () => {
    expect(rendered.html).not.toContain("<script>");
    expect(rendered.html).toContain("&lt;script&gt;");
    expect(rendered.html).not.toContain("javascript:");
    expect(rendered.text).toContain("Your pages load faster.");
  });

  it("always includes the unsubscribe link and address", () => {
    expect(rendered.html).toContain("/email/unsubscribe?token=abc");
    expect(rendered.html).toContain("Nairobi");
    expect(rendered.text).toContain("Turn off marketing email");
  });
});

describe("ApiWorkerSender", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("signs and delivers email requests through the Cloudflare api-worker", async () => {
    const { ApiWorkerSender } = await import("@get-on/email");
    const { sha256Hex, verifyWorkerRequest } = await import("@get-on/site-server");
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ id: "worker_email_1" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const sender = new ApiWorkerSender({
      workerUrl: "https://api.get-on.tech",
      sharedSecret: "worker-secret-123",
    });
    const res = await sender.send(messageFor("transactional"));
    expect(res.id).toBe("worker_email_1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.get-on.tech/email/send");
    const headers = init.headers as Record<string, string>;
    expect(headers["x-gs-host"]).toBe("api.get-on.tech");
    expect(headers["x-gs-sig"]).toMatch(/^[a-f0-9]{64}$/);
    const verified = await verifyWorkerRequest("worker-secret-123", {
      ts: headers["x-gs-ts"]!,
      host: headers["x-gs-host"]!,
      ip: headers["x-gs-ip"] ?? "",
      bodyHash: await sha256Hex(String(init.body ?? "")),
      sig: headers["x-gs-sig"]!,
    });
    expect(verified).toBe(true);
  });

  it("formats and sanitizes fromName for Resend and ApiWorker without allowing header injection", async () => {
    expect(sanitizeFromName("  Acme\r\nBcc: evil@attacker.test <script> \"Co\"  ")).toBe(
      "Acme Bcc: evil@attacker.test script Co",
    );
    expect(formatFromAddress("no-reply@mail.get-on.tech", "")).toBe("no-reply@mail.get-on.tech");
    expect(formatFromAddress("no-reply@mail.get-on.tech", "Kiprop Bakery")).toBe(
      "Kiprop Bakery <no-reply@mail.get-on.tech>",
    );
    expect(formatFromAddress("no-reply@mail.get-on.tech", "Kiprop, Co.")).toBe(
      '"Kiprop, Co." <no-reply@mail.get-on.tech>',
    );

    process.env.RESEND_API_KEY = "re_test";
    const resendFetch = vi.fn(async () =>
      new Response(JSON.stringify({ id: "re_from_1" }), { status: 200 }),
    );
    vi.stubGlobal("fetch", resendFetch);
    await new ResendSender({ baseUrl: "https://api.resend.test" }).send({
      ...messageFor("marketing"),
      kind: "subscriber_campaign",
      fromName: "Kiprop\r\nBakery",
    });
    const [, resendInit] = resendFetch.mock.calls[0] as unknown as [string, RequestInit];
    const resendBody = JSON.parse(String(resendInit.body ?? "")) as Record<string, unknown>;
    expect(resendBody.from).toBe("Kiprop Bakery <no-reply@mail.get-on.tech>");

    const { ApiWorkerSender } = await import("@get-on/email");
    const workerFetch = vi.fn(async () =>
      new Response(JSON.stringify({ id: "worker_from_1" }), { status: 200 }),
    );
    vi.stubGlobal("fetch", workerFetch);
    await new ApiWorkerSender({
      workerUrl: "https://api.get-on.tech",
      sharedSecret: "worker-secret-123",
    }).send({
      ...messageFor("marketing"),
      kind: "subscriber_campaign",
      fromName: "Kiprop Bakery",
    });
    const [, workerInit] = workerFetch.mock.calls[0] as unknown as [string, RequestInit];
    const workerBody = JSON.parse(String(workerInit.body ?? "")) as Record<string, unknown>;
    expect(workerBody.fromName).toBe("Kiprop Bakery");
  });

  it("renders the business brand name header in subscriberCampaignEmail instead of the Get-On logo", () => {
    const email = subscriberCampaignEmail({
      businessName: "Kiprop Bakery",
      subject: "Fresh loaves today",
      preheader: "Warm sourdough out now.",
      bodyHtml: "<p>Come visit us before 5 PM.</p>",
      bodyText: "Come visit us before 5 PM.",
      unsubscribeUrl: "https://get-on.tech/api/public/unsubscribe?t=abc",
    });
    expect(email.html).toContain("Kiprop Bakery");
    expect(email.html).not.toContain("/brand/logo.png");
  });

  it("supports custom logo branding, unbranded emails, and rejects unsafe logo URLs", () => {
    const withLogo = subscriberCampaignEmail({
      businessName: "Kiprop Bakery",
      subject: "Logo edition",
      bodyHtml: "<p>Fresh croissants.</p>",
      bodyText: "Fresh croissants.",
      brandingMode: "logo",
      brandLogoUrl: "https://cdn.example.com/kiprop-logo.png",
      unsubscribeUrl: "https://get-on.tech/api/public/unsubscribe?t=abc",
    });
    expect(withLogo.html).toContain('src="https://cdn.example.com/kiprop-logo.png"');
    expect(withLogo.html).toContain("Sent by Kiprop Bakery.");

    const unsafeLogo = subscriberCampaignEmail({
      businessName: "Kiprop Bakery",
      subject: "Logo check",
      bodyHtml: "<p>Test.</p>",
      bodyText: "Test.",
      brandingMode: "logo",
      brandLogoUrl: "javascript:alert(1)",
      unsubscribeUrl: "https://get-on.tech/api/public/unsubscribe?t=abc",
    });
    expect(unsafeLogo.html).not.toContain("javascript:");
    expect(unsafeLogo.html).toContain("Kiprop Bakery");

    const unbranded = subscriberCampaignEmail({
      businessName: "Kiprop Bakery",
      subject: "Plain note",
      bodyHtml: "<p>Quick reminder for tomorrow.</p>",
      bodyText: "Quick reminder for tomorrow.",
      brandingMode: "none",
      brandLogoUrl: "https://cdn.example.com/kiprop-logo.png",
      physicalAddress: "14 Kenyatta Ave, Nairobi",
      unsubscribeUrl: "https://get-on.tech/api/public/unsubscribe?t=abc",
    });
    expect(unbranded.html).not.toContain("Kiprop Bakery");
    expect(unbranded.html).not.toContain("kiprop-logo.png");
    expect(unbranded.html).not.toContain("/brand/logo.png");
    expect(unbranded.html).not.toContain("Sent by");
    expect(unbranded.html).toContain("14 Kenyatta Ave, Nairobi");
    expect(unbranded.html).toContain("Unsubscribe");
  });
});
