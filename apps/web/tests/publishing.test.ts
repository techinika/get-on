import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { BuiltFile } from "@get-on/publisher";
import { readPublishConfig } from "@/lib/publishing/config";
import {
  buildSiteInput,
  buildSnapshot,
  decodeDataUrl,
  parseTheme,
  usedImageIds,
} from "@/lib/publishing/build-input";
import {
  pauseFromSettings,
  redirectsFromRows,
} from "@/lib/publishing/live-pointer";
import { createPublishStore } from "@/lib/publishing/store";
import { displayAddress, siteStateOf } from "@/lib/publishing/status";

const dirs: string[] = [];

function env(values: Record<string, string>): NodeJS.ProcessEnv {
  return values as unknown as NodeJS.ProcessEnv;
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const project = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Rose Bakery",
  subdomain: "rosebakery",
  settings: {
    contact: { phone: "+27 82 123 4567", email: "hello@example.com" },
    businessType: "Restaurant or cafe",
    about: "Fresh bread every day.",
    logoData: "data:image/png;base64,iVBORw0KGgo=",
  },
};

const page = {
  id: "22222222-2222-4222-8222-222222222222",
  title: "Home",
  path: "/",
  position: 0,
  is_homepage: true,
  blocks: [{ id: "block-one", type: "image", props: { imageId: "33333333-3333-4333-8333-333333333333" } }],
  show_in_menu: true,
  is_hidden: false,
  seo_title: "Rose Bakery",
  seo_description: "Fresh bread every day",
  hide_from_search: false,
};

describe("publishing config", () => {
  it("falls back to the local store without Cloudflare credentials", () => {
    const config = readPublishConfig(env({ ROOT_DOMAIN: "example.test" }));
    expect(config.kind).toBe("local");
    expect(config.rootDomain).toBe("example.test");
  });

  it("uses Cloudflare when every credential is present", () => {
    const config = readPublishConfig(
      env({
        CLOUDFLARE_ACCOUNT_ID: "account",
        CLOUDFLARE_API_TOKEN: "token",
        CLOUDFLARE_KV_NAMESPACE_ID: "namespace",
        CLOUDFLARE_R2_BUCKET: "bucket",
      }),
    );
    expect(config.kind).toBe("cloudflare");
  });

  it("lets PUBLISH_STORE force local even when credentials exist", () => {
    const config = readPublishConfig(
      env({
        PUBLISH_STORE: "local",
        CLOUDFLARE_ACCOUNT_ID: "account",
        CLOUDFLARE_API_TOKEN: "token",
        CLOUDFLARE_KV_NAMESPACE_ID: "namespace",
        CLOUDFLARE_R2_BUCKET: "bucket",
      }),
    );
    expect(config.kind).toBe("local");
  });
});

