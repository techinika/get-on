import type { Metadata } from "next";
import type { ReactNode } from "react";
import Script from "next/script";
import localFont from "next/font/local";
import "./globals.css";
import "@get-on/renderer/styles.css";
import { themeInitScript } from "@/lib/theme";
import { AnalyticsLoader } from "@/components/analytics/analytics-loader";
import { resolvePlatformMeasurementId } from "@/lib/analytics/platform-ga";

const bricolage = localFont({
  src: "./fonts/bricolage-grotesque-latin.woff2",
  weight: "600 700",
  display: "swap",
  variable: "--font-bricolage",
});

const figtree = localFont({
  src: "./fonts/figtree-latin.woff2",
  weight: "400 700",
  display: "swap",
  variable: "--font-figtree",
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  title: {
    default: "Get-On: Get your business online in minutes",
    template: "%s | Get-On",
  },
  description:
    "Build a simple website for your business with AI or by hand. Free web address, no technical skills needed.",
  openGraph: {
    title: "Get your business online in minutes.",
    description:
      "Build a simple website for your business with AI or by hand. Free web address, no technical skills needed.",
    siteName: "Get-On",
    type: "website",
    images: [{ url: "/opengraph-image", width: 1200, height: 630 }],
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  const gaId = resolvePlatformMeasurementId();

  return (
    <html lang="en" className={`${bricolage.variable} ${figtree.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>
        <Script
          src={`https://www.googletagmanager.com/gtag/js?id=${gaId}`}
          strategy="afterInteractive"
        />
        <Script id="google-tag-init" strategy="afterInteractive">
          {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}window.gtag=window.gtag||gtag;if(!window.__gsGaConfigured){window.__gsGaConfigured=true;gtag('js',new Date());gtag('config','${gaId}',{cookie_flags:'SameSite=Lax;Secure'});}`}
        </Script>
        {children}
        <AnalyticsLoader />
      </body>
    </html>
  );
}

