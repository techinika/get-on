import Link from "next/link";
import { notFound } from "next/navigation";
import { guides } from "@/lib/guides";
import { LandingHeader } from "@/components/landing/header";
import { LandingFooter } from "@/components/landing/footer";
import { LandingPricing } from "@/components/landing/pricing";
import { LandingFeatures } from "@/components/landing/features";
import { LandingHowItWorks } from "@/components/landing/how-it-works";
import { LandingViewer } from "@/components/landing/viewer";
import { buttonVariants } from "@/components/ui/button";

type Props = { params: Promise<{ guide: string[] }> };
export const dynamicParams = false;
export function generateStaticParams() {
  return guides.map((item) => ({ guide: item.path.split("/") }));
}
async function lookup({ params }: Props) {
  const path = (await params).guide.join("/");
  return guides.find((item) => item.path === path) ?? notFound();
}
export async function generateMetadata(props: Props) {
  const { title, description, path } = await lookup(props);
  return {
    title,
    description,
    alternates: { canonical: `/${path}` },
    openGraph: {
      title,
      description,
      url: `/${path}`,
      images: ["/opengraph-image"],
    },
  };
}
export default async function Guide(props: Props) {
  const item = await lookup(props);
  return (
    <LandingViewer>
      <LandingHeader />
      <main>
        <article className="mx-auto max-w-3xl space-y-6 px-6 pt-32 pb-16">
          <h1 className="text-h1">{item.title}</h1>
          <p className="text-lg">{item.description}</p>
          <ol className="list-decimal space-y-4 pl-5">
            {item.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <Link
            className={buttonVariants({ variant: "primary", size: "md" })}
            href={item.template ? `/templates/${item.template}` : "/signup"}
          >
            {item.template ? "Preview the template" : "Start free"}
          </Link>
        </article>
        {item.path === "pricing" ? (
          <LandingPricing />
        ) : item.path === "features" ? (
          <LandingFeatures />
        ) : item.path === "how-it-works" ? (
          <LandingHowItWorks />
        ) : null}
        <nav
          aria-label="Website guides"
          className="mx-auto max-w-3xl px-6 pb-16"
        >
          <h2 className="text-h2">More website guides</h2>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2">
            {guides
              .filter((g) => g !== item)
              .map((g) => (
                <li key={g.path}>
                  <Link className="underline" href={`/${g.path}`}>
                    {g.title}
                  </Link>
                </li>
              ))}
          </ul>
        </nav>
      </main>
      <LandingFooter />
    </LandingViewer>
  );
}
