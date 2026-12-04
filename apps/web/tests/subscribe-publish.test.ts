import { describe, expect, it } from "vitest";
import { pageFromBlocks } from "@get-on/blocks";
import { buildSite, assertStyledHtml } from "@get-on/publisher";
import { subscriberCampaignEmail } from "@get-on/email";
import { buildSiteInput } from "@/lib/publishing/build-input";

const project = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Green Door Roasters",
  subdomain: "greendoor",
  settings: {
    contact: { phone: "+254 712 345 678", email: "hello@greendoor.test" },
    businessType: "Cafe",
    about: "Small-batch coffee roasted weekly.",
  },
};

const pageBase = {
  id: "22222222-2222-4222-8222-222222222222",
  title: "Home",
  path: "/",
  position: 0,
  is_homepage: true,
  show_in_menu: true,
  is_hidden: false,
  seo_title: "Green Door Roasters",
  seo_description: "Coffee roasted weekly",
  hide_from_search: false,
};

describe("subscribe plugin publishing & campaign email", () => {
  it("renders subscribe-form layouts/designs, emits collectedForms, and includes subscribe runtime when enabled", () => {
    const v5Page = pageFromBlocks([
      { id: "hero-1", type: "hero", props: { heading: "Green Door Roasters" } },
      {
        id: "sub-1",
        type: "subscribe-form",
        props: {
          eyebrow: "Roast notes",
          heading: "Fresh harvest alerts",
          subheading: "Sign up with your phone or email.",
          layout: "split-card",
          design: "dark",
          showName: true,
          showEmail: false,
          showPhone: true,
          submitLabel: "Notify me",
          successMessage: "You are on the early-roast list!",
        },
      },
    ]);

    const input = buildSiteInput({
      project,
      projectSettings: {
        theme: { palette: "ocean", fontPair: "classic", corners: "round" },
        seo_site_title: "Green Door Roasters",
      },
      pages: [{ ...pageBase, blocks: v5Page }],
      media: [],
      imageBytes: new Map(),
      planId: "starter",
      publishId: "55555555-5555-4555-8555-555555555555",
      rootDomain: "get-on.tech",
      activePlugins: ["subscribe"],
    });

    const built = buildSite(input);
    const html = new TextDecoder().decode(built.files["index.html"]!.body);
    assertStyledHtml(html);

    expect(html).toContain('data-gs-plugins="subscribe"');
    expect(html).toContain('data-gs-kind="subscribe"');
    expect(html).toContain('data-gs-layout="split-card"');
    expect(html).toContain('data-gs-design="dark"');
    expect(html).toContain('name="name"');
    expect(html).toContain('name="phone"');
    expect(html).not.toContain('name="email"');

    expect(built.forms).toHaveLength(1);
    expect(built.forms[0]).toMatchObject({
      kind: "subscribe",
      pagePath: "/",
      showName: true,
      showEmail: false,
      showPhone: true,
    });

    const jsEntry = Object.entries(built.files).find(([k]) => /^assets\/site-[a-f0-9]+\.js$/.test(k));
    expect(jsEntry).toBeTruthy();
    const jsText = new TextDecoder().decode(jsEntry![1].body);
    expect(jsText).toContain('kind==="subscribe"');
  });

  it("suppresses subscribe-form output when subscribe plugin is disabled", () => {
    const v5Page = pageFromBlocks([
      { id: "hero-1", type: "hero", props: { heading: "Green Door Roasters" } },
      {
        id: "sub-2",
        type: "subscribe-form",
        props: {
          heading: "Hidden form",
          showName: false,
          showEmail: true,
          showPhone: false,
        },
      },
    ]);

    const input = buildSiteInput({
      project,
      projectSettings: {
        theme: { palette: "ocean", fontPair: "classic", corners: "round" },
        seo_site_title: "Green Door Roasters",
      },
      pages: [{ ...pageBase, blocks: v5Page }],
      media: [],
      imageBytes: new Map(),
      planId: "free",
      publishId: "66666666-6666-4666-8666-666666666666",
      rootDomain: "get-on.tech",
      activePlugins: [],
    });

    const built = buildSite(input);
    const html = new TextDecoder().decode(built.files["index.html"]!.body);
    expect(html).not.toContain('data-gs-kind="subscribe"');
    expect(html).not.toContain("Hidden form");
    expect(built.forms).toHaveLength(0);
  });

  it("renders subscriberCampaignEmail with preheader, rich body, physical address, and unsubscribe link", () => {
    const rendered = subscriberCampaignEmail({
      businessName: "Green Door Roasters",
      subject: "Fresh Ethiopian lot just landed",
      preheader: "Tasting notes & weekend hours",
      bodyHtml: "<p>Our seasonal harvest is ready.</p>",
      bodyText: "Our seasonal harvest is ready.",
      unsubscribeUrl: "https://app.get-on.tech/api/public/unsubscribe?t=abc.def",
      physicalAddress: "14 Kenyatta Ave, Nairobi",
    });

    expect(rendered.subject).toBe("Fresh Ethiopian lot just landed");
    expect(rendered.html).toContain("Fresh Ethiopian lot just landed");
    expect(rendered.html).toContain("Tasting notes &amp; weekend hours");
    expect(rendered.html).toContain("Our seasonal harvest is ready.");
    expect(rendered.html).toContain("https://app.get-on.tech/api/public/unsubscribe?t=abc.def");
    expect(rendered.html).toContain("14 Kenyatta Ave, Nairobi");
    expect(rendered.text).toContain("Unsubscribe");
  });
});