describe("site input", () => {
  it("keeps a known theme and preserves dark mode", () => {
    expect(
      parseTheme({ palette: "ocean", fontPair: "classic", corners: "round", colorMode: "dark" }),
    ).toEqual({ palette: "ocean", fontPair: "classic", corners: "round", colorMode: "dark" });
  });

  it("falls back to the default theme", () => {
    expect(parseTheme({ palette: "neon" })).toEqual({
      palette: "fresh-green",
      fontPair: "friendly",
      corners: "soft",
      colorMode: "light",
    });
  });

  it("reads a logo data URL and rejects other data", () => {
    expect(decodeDataUrl("data:image/png;base64,iVBORw0KGgo=")?.contentType).toBe("image/png");
    expect(decodeDataUrl("data:text/html;base64,aGk=")).toBeNull();
    expect(decodeDataUrl("not a data url")).toBeNull();
  });

  it("finds every kind of image used by blocks", () => {
    expect([...usedImageIds([page])]).toEqual(["33333333-3333-4333-8333-333333333333"]);
    expect([
      ...usedImageIds([
        {
          ...page,
          blocks: [
            { id: "team", type: "team", props: { items: [{ photoId: "team-photo" }] } },
            {
              id: "pair",
              type: "before-after",
              props: { items: [{ beforeId: "before", afterId: "after" }] },
            },
          ],
        },
      ]),
    ]).toEqual(["team-photo", "before", "after"]);
  });

  it("maps database rows to the builder input", () => {
    const imageBytes = new Map([
      ["33333333-3333-4333-8333-333333333333", new Uint8Array([1, 2, 3])],
    ]);
    const input = buildSiteInput({
      project,
      projectSettings: {
        theme: { palette: "berry", fontPair: "warm", corners: "sharp" },
        seo_site_title: "Rose Bakery",
        seo_description: "Bread and pastries",
        search_indexing: false,
      },
      pages: [page],
      media: [
        {
          id: "33333333-3333-4333-8333-333333333333",
          path: "project/picture.webp",
          alt: "Bread",
          width: 1024,
          height: 768,
          mime: "image/webp",
        },
      ],
      imageBytes,
      planId: "free",
      publishId: "44444444-4444-4444-8444-444444444444",
      rootDomain: "example.test",
      builtAt: new Date("2026-10-22T10:00:00Z"),
    });

    expect(input.siteId).toBe(project.id);
    expect(input.settings.businessName).toBe("Rose Bakery");
    expect(input.settings.theme.palette).toBe("berry");
    expect(input.settings.phone).toBe("+27 82 123 4567");
    expect(input.settings.logo?.contentType).toBe("image/png");
    expect(input.settings.seo).toEqual({
      title: "Rose Bakery",
      description: "Bread and pastries",
      allowIndexing: false,
    });
    expect(input.pages[0]).toMatchObject({
      slug: "",
      title: "Home",
      noindex: true,
      hidden: false,
    });
    expect(input.images?.[0]?.bytes).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("writes a snapshot with the pages and settings", () => {
    const snapshot = buildSnapshot(project, { seo_site_title: "Rose Bakery" }, [page]);
    expect(snapshot.project).toEqual({ name: "Rose Bakery", subdomain: "rosebakery" });
    expect((snapshot.pages as unknown[]).length).toBe(1);
  });
});

describe("live pointer settings", () => {
  it("reads a pause message from the saved settings", () => {
    expect(
      pauseFromSettings({
        enabled: true,
        title: "Back soon",
        text: "We are making bread.",
        since: "2026-10-24T10:00:00.000Z",
      }),
    ).toEqual({
      title: "Back soon",
      text: "We are making bread.",
      since: "2026-10-24T10:00:00.000Z",
    });
    expect(pauseFromSettings({ enabled: false })).toBeNull();
  });

  it("cleans moved pages before they reach the live pointer", () => {
    expect(
      redirectsFromRows([
        { from_path: "/Old-Menu/", to_value: "/menu", code: 301 },
        { from_path: "/bad", to_value: "javascript:alert(1)", code: 301 },
      ]),
    ).toEqual([{ from: "/old-menu", to: "/menu", code: 301 }]);
  });
});

describe("local publish store", () => {
  it("writes a version, verifies the home page and flips the pointer", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "get-on-publish-"));
    dirs.push(dir);
    const config = readPublishConfig(env({ PUBLISH_STORE: "local", LOCAL_SITES_DIR: dir }));
    const store = createPublishStore(config);
    const html = new TextEncoder().encode(
      '<!doctype html><html><head><style data-gs="1">.gs-root{--s-primary:#0B6B4F}.gs-header{}.gs-section{}.gs-btn{}</style></head><body><h1>Hello</h1></body></html>',
    );

    const files: Record<string, BuiltFile> = {
      "index.html": {
        body: html,
        contentType: "text/html; charset=utf-8",
        size: html.byteLength,
      },
    };
    const shared: Record<string, BuiltFile> = {
      "fonts/figtree-400-abc.woff2": {
        body: new Uint8Array([1, 2]),
        contentType: "font/woff2",
        size: 2,
      },
    };

    await store.writeShared(shared);
    await store.writeVersion("site-1", "publish-1", files);
    await store.writePointer("rosebakery.example.test", {
      siteId: "site-1",
      publishId: "publish-1",
      state: "live",
      builtAt: "2026-10-22T10:00:00.000Z",
      plan: "free",
    });

    const stored = await readFile(path.join(dir, "sites", "site-1", "v", "publish-1", "index.html"));
    expect(Buffer.from(stored).equals(Buffer.from(html))).toBe(true);
    const pointer = JSON.parse(
      await readFile(path.join(dir, "pointers", "rosebakery.example.test.json"), "utf8"),
    );
    expect(pointer.publishId).toBe("publish-1");
    const sharedFile = await readFile(path.join(dir, "_shared", "fonts", "figtree-400-abc.woff2"));
    expect(Buffer.from(sharedFile).equals(Buffer.from([1, 2]))).toBe(true);
  });

  it("refuses to upload a page without marked styles", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "get-on-publish-"));
    dirs.push(dir);
    const config = readPublishConfig(env({ PUBLISH_STORE: "local", LOCAL_SITES_DIR: dir }));
    const store = createPublishStore(config);
    const html = new TextEncoder().encode("<!doctype html><h1>Hello</h1>");
    const files: Record<string, BuiltFile> = {
      "index.html": {
        body: html,
        contentType: "text/html; charset=utf-8",
        size: html.byteLength,
      },
    };

    await expect(
      store.writeVersion("site-1", "publish-1", files),
    ).rejects.toThrow("UPLOAD_VERIFY_FAILED");
  });
});

