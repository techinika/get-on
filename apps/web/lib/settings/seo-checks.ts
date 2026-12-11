export type SeoCheck = {
  id: string;
  title: string;
  detail?: string;
  status: "ok" | "warn" | "bad" | "tip";
  fixHref?: string;
};

export function runSeoChecks(input: {
  siteTitle?: string | null;
  siteDescription?: string | null;
  socialImageUrl?: string | null;
  pages: Array<{
    id: string;
    title?: string | null;
    seoTitle?: string | null;
    seoDescription?: string | null;
    noindex?: boolean;
    isHidden?: boolean;
    isHome?: boolean;
    path?: string;
  }>;
  missingAltCount?: number;
  allowIndexing?: boolean;
  sitemapCheckedAt?: string | null;
  googleSearchConsoleConfirmed?: boolean;
}): SeoCheck[] {
  const checks: SeoCheck[] = [];
  const trimmedSiteTitle = (input.siteTitle ?? "").trim();
  const trimmedSiteDesc = (input.siteDescription ?? "").trim();
  checks.push({
    id: "site_title",
    title: "Website title set",
    status: trimmedSiteTitle ? "ok" : "bad",
    fixHref: "search",
  });
  checks.push({
    id: "site_desc",
    title: "Website description set",
    status: trimmedSiteDesc ? "ok" : "bad",
    fixHref: "search",
  });

  const visiblePages = input.pages.filter((p) => !p.isHidden);
  let missingTitle = 0;
  let missingDescription = 0;
  const seenTitles = new Map<string, number>();
  const seenDescs = new Map<string, number>();

  for (const p of visiblePages) {
    const resolvedTitle = ((p.seoTitle ?? "").trim() || (p.title ?? "").trim()).toLowerCase();
    if (!resolvedTitle) {
      missingTitle += 1;
    } else {
      seenTitles.set(resolvedTitle, (seenTitles.get(resolvedTitle) ?? 0) + 1);
    }
    if (p.noindex === true) continue;
    const explicitDesc = (p.seoDescription ?? "").trim();
    const resolvedDesc = (explicitDesc || (p.isHome ? trimmedSiteDesc : "")).toLowerCase();
    if (!resolvedDesc) {
      missingDescription += 1;
    } else if (explicitDesc) {
      seenDescs.set(resolvedDesc, (seenDescs.get(resolvedDesc) ?? 0) + 1);
    }
  }

  const duplicateTitles = Array.from(seenTitles.values()).filter((n) => n > 1).length;
  const duplicateDescs = Array.from(seenDescs.values()).filter((n) => n > 1).length;

  checks.push({
    id: "pages_title",
    title: "Pages have unique titles",
    status: missingTitle > 0 ? "bad" : duplicateTitles > 0 ? "warn" : "ok",
    detail:
      missingTitle > 0
        ? `${missingTitle} page${missingTitle === 1 ? "" : "s"} missing a title`
        : duplicateTitles > 0
          ? "Some pages share the same title"
          : undefined,
    fixHref: "pages",
  });
  checks.push({
    id: "pages_desc",
    title: "Pages have meta descriptions",
    status: missingDescription > 0 ? "warn" : duplicateDescs > 0 ? "warn" : "ok",
    detail:
      missingDescription > 0
        ? `${missingDescription} page${missingDescription === 1 ? "" : "s"} missing a search description`
        : duplicateDescs > 0
          ? "Some pages share the same search description"
          : undefined,
    fixHref: "pages",
  });
  checks.push({
    id: "social_image",
    title: "Social sharing image configured",
    status: input.socialImageUrl?.trim() ? "ok" : "tip",
    detail: input.socialImageUrl?.trim() ? undefined : "Set a default og:image in Search appearance.",
    fixHref: "search",
  });
  if (typeof input.missingAltCount === "number") {
    checks.push({
      id: "image_alt",
      title: "Images have alt descriptions",
      status: input.missingAltCount === 0 ? "ok" : "warn",
      detail:
        input.missingAltCount > 0
          ? `${input.missingAltCount} image${input.missingAltCount === 1 ? "" : "s"} missing alt text`
          : undefined,
      fixHref: "media",
    });
  }
  checks.push({
    id: "indexing",
    title: "Search engines allowed",
    status: input.allowIndexing !== false ? "ok" : "warn",
    fixHref: "search",
  });
  checks.push({
    id: "sitemap",
    title: "Sitemap checked recently",
    status: input.sitemapCheckedAt ? "ok" : "tip",
    fixHref: "sitemap",
  });
  checks.push({
    id: "gsc",
    title: "Search Console confirmed",
    status: input.googleSearchConsoleConfirmed ? "ok" : "tip",
    fixHref: "sitemap",
  });
  return checks;
}

export function scoreSeoChecks(checks: SeoCheck[]) {
  const total = checks.length;
  const passed = checks.filter((c) => c.status === "ok").length;
  return { passed, total, pct: total === 0 ? 0 : Math.round((passed / total) * 100) };
}
