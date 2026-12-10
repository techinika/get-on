import type { MetadataRoute } from "next";
import { TEMPLATE_CATALOG } from "@get-on/templates/catalog";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  const staticPaths = [
    "",
    "/templates",
    "/request-demo",
    "/terms",
    "/privacy",
    "/cookies",
    "/acceptable-use",
  ];
  const templatePaths = TEMPLATE_CATALOG.map((template) => `/templates/${template.slug}`);
  return [...staticPaths, ...templatePaths].map((path) => ({
    url: `${base}${path}`,
    lastModified: new Date(),
  }));
}