describe("site status", () => {
  it("uses one status for every screen", () => {
    expect(
      siteStateOf({
        published: false,
        hasLiveVersion: false,
        hasChanges: true,
        reviewState: "none",
        suspendedAt: null,
      }),
    ).toBe("draft");
    expect(
      siteStateOf({
        published: true,
        hasLiveVersion: true,
        hasChanges: false,
        reviewState: "none",
        suspendedAt: null,
      }),
    ).toBe("live");
    expect(
      siteStateOf({
        published: true,
        hasLiveVersion: true,
        hasChanges: true,
        reviewState: "none",
        suspendedAt: null,
      }),
    ).toBe("changes");
    expect(
      siteStateOf({
        published: false,
        hasLiveVersion: true,
        hasChanges: false,
        reviewState: "none",
        suspendedAt: null,
      }),
    ).toBe("offline");
    expect(
      siteStateOf({
        published: true,
        hasLiveVersion: true,
        hasChanges: false,
        reviewState: "pending",
        suspendedAt: null,
      }),
    ).toBe("review");
    expect(
      siteStateOf({
        published: true,
        hasLiveVersion: true,
        hasChanges: false,
        reviewState: "none",
        suspendedAt: "2026-10-22T10:00:00.000Z",
      }),
    ).toBe("suspended");
  });

  it("shows an address without the http prefix", () => {
    expect(displayAddress("https://rosebakery.get-on.tech/")).toBe(
      "rosebakery.get-on.tech",
    );
    expect(displayAddress("http://rosebakery.localhost:8787")).toBe(
      "rosebakery.localhost:8787",
    );
  });
});

