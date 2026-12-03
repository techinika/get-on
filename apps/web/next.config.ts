import type { NextConfig } from "next";

function r2MediaPatterns() {
  const patterns: Array<{
    protocol: "http" | "https";
    hostname: string;
    port?: string;
    pathname: string;
  }> = [
    {
      protocol: "https",
      hostname: "api.get-on.tech",
      pathname: "/media/**",
    },
  ];
  const seen = new Set<string>(["https://api.get-on.tech"]);
  for (const raw of [process.env.NEXT_PUBLIC_API_ORIGIN, process.env.API_ORIGIN, process.env.NEXT_PUBLIC_SITE_URL]) {
    if (!raw) continue;
    try {
      const parsed = new URL(raw);
      const key = `${parsed.protocol}//${parsed.host}`;
      if (seen.has(key)) continue;
      seen.add(key);
      patterns.push({
        protocol: parsed.protocol.replace(":", "") as "http" | "https",
        hostname: parsed.hostname,
        ...(parsed.port ? { port: parsed.port } : {}),
        pathname: "/**",
      });
    } catch {
      // ignore invalid env URLs
    }
  }
  return patterns;
}

const nextConfig: NextConfig = {
  output: "standalone",
  transpilePackages: [
    "@get-on/activity",
    "@get-on/ai",
    "@get-on/billing",
    "@get-on/blocks",
    "@get-on/email",
    "@get-on/permissions",
    "@get-on/plugins",
    "@get-on/publisher",
    "@get-on/renderer",
    "@get-on/site-package",
    "@get-on/site-server",
    "@get-on/templates",
  ],
  serverExternalPackages: ["sharp"],
  // Tailwind CSS v4 runs through the Turbopack loader, so the utilities in
  // app/globals.css are generated on every build.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
      },
    },
  },
  images: {
    remotePatterns: r2MediaPatterns(),
  },
};

export default nextConfig;
