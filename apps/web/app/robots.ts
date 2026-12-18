import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const base = new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://get-on.tech").origin;
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/dashboard",
        "/admin",
        "/api",
        "/p/",
        "/e/",
        "/invite/",
        "/transfer/",
        "/billing/",
        "/email/",
        "/security/",
        "/reset-password",
        "/forgot-password",
        "/verify-email",
        "/login/verify",
        "/mfa",
        "/mfa/setup",
        "/onboarding/",
        "/confirm-recipient",
        "/templates/*/preview/",
        "/frame/",
      ],
    },
    sitemap: `${base}/sitemap.xml`,
  };
}