describe("publisher v5 & plugin runtime", () => {
  it("builds v5 pages, normalizes form ids, emits external CSP-safe plugin JS, and strips scripts cleanly on portable export", async () => {
    const { buildSite, assertStyledHtml } = await import("@get-on/publisher");
    const { pageFromBlocks } = await import("@get-on/blocks");
    const { makeWebsiteFilesPortable } = await import("@/lib/site-package/content");

    const v5Page = pageFromBlocks([
      { id: "hero-01", type: "hero", props: { heading: "Rose Bakery", subheading: "Fresh bread" } },
      {
        id: "cnt",
        type: "contact-form",
        props: { heading: "Write to us", showName: true, showPhone: true, phoneRequired: false },
      },
    ]);
    v5Page.root.children![0]!.styles = { base: { color: "{text}" } };

    const input = buildSiteInput({
      project,
      projectSettings: {
        theme: { palette: "ocean", fontPair: "classic", corners: "round" },
        seo_site_title: "Rose Bakery",
        seo_description: "Bread and pastries",
      },
      pages: [{ ...page, blocks: v5Page }],
      media: [],
      imageBytes: new Map(),
      planId: "starter",
      publishId: "55555555-5555-4555-8555-555555555555",
      rootDomain: "get-on.tech",
      activePlugins: ["contact"],
    });

    expect(input.activePlugins).toEqual(["contact"]);
    const built = buildSite(input);
    const html = new TextDecoder().decode(built.files["index.html"]!.body);
    assertStyledHtml(html);
    expect(html).toContain("Rose Bakery");
    expect(html).toContain('data-gs-plugins="contact"');
    expect(html).toMatch(/<script src="\/assets\/site-[a-f0-9]+\.js" defer><\/script>/);
    const nonJsonLdScriptMatches = Array.from(
      html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi),
    ).filter((m) => !/type=["']application\/ld\+json["']/i.test(m[1] ?? ""));
    expect(nonJsonLdScriptMatches.every((m) => m[2]!.trim() === "")).toBe(true);
    expect(built.forms).toHaveLength(1);
    expect(built.forms[0]).toMatchObject({
      pagePath: "/",
      showName: true,
      showPhone: true,
      phoneRequired: false,
    });
    expect(built.forms[0]!.id).toMatch(/^[A-Za-z0-9_-]{6,32}$/);
    expect(html).toContain(`action="/_forms/${built.forms[0]!.id}"`);

    const jsEntry = Object.entries(built.files).find(([k]) => /^assets\/site-[a-f0-9]+\.js$/.test(k));
    expect(jsEntry).toBeTruthy();
    expect(jsEntry![1].contentType).toBe("text/javascript; charset=utf-8");
    const jsText = new TextDecoder().decode(jsEntry![1].body);
    expect(jsText).toContain("GetOnPlugins");
    expect(jsText).toContain("/_forms/");
    expect(jsText).not.toContain("eval(");
    expect(jsText).not.toContain("innerHTML");

    const rawBytes: Record<string, Uint8Array> = {};
    for (const [k, f] of Object.entries(built.files)) rawBytes[k] = f.body;
    const portable = makeWebsiteFilesPortable(rawBytes, "hello@example.com");
    const portableHtml = new TextDecoder().decode(portable.files["index.html"]!);
    expect(portableHtml).not.toMatch(/<script\b/i);
    expect(portable.files[jsEntry![0]]).toBeUndefined();
    expect(portableHtml).toContain("mailto:hello@example.com");
  });

  it("isolates third-party plugins into opaque-origin sandbox iframes and strips unsafe code/markup", async () => {
    const { buildSite, assertStyledHtml } = await import("@get-on/publisher");
    const { normalizeThirdPartyPlugins, sandboxAttributesForPermissions, sanitizePluginConfig } =
      await import("@get-on/plugins");
    const { makeWebsiteFilesPortable } = await import("@/lib/site-package/content");

    const cleanConfig = sanitizePluginConfig(
      JSON.parse('{"theme":"warm","__proto__":{"polluted":true},"constructor":"bad","limit":10}'),
    );
    expect(cleanConfig).toEqual({ theme: "warm", limit: 10 });
    expect(Object.prototype.hasOwnProperty.call(cleanConfig, "__proto__")).toBe(false);
    expect(sandboxAttributesForPermissions()).toBe("allow-scripts");
    expect(sandboxAttributesForPermissions({ allowForms: true, allowPopups: true })).toBe(
      "allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox",
    );
    expect(sandboxAttributesForPermissions({ allowNetwork: true, allowNavigate: true })).not.toContain(
      "allow-same-origin",
    );
    expect(sandboxAttributesForPermissions({ allowNetwork: true, allowNavigate: true })).not.toContain(
      "allow-top-navigation",
    );

    const normalized = normalizeThirdPartyPlugins([
      {
        id: "Chat Widget!",
        name: "Live Chat",
        script: 'GetOnPlugin.onReady(function(ctx){ if(ctx.config.greeting){ ctx.resize(320); } });',
        html: '<div id="box" onclick="alert(1)">Hello</div><script>alert(2)</script><iframe src="https://evil.test"></iframe>',
        css: '@import url("https://evil.test/x.css"); </style><script>alert(3)</script> #box{color:#111;}',
        config: { greeting: "Hi there" },
        placement: "inline",
        defaultHeight: 260,
        permissions: { allowNetwork: false, allowResize: true },
      },
      {
        id: "ticker",
        name: "Weather Ticker",
        script: 'GetOnPlugin.onReady(function(){ GetOnPlugin.navigate("https://example.com"); });',
        placement: "floating",
        permissions: { allowNetwork: true, allowNavigate: true },
      },
      {
        id: "disabled-plugin",
        script: "console.log('should not build');",
        enabled: false,
      },
    ]);
    expect(normalized).toHaveLength(2);
    expect(normalized[0]!.id).toBe("chatwidget");
    expect(normalized[1]!.id).toBe("ticker");

    const input = buildSiteInput({
      project: {
        ...project,
        settings: {
          ...project.settings,
          thirdPartyPlugins: normalized,
        },
      },
      projectSettings: {
        theme: { palette: "fresh-green", fontPair: "friendly", corners: "soft" },
        seo_site_title: "Rose Bakery",
      },
      pages: [
        {
          ...page,
          blocks: [
            { id: "hero-1", type: "hero", props: { heading: "Rose Bakery" } },
            {
              id: "plug-1",
              type: "plugin",
              props: {
                pluginId: normalized[0]!.id,
                title: "Chat Support",
                height: 300,
                config: { greeting: "Welcome!" },
              },
            },
          ],
        },
      ],
      media: [],
      imageBytes: new Map(),
      planId: "starter",
      publishId: "66666666-6666-4666-8666-666666666666",
      rootDomain: "get-on.tech",
    });

    const built = buildSite(input);
    const indexHtml = new TextDecoder().decode(built.files["index.html"]!.body);
    assertStyledHtml(indexHtml);

    // Host page never contains raw plugin JS, only sandboxed iframes without allow-same-origin.
    expect(indexHtml).not.toContain("GetOnPlugin.onReady");
    expect(indexHtml).toContain('data-gs-plugin-frame="1"');
    expect(indexHtml).toContain(`src="/_plugins/${normalized[0]!.id}/index.html#`);
    expect(indexHtml).toContain('src="/_plugins/ticker/net.html#');
    expect(indexHtml).toContain('sandbox="allow-scripts"');
    expect(indexHtml).toContain('referrerpolicy="no-referrer"');
    expect(indexHtml).not.toContain("allow-same-origin");
    expect(indexHtml).not.toContain("allow-top-navigation");

    // Disabled plugin is omitted completely.
    expect(
      Object.keys(built.files).some((key) => key.includes("disabled-plugin")),
    ).toBe(false);

    // Sandbox HTML strips inline <script>, <iframe>, onclick handlers, and CSS escapes/@import.
    const chatSandboxHtml = new TextDecoder().decode(
      built.files[`_plugins/${normalized[0]!.id}/index.html`]!.body,
    );
    expect(chatSandboxHtml).toContain('<div id="box">Hello</div>');
    expect(chatSandboxHtml).not.toContain("onclick=");
    expect(chatSandboxHtml).not.toContain("<script>alert");
    expect(chatSandboxHtml).not.toContain("<iframe");
    expect(chatSandboxHtml).not.toContain("@import");
    expect(chatSandboxHtml).not.toContain("</style><script>");
    expect(chatSandboxHtml).toMatch(
      new RegExp(`<script src="/_plugins/${normalized[0]!.id}/plugin-[a-f0-9]+\\.js" defer></script>`),
    );

    // Plugin JS lives in its own immutable _plugins/ asset wrapped with GetOnPlugin SDK.
    const chatJsKey = Object.keys(built.files).find((k) =>
      k.startsWith(`_plugins/${normalized[0]!.id}/plugin-`) && k.endsWith(".js"),
    );
    expect(chatJsKey).toBeTruthy();
    expect(built.files[chatJsKey!]!.contentType).toBe("text/javascript; charset=utf-8");
    const chatJs = new TextDecoder().decode(built.files[chatJsKey!]!.body);
    expect(chatJs).toContain("window.GetOnPlugin=sdk");
    expect(chatJs).toContain("ctx.resize(320)");

    // Host runtime script validates opaque origin, ev.source, channel token, and protocol.
    const hostJsKey = Object.keys(built.files).find((k) => /^assets\/site-[a-f0-9]+\.js$/.test(k));
    const hostJs = new TextDecoder().decode(built.files[hostJsKey!]!.body);
    expect(hostJs).toContain('ev.origin!=="null"');
    expect(hostJs).toContain("ev.source!==rec.frame.contentWindow");
    expect(hostJs).toContain("d.token!==rec.token");
    expect(hostJs).toContain('parsed.protocol!=="https:"&&parsed.protocol!=="http:"');
    expect(hostJs).not.toContain("eval(");
    expect(hostJs).not.toContain("innerHTML");

    // Portable ZIP export removes _plugins assets and plugin iframes cleanly.
    const rawBytes: Record<string, Uint8Array> = {};
    for (const [k, f] of Object.entries(built.files)) rawBytes[k] = f.body;
    const portable = makeWebsiteFilesPortable(rawBytes, "hello@example.com");
    expect(Object.keys(portable.files).some((k) => k.startsWith("_plugins/"))).toBe(false);
    const portableHtml = new TextDecoder().decode(portable.files["index.html"]!);
    expect(portableHtml).not.toContain("data-gs-plugin-frame");
    expect(portableHtml).not.toContain("<iframe");
    expect(portableHtml).not.toContain("<script");
  });

  it("outputs SEO meta tags, CSP-safe Google Analytics runtime, and uploaded video assets", async () => {
    const { buildSite, assertStyledHtml } = await import("@get-on/publisher");
    const { pageFromBlocks } = await import("@get-on/blocks");

    const v5Page = pageFromBlocks([
      { id: "hero-ga", type: "hero", props: { heading: "Rose Bakery", subheading: "Fresh bread" } },
      { id: "vid-1", type: "video", props: { videoId: "77777777-7777-4777-8777-777777777777" } },
    ]);

    const videoBytes = new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]);
    const input = buildSiteInput({
      project,
      projectSettings: {
        theme: { palette: "ocean", fontPair: "classic", corners: "round" },
        seo_site_title: "Rose Bakery",
        seo_description: "Fresh bread in Nairobi",
        seo_title_format: "{page} | {site}",
        twitter_handle: "@rosebakery",
        verification: { gscTag: "gsc-verify-123" },
        ga: { enabled: true, measurementId: "G-R0QNFGTEX0", consent: "all" },
      },
      pages: [{ ...page, title: "Home", seo_title: "Home", blocks: v5Page }],
      media: [
        {
          id: "77777777-7777-4777-8777-777777777777",
          path: "project/tour.mp4",
          alt: "Bakery tour",
          mime: "video/mp4",
        },
      ],
      imageBytes: new Map([["77777777-7777-4777-8777-777777777777", videoBytes]]),
      planId: "starter",
      publishId: "88888888-8888-4888-8888-888888888888",
      rootDomain: "get-on.tech",
    });

    const built = buildSite(input);
    const html = new TextDecoder().decode(built.files["index.html"]!.body);
    assertStyledHtml(html);

    // SEO meta tags & title formatting
    expect(html).toContain("<title>Home | Rose Bakery</title>");
    expect(html).toContain('name="google-site-verification" content="gsc-verify-123"');
    expect(html).toContain('name="twitter:site" content="@rosebakery"');

    // GA direct-load mode + no non-empty inline scripts
    expect(html).toContain('data-gs-ga="G-R0QNFGTEX0"');
    expect(html).toContain('data-gs-ga-consent="all"');
    expect(html).toContain('<script async src="https://www.googletagmanager.com/gtag/js?id=G-R0QNFGTEX0"></script>');
    const executableScriptBodies = Array.from(
      html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi),
    )
      .filter((m) => !/type=["']application\/ld\+json["']/i.test(m[1] ?? ""))
      .map((m) => m[2]!.trim());
    expect(executableScriptBodies.every((body) => body === "")).toBe(true);

    const jsonLdMatch = html.match(
      /<script type="application\/ld\+json">([\s\S]*?)<\/script>/i,
    );
    expect(jsonLdMatch).toBeTruthy();
    const ld = JSON.parse(jsonLdMatch![1]!) as { "@graph"?: Array<Record<string, unknown>> };
    expect(Array.isArray(ld["@graph"])).toBe(true);
    expect(ld["@graph"]!.some((item) => item["@type"] === "WebSite")).toBe(true);

    const jsEntry = Object.entries(built.files).find(([k]) => /^assets\/site-[a-f0-9]+\.js$/.test(k));
    expect(jsEntry).toBeTruthy();
    const jsText = new TextDecoder().decode(jsEntry![1].body);
    expect(jsText).toContain("data-gs-ga");
    expect(jsText).toContain("googletagmanager.com/gtag/js");
    expect(jsText).not.toContain("innerHTML");
    expect(jsText).not.toContain("eval(");

    // Video asset bundling + markup
    expect(built.files["media/77777777-7777-4777-8777-777777777777.mp4"]?.contentType).toBe("video/mp4");
    expect(html).toContain('src="/media/77777777-7777-4777-8777-777777777777.mp4"');

    // Consent "ask" mode does not auto-load external gtag before visitor accepts
    const askBuilt = buildSite({
      ...input,
      settings: {
        ...input.settings,
        ga: { enabled: true, measurementId: "G-R0QNFGTEX0", consent: "ask" },
      },
    });
    const askHtml = new TextDecoder().decode(askBuilt.files["index.html"]!.body);
    expect(askHtml).toContain('data-gs-ga="G-R0QNFGTEX0"');
    expect(askHtml).toContain('data-gs-ga-consent="ask"');
    expect(askHtml).not.toContain("https://www.googletagmanager.com/gtag/js?id=G-R0QNFGTEX0");
  });

  it("emits sitemap.xml, robots.txt, GSC verification file, clean homepage title, og:image, FAQPage JSON-LD, and honest newsletter status", async () => {
    const { buildSite } = await import("@get-on/publisher");
    const { pageFromBlocks } = await import("@get-on/blocks");

    const homeContent = pageFromBlocks([
      {
        id: "hero-1",
        type: "hero",
        props: {
          heading: "Rose Bakery",
          subheading: "Fresh bread daily",
          imageId: "33333333-3333-4333-8333-333333333333",
        },
      },
      {
        id: "faq-1",
        type: "faq",
        props: {
          heading: "FAQ",
          items: [{ question: "When do you open?", answer: "Daily at 7am." }],
        },
      },
      {
        id: "news-1",
        type: "newsletter",
        props: { heading: "News", buttonLabel: "Join list" },
      },
    ]);
    const hiddenContent = pageFromBlocks([
      { id: "h-2", type: "hero", props: { heading: "Secret draft" } },
    ]);

    const input = buildSiteInput({
      project,
      projectSettings: {
        theme: { palette: "berry", fontPair: "classic", corners: "round" },
        seo_site_title: "Rose Bakery",
        seo_description: "Fresh artisan bread",
        seo_title_format: "{page} | {site}",
        social_image_url: "33333333-3333-4333-8333-333333333333",
        search_indexing: true,
        sitemap_include_images: true,
        verification: { gscFile: "google12345abcde.html" },
      },
      pages: [
        { ...page, title: "Home", path: "/", is_homepage: true, blocks: homeContent },
        {
          id: "22222222-2222-4222-8222-222222222222",
          title: "Menu",
          path: "/menu",
          position: 1,
          is_homepage: false,
          blocks: hiddenContent,
          show_in_menu: true,
          is_hidden: false,
        },
        {
          id: "22222222-2222-4222-8222-222222222223",
          title: "Private",
          path: "/private",
          position: 2,
          is_homepage: false,
          blocks: hiddenContent,
          show_in_menu: false,
          is_hidden: true,
        },
      ],
      media: [
        {
          id: "33333333-3333-4333-8333-333333333333",
          path: "project/og.webp",
          alt: "Loaves",
          mime: "image/webp",
        },
      ],
      imageBytes: new Map([
        ["33333333-3333-4333-8333-333333333333", new Uint8Array([1, 2, 3])],
      ]),
      planId: "starter",
      publishId: "99999999-9999-4999-8999-999999999999",
      rootDomain: "get-on.tech",
    });

    const built = buildSite(input);
    const indexHtml = new TextDecoder().decode(built.files["index.html"]!.body);
    expect(indexHtml).toContain("<title>Rose Bakery</title>");
    expect(indexHtml).toContain('property="og:image" content="https://rosebakery.get-on.tech/media/33333333-3333-4333-8333-333333333333.webp"');
    expect(indexHtml).toContain('name="twitter:card" content="summary_large_image"');
    expect(indexHtml).toContain('"FAQPage"');

    const menuHtml = new TextDecoder().decode(built.files["menu/index.html"]!.body);
    expect(menuHtml).toContain("<title>Menu | Rose Bakery</title>");

    const sitemap = new TextDecoder().decode(built.files["sitemap.xml"]!.body);
    expect(sitemap).toContain("https://rosebakery.get-on.tech/");
    expect(sitemap).toContain("https://rosebakery.get-on.tech/menu");
    expect(sitemap).not.toContain("/private");
    expect(sitemap).toContain("<image:image>");

    const robots = new TextDecoder().decode(built.files["robots.txt"]!.body);
    expect(robots).toContain("Allow: /");
    expect(robots).toContain("Sitemap: https://rosebakery.get-on.tech/sitemap.xml");

    const gscBody = new TextDecoder().decode(built.files["google12345abcde.html"]!.body);
    expect(gscBody).toBe("google-site-verification: google12345abcde.html");

    const runtimeJsEntry = Object.entries(built.files).find(([k]) => /^assets\/site-[a-f0-9]+\.js$/.test(k));
    const runtimeJs = new TextDecoder().decode(runtimeJsEntry![1].body);
    expect(runtimeJs).toContain("Subscriptions are not enabled for this site yet.");
  });

  it("emits branded 404.html, PostalAddress JSON-LD, non-duplicated title, twitter tags, formatted richtext HTML, and #contact anchor", async () => {
    const { buildSite, assertStyledHtml } = await import("@get-on/publisher");
    const { pageFromBlocks } = await import("@get-on/blocks");

    const v5RichPage = pageFromBlocks([
      {
        id: "hero-1",
        type: "hero",
        props: {
          heading: "Rose Bakery",
          subheading: "Fresh bread",
          buttonLabel: "Contact",
          buttonLink: { type: "anchor", anchor: "contact" },
        },
      },
      {
        id: "cnt-1",
        type: "contact-form",
        props: { heading: "Write to us" },
      },
    ]);
    v5RichPage.root.children!.push({
      id: "rich-1",
      type: "richtext",
      props: {
        doc: {
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [
                { type: "text", text: "Visit ", marks: [{ type: "bold" }] },
                {
                  type: "text",
                  text: "our menu",
                  marks: [{ type: "link", attrs: { href: "https://example.com/menu" } }],
                },
                {
                  type: "text",
                  text: " ignored",
                  marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }],
                },
              ],
            },
          ],
        },
      },
    });

    const input = buildSiteInput({
      project,
      projectSettings: {
        theme: {
          version: 2,
          colors: {
            primary: "#0B6B4F",
            accent: "#F5A524",
            background: "#12151B",
            text: "#F3F4F6",
            soft: "#1B202A",
          },
          colorMode: "dark",
          header: { style: "centered", sticky: true },
          footer: { style: "columns" },
        },
        seo_site_title: "Rose Bakery",
        seo_description: "Fresh artisan bread",
        seo_title_format: "{page} | {site}",
        address_parts: {
          street: "123 High St",
          city: "Nairobi",
          region: "Nairobi",
          postal: "00100",
          country: "KE",
        },
        custom_404: {
          title: "Lost in the bakery",
          text: "Try our homepage instead.",
          button: "Back home",
        },
      },
      pages: [
        {
          ...page,
          title: "Home",
          seo_title: "Rose Bakery — Artisan Sourdough",
          seo_description: null,
          blocks: v5RichPage,
        },
      ],
      media: [],
      imageBytes: new Map(),
      planId: "starter",
      publishId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      rootDomain: "get-on.tech",
      activePlugins: ["contact"],
    });

    const built = buildSite(input);
    const html = new TextDecoder().decode(built.files["index.html"]!.body);
    assertStyledHtml(html);

    expect(html).toContain("<title>Rose Bakery — Artisan Sourdough</title>");
    expect(html).not.toContain("Rose Bakery — Artisan Sourdough | Rose Bakery");
    expect(html).toContain('name="twitter:title" content="Rose Bakery — Artisan Sourdough"');
    expect(html).toContain('name="twitter:description" content="Fresh artisan bread"');
    expect(html).toContain('id="contact"');
    expect(html).toContain("<strong>Visit </strong>");
    expect(html).toContain('<a href="https://example.com/menu" rel="noopener noreferrer">our menu</a>');
    expect(html).not.toContain("javascript:alert");

    const jsonLdMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/i);
    expect(jsonLdMatch).toBeTruthy();
    expect(jsonLdMatch![1]).toContain('"@type":"PostalAddress"');
    expect(jsonLdMatch![1]).toContain('"addressLocality":"Nairobi"');

    expect(built.files["404.html"]).toBeDefined();
    const html404 = new TextDecoder().decode(built.files["404.html"]!.body);
    assertStyledHtml(html404);
    expect(html404).toContain("Lost in the bakery");
    expect(html404).toContain("Try our homepage instead.");
    expect(html404).toContain("Back home");
    expect(html404).toContain('<meta name="robots" content="noindex">');
  });
});


