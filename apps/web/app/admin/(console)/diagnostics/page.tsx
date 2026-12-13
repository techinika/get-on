import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AppPage } from "@/components/app/app-page";
import { PageHeader } from "@/components/app/page-header";
import { buttonVariants } from "@/components/ui/button";
import { requireStaff } from "@/lib/admin";
import { loadDiagnosticsReport } from "@/lib/diagnostics/server";
import { cn } from "@/lib/utils";
import { DiagnosticsClient } from "./diagnostics-client";

export const dynamic = "force-dynamic";

export default async function AdminDiagnosticsPage() {
  const staff = await requireStaff();
  const initialReport = await loadDiagnosticsReport();

  return (
    <AppPage width="wide">
      <PageHeader
        breadcrumbs={[
          { label: "Admin", href: "/admin" },
          { label: "Diagnostics" },
        ]}
        title="API & Provider Diagnostics"
        description="Inspect missing configuration, active email transports, Amazon Bedrock and Workers AI health, external integrations, and recent provider failures."
        actions={
          <Link
            href="/admin"
            className={cn(buttonVariants({ variant: "ghost", size: "md" }))}
          >
            <ArrowLeft size={20} strokeWidth={1.75} aria-hidden />
            Overview
          </Link>
        }
      />

      <DiagnosticsClient
        initialReport={initialReport}
        defaultTestEmail={staff.email ?? ""}
      />
    </AppPage>
  );
}
