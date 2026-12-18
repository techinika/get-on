import type { MetadataRoute } from "next";
import { TEMPLATE_CATALOG } from "@get-on/templates/catalog";
import { guides } from "@/lib/guides";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://get-on.tech").origin;
  const staticPaths = [
    "",
    "/templates",
    ...guides.map(guide=>`/${guide.path}`),
    "/request-demo",
    "/terms",
    "/privacy",
    "/cookies",
    "/acceptable-use",
  ];
  const templatePaths = TEMPLATE_CATALOG.map((template) => `/templates/${template.slug}`);
  return [...staticPaths, ...templatePaths].map((path) => ({
    url: `${base}${path}`,
  }));
}
