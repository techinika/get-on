"use client";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import type { Viewer } from "@/lib/viewer";

type Account = Pick<Viewer, "name" | "initials">;
const AccountContext = createContext<Account | null>(null);
export function LandingViewer({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<Account | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/landing-viewer", {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (r) => {
        if (r.ok) setAccount(await r.json());
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);
  return (
    <AccountContext.Provider value={account}>
      {children}
    </AccountContext.Provider>
  );
}
export function useLandingAccount() {
  return useContext(AccountContext);
}
export function PricingLink({
  href,
  plan,
  label,
  className,
}: {
  href: string;
  plan: string;
  label: string;
  className: string;
}) {
  const signedIn = !!useLandingAccount();
  const target =
    plan === "free"
      ? "/dashboard"
      : plan === "enterprise"
        ? "/request-demo?interest=enterprise"
        : `/dashboard/plan?upgrade=${plan}`;
  return (
    <Link href={signedIn ? target : href} className={className}>
      {signedIn && plan === "free" ? "Go to dashboard" : label}
    </Link>
  );
}
