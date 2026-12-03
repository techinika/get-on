import { NextResponse } from "next/server";
import { handleProviderStatus } from "@/lib/billing/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function planRedirect(status: string, requestUrl: string): NextResponse {
  const baseOrigin =
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    process.env.APP_ORIGIN?.trim() ||
    new URL(requestUrl).origin;
  const target = new URL("/dashboard/plan", baseOrigin);
  target.searchParams.set("payment", status);
  return NextResponse.redirect(target);
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const orderTrackingId = url.searchParams.get("OrderTrackingId") ?? "";
  if (!orderTrackingId) return planRedirect("cancelled", request.url);

  try {
    const result = await handleProviderStatus(orderTrackingId);
    const status = String(result.status ?? "");
    if (status === "confirmed" || status === "duplicate") return planRedirect("success", request.url);
    if (status === "review") return planRedirect("review", request.url);
    return planRedirect("failed", request.url);
  } catch {
    return planRedirect("error", request.url);
  }
}
