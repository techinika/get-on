import { NextResponse } from "next/server";
import { handleProviderStatus } from "@/lib/billing/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function readPayload(request: Request): Promise<Record<string, unknown>> {
  const type = request.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const body = await request.json().catch(() => null);
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  }
  const form = await request.formData().catch(() => null);
  if (!form) return {};
  return Object.fromEntries(form.entries());
}

function value(payload: Record<string, unknown>, key: string): string {
  const found = payload[key] ?? payload[key.toLowerCase()];
  return typeof found === "string" ? found : "";
}

async function processNotification(input: {
  orderTrackingId: string;
  merchantReference: string;
  notificationType: string;
}) {
  if (!input.orderTrackingId) {
    return NextResponse.json(
      { status: 400, message: "Missing OrderTrackingId" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    await handleProviderStatus(input.orderTrackingId);
    return NextResponse.json(
      {
        orderNotificationType: input.notificationType || "IPNCHANGE",
        orderTrackingId: input.orderTrackingId,
        orderMerchantReference: input.merchantReference,
        status: 200,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { status: 500, message: "Could not process notification" },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}

export async function POST(request: Request) {
  const url = new URL(request.url);
  const payload = await readPayload(request);
  return processNotification({
    orderTrackingId: value(payload, "OrderTrackingId") || url.searchParams.get("OrderTrackingId") || "",
    merchantReference:
      value(payload, "OrderMerchantReference") ||
      url.searchParams.get("OrderMerchantReference") ||
      "",
    notificationType:
      value(payload, "OrderNotificationType") ||
      url.searchParams.get("OrderNotificationType") ||
      "IPNCHANGE",
  });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  return processNotification({
    orderTrackingId:
      url.searchParams.get("OrderTrackingId") ??
      url.searchParams.get("orderTrackingId") ??
      "",
    merchantReference:
      url.searchParams.get("OrderMerchantReference") ??
      url.searchParams.get("orderMerchantReference") ??
      "",
    notificationType:
      url.searchParams.get("OrderNotificationType") ??
      url.searchParams.get("orderNotificationType") ??
      "IPNCHANGE",
  });
}
