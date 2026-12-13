import { NextResponse } from "next/server";
import {
  recordStaffAction,
  requireStaff,
  requireStaffAction,
  StaffError,
} from "@/lib/admin";
import {
  loadDiagnosticsReport,
  maskEmailAddress,
  runDiagnosticProbes,
  type DiagnosticProbeId,
} from "@/lib/diagnostics/server";

export const dynamic = "force-dynamic";

const ALLOWED_PROBES = new Set<DiagnosticProbeId>([
  "all",
  "supabase",
  "ai",
  "email_config",
  "worker",
  "domains",
  "billing",
  "email_send_test",
]);

function statusForError(error: unknown): number {
  if (error instanceof StaffError) {
    if (error.code === "NOT_STAFF" || error.code === "STAFF_MFA_REQUIRED") {
      return 401;
    }
    if (error.code === "STAFF_NOT_ALLOWED") {
      return 403;
    }
  }
  return 500;
}

export async function GET() {
  try {
    await requireStaff();
    const report = await loadDiagnosticsReport();
    return NextResponse.json({ ok: true, report });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error ? error.message : "Could not load diagnostics",
      },
      { status: statusForError(error) },
    );
  }
}

export async function POST(request: Request) {
  try {
    const staff = await requireStaff();
    const body = (await request.json().catch(() => ({}))) as {
      probe?: unknown;
      testEmailTo?: unknown;
    };

    const probe = typeof body.probe === "string" ? body.probe : "all";
    if (!ALLOWED_PROBES.has(probe as DiagnosticProbeId)) {
      return NextResponse.json(
        { ok: false, error: "Unsupported diagnostic probe." },
        { status: 400 },
      );
    }

    const probeId = probe as DiagnosticProbeId;
    if (probeId === "email_send_test") {
      await requireStaffAction("email.resend");
    }

    const testEmailTo =
      typeof body.testEmailTo === "string" && body.testEmailTo.trim()
        ? body.testEmailTo.trim()
        : (staff.email ?? "");

    const results = await runDiagnosticProbes({
      probe: probeId,
      testEmailTo,
    });

    await recordStaffAction({
      action: probeId === "email_send_test" ? "email.resend" : "audit.view",
      targetType: "platform_diagnostics",
      targetId: probeId,
      details: {
        probe: probeId,
        ...(probeId === "email_send_test"
          ? { recipient: maskEmailAddress(testEmailTo) }
          : {}),
        results: results.map((r) => ({
          probe: r.probe,
          status: r.status,
          latencyMs: r.latencyMs,
        })),
      },
    }).catch(() => undefined);

    const report = await loadDiagnosticsReport();

    return NextResponse.json({
      ok: results.every((r) => r.status !== "error"),
      results,
      report,
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error ? error.message : "Diagnostic check failed",
      },
      { status: statusForError(error) },
    );
  }
}
