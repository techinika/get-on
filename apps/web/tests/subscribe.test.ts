import { describe, expect, it } from "vitest";
import {
  SUBSCRIBE_CAMPAIGN_TEMPLATES,
  SUBSCRIBE_DESIGN_OPTIONS,
  SUBSCRIBE_LAYOUT_OPTIONS,
  type SubscriberRecord,
} from "@/lib/subscribe/types";
import {
  compileCampaignHtml,
  inferCsvMapping,
  normalizeSubscribeFieldConfig,
  normalizeSubscribeSubmission,
  parseCsvTable,
  parseMappedCsvSubscribers,
  parseSubscribeSettings,
  parseYouTubeVideoId,
  serializeSubscribersCsv,
} from "@/lib/subscribe/validation";
import {
  createUnsubscribeToken,
  verifyUnsubscribeToken,
} from "@/lib/subscribe/store";
import { blocksFromDraft } from "@/lib/ai/section-schema";
import { structuredTask, structuredTaskForContext } from "@/lib/ai/tasks";

describe("subscribe domain & validation", () => {
  it("enforces at least one field in normalizeSubscribeFieldConfig while supporting single-field modes", () => {
    expect(
      normalizeSubscribeFieldConfig({ showName: false, showEmail: false, showPhone: false }),
    ).toEqual({ showName: false, showEmail: true, showPhone: false });

    expect(
      normalizeSubscribeFieldConfig({ showName: true, showEmail: false, showPhone: false }),
    ).toEqual({ showName: true, showEmail: false, showPhone: false });

    expect(
      normalizeSubscribeFieldConfig({ showName: false, showEmail: false, showPhone: true }),
    ).toEqual({ showName: false, showEmail: false, showPhone: true });
  });

  it("validates single-field and multi-field subscribe submissions cleanly", () => {
    const emailOnly = normalizeSubscribeSubmission(
      { email: "Alice@Example.COM", _b: "/menu" },
      { showName: false, showEmail: true, showPhone: false },
    );
    expect(emailOnly).toEqual({
      ok: true,
      value: {
        name: null,
        email: "alice@example.com",
        phone: null,
        pagePath: "/menu",
      },
    });

    const nameOnly = normalizeSubscribeSubmission(
      { name: "Samira", _b: "/" },
      { showName: true, showEmail: false, showPhone: false },
    );
    expect(nameOnly).toEqual({
      ok: true,
      value: {
        name: "Samira",
        email: null,
        phone: null,
        pagePath: "/",
      },
    });

    const phoneOnly = normalizeSubscribeSubmission(
      { phone: "+254 712 345 678", _b: "/sms" },
      { showName: false, showEmail: false, showPhone: true },
    );
    expect(phoneOnly).toEqual({
      ok: true,
      value: {
        name: null,
        email: null,
        phone: "+254 712 345 678",
        pagePath: "/sms",
      },
    });

    const badEmail = normalizeSubscribeSubmission(
      { name: "Sam", email: "not-an-email" },
      { showName: true, showEmail: true, showPhone: false },
    );
    expect(badEmail).toEqual({ ok: false, reason: "email_invalid" });

    const badPhone = normalizeSubscribeSubmission(
      { phone: "123" },
      { showName: false, showEmail: false, showPhone: true },
    );
    expect(badPhone).toEqual({ ok: false, reason: "phone_invalid" });

    const missingName = normalizeSubscribeSubmission(
      { email: "a@b.co" },
      { showName: true, showEmail: true, showPhone: false },
    );
    expect(missingName).toEqual({ ok: false, reason: "name_required" });
  });

  it("neutralizes CSV formula injection payloads during export", () => {
    const rows: SubscriberRecord[] = [
      {
        id: "1",
        name: "=CMD('calc')",
        email: "ada@example.com",
        phone: "+1-555-0100",
        status: "active",
        sourcePage: "/promo",
        formId: "sub1",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        unsubscribedAt: null,
      },
      {
        id: "2",
        name: "@SUM(A1)",
        email: "+evil@example.com",
        phone: "-1234567",
        status: "unsubscribed",
        sourcePage: "/",
        formId: null,
        createdAt: "2026-01-02T00:00:00.000Z",
        updatedAt: "2026-01-02T00:00:00.000Z",
        unsubscribedAt: "2026-01-02T00:00:00.000Z",
      },
    ];
    const csv = serializeSubscribersCsv(rows);
    expect(csv).toContain("'=CMD('calc')");
    expect(csv).toContain("'@SUM(A1)");
    expect(csv).toContain("'+evil@example.com");
    expect(csv).toContain("'-1234567");
  });

  it("parses CSV files, infers columns, and validates imported subscriber rows", () => {
    const csv = [
      '"Full Name","Email Address","Mobile"',
      '"Ada Lovelace","ADA@EXAMPLE.COM","+44 20 7946 0958"',
      '"Phone Only","","+254 700 111 222"',
      '"Bad Row","not-an-email","123"',
    ].join("\r\n");

    const table = parseCsvTable(csv);
    expect(table).toHaveLength(4);
    const mapping = inferCsvMapping(table[0]!);
    expect(mapping).toEqual({ nameCol: 0, emailCol: 1, phoneCol: 2 });

    const parsed = parseMappedCsvSubscribers(table.slice(1), mapping);
    expect(parsed[0]).toEqual({
      name: "Ada Lovelace",
      email: "ada@example.com",
      phone: "+44 20 7946 0958",
      valid: true,
    });
    expect(parsed[1]).toEqual({
      name: "Phone Only",
      email: null,
      phone: "+254 700 111 222",
      valid: true,
    });
    expect(parsed[2]?.valid).toBe(false);
  });

  it("extracts YouTube video IDs from standard, short, embed, and shorts URLs", () => {
    expect(parseYouTubeVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(parseYouTubeVideoId("https://youtu.be/dQw4w9WgXcQ?t=10")).toBe("dQw4w9WgXcQ");
    expect(parseYouTubeVideoId("https://www.youtube.com/shorts/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(parseYouTubeVideoId("https://www.youtube.com/embed/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(parseYouTubeVideoId("javascript:alert(1)")).toBeNull();
  });

  it("compiles rich campaign HTML safely with images, YouTube thumbnails, and uploaded videos while stripping XSS", () => {
    const raw = `
      <h2>Summer Preview</h2>
      <p>Hello <script>alert(1)</script><strong onclick="steal()">friends</strong></p>
      <img src="/api/media/abc.webp" alt="Studio" onerror="alert(1)" />
      <div data-type="youtube-embed" data-video-id="dQw4w9WgXcQ" data-title="Behind the scenes"></div>
      <div data-type="uploaded-video" data-src="https://cdn.example.com/demo.mp4" data-title="Studio Tour"></div>
      <a href="javascript:alert(2)">Bad link</a>
      <iframe src="https://evil.example"></iframe>
    `;
    const compiled = compileCampaignHtml(raw, {
      appOrigin: "https://app.get-on.tech",
      forEmail: true,
    });

    expect(compiled.html).not.toContain("<script");
    expect(compiled.html).not.toContain("onclick=");
    expect(compiled.html).not.toContain("onerror=");
    expect(compiled.html).not.toContain("javascript:");
    expect(compiled.html).not.toContain("<iframe");
    expect(compiled.html).toContain('src="https://app.get-on.tech/api/media/abc.webp"');
    expect(compiled.html).toContain("https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
    expect(compiled.html).toContain("https://cdn.example.com/demo.mp4");
    expect(compiled.text).toContain("Summer Preview");
    expect(compiled.text).toContain("Studio Tour");
  });

  it("ships 5 valid predefined campaign templates, 5 layouts, and 5 designs", () => {
    expect(SUBSCRIBE_CAMPAIGN_TEMPLATES).toHaveLength(5);
    expect(SUBSCRIBE_LAYOUT_OPTIONS).toHaveLength(5);
    expect(SUBSCRIBE_DESIGN_OPTIONS).toHaveLength(5);
    for (const tpl of SUBSCRIBE_CAMPAIGN_TEMPLATES) {
      expect(tpl.id).toBeTruthy();
      expect(tpl.subject.length).toBeGreaterThan(3);
      expect(tpl.html.length).toBeGreaterThan(30);
    }
  });

  it("signs and verifies unsubscribe tokens while rejecting tampered tokens", () => {
    const token = createUnsubscribeToken("proj-123", "sub-456");
    expect(verifyUnsubscribeToken(token)).toEqual({
      projectId: "proj-123",
      subscriberId: "sub-456",
    });
    expect(verifyUnsubscribeToken(`${token}x`)).toBeNull();
    expect(verifyUnsubscribeToken("invalid")).toBeNull();
  });

  it("gates AI subscribe-form generation strictly behind subscribe plugin status", () => {
    const gatedOut = blocksFromDraft(
      {
        blocks: [
          {
            type: "subscribe-form",
            eyebrow: "Updates",
            heading: "Join our list",
            text: "Monthly highlights",
            items: [],
            subscribeLayout: "split-card",
            subscribeDesign: "dark",
            showName: true,
            showEmail: true,
            showPhone: false,
          },
        ],
      },
      { subscribeEnabled: false },
    );
    expect(gatedOut.ok).toBe(false);

    const baseTask = structuredTask("section.generate");
    expect(structuredTaskForContext(baseTask, { subscribeEnabled: false })).toBe(baseTask);

    const enabledTask = structuredTaskForContext(baseTask, {
      subscribeEnabled: true,
      subscribeDefaults: {
        showName: true,
        showEmail: true,
        showPhone: false,
        defaultLayout: "centered-banner",
        defaultDesign: "accent",
        submitLabel: "Count me in",
        successMessage: "Welcome aboard!",
        fromName: "Kiprop Bakery",
        brandingMode: "text",
        brandLogoUrl: "",
      },
    });
    expect(enabledTask).not.toBe(baseTask);
    if (enabledTask?.kind === "structured") {
      const res = enabledTask.validate({
        blocks: [
          {
            type: "subscribe-form",
            eyebrow: "Updates",
            heading: "Join our list",
            text: "Weekly dispatch",
            items: [],
            subscribeLayout: "centered-banner",
            subscribeDesign: "accent",
            showName: true,
            showEmail: true,
            showPhone: false,
          },
        ],
      });
      expect(res.ok).toBe(true);
      if (res.ok) {
        const blocks = res.data as Array<{ type: string; props: Record<string, unknown> }>;
        expect(blocks[0]?.type).toBe("subscribe-form");
        expect(blocks[0]?.props.layout).toBe("centered-banner");
        expect(blocks[0]?.props.design).toBe("accent");
        expect(blocks[0]?.props.showName).toBe(true);
      }
    }
  });

  it("sanitizes optional fromName, brandingMode, and brandLogoUrl inside parseSubscribeSettings", () => {
    expect(parseSubscribeSettings(null).fromName).toBe("");
    expect(parseSubscribeSettings(null).brandingMode).toBe("text");
    expect(parseSubscribeSettings(null).brandLogoUrl).toBe("");
    expect(
      parseSubscribeSettings({
        fromName: '  Kiprop\r\n"Bakery" <test@evil.com>  ',
      }).fromName,
    ).toBe("Kiprop Bakery test@evil.com");

    expect(
      parseSubscribeSettings({
        brandingMode: "logo",
        brandLogoUrl: "/api/media/logo.png",
      }),
    ).toMatchObject({
      brandingMode: "logo",
      brandLogoUrl: "/api/media/logo.png",
    });

    expect(
      parseSubscribeSettings({
        brandingMode: "invalid-mode",
        brandLogoUrl: "javascript:alert(1)",
      }),
    ).toMatchObject({
      brandingMode: "text",
      brandLogoUrl: "",
    });
  });

  it("emits email-consistent inline typography styles when compiling campaign HTML", () => {
    const compiled = compileCampaignHtml(
      '<h2>Update</h2><p>Hello world</p><ul><li>Item one</li></ul><hr />',
      { forEmail: true },
    );
    expect(compiled.html).toContain('<h2 style="margin:20px 0 10px;');
    expect(compiled.html).toContain('<p style="margin:0 0 12px;">');
    expect(compiled.html).toContain('<ul style="margin:0 0 14px;padding-left:20px;">');
    expect(compiled.html).toContain('<li style="margin:4px 0;">');
    expect(compiled.html).toContain('<hr style="border:0;border-top:1px solid #E8DFD0;margin:18px 0;" />');
  });
});
