import type { Metadata } from "next";
import { LandingHeader } from "@/components/landing/header";
import { LandingHero } from "@/components/landing/hero";
import { LandingHowItWorks } from "@/components/landing/how-it-works";
import { LandingFeatures } from "@/components/landing/features";
import { LandingPricing } from "@/components/landing/pricing";
import { LandingFaq } from "@/components/landing/faq";
import { LandingFinalCta } from "@/components/landing/final-cta";
import { LandingFooter } from "@/components/landing/footer";
import { LandingViewer } from "@/components/landing/viewer";

export const metadata: Metadata = {
  title: { absolute: "AI Website Builder for Small Businesses | Get-On" },
  alternates: { canonical: "/" },
};
export default function Home() {
  const url = new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://get-on.tech")
    .origin;
  const graph = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        name: "Get-On",
        url,
        "@id": `${url}/#organization`,
      },
      {
        "@type": "WebSite",
        name: "Get-On",
        url,
        publisher: { "@id": `${url}/#organization` },
      },
      {
        "@type": "SoftwareApplication",
        name: "Get-On",
        url,
        applicationCategory: "BusinessApplication",
        operatingSystem: "Web browser",
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      },
    ],
  };
  return (
    <LandingViewer>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(graph).replace(/</g, "\\u003c"),
        }}
      />
      <LandingHeader />
      <main>
        <LandingHero />
        <LandingHowItWorks />
        <LandingFeatures />
        <LandingPricing />
        <LandingFaq />
        <LandingFinalCta />
      </main>
      <LandingFooter />
    </LandingViewer>
  );
}
