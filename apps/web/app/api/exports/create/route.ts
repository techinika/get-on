import { NextResponse } from "next/server";
import { getCurrentTeam } from "@/lib/team";

export async function POST() {
  const current = await getCurrentTeam();
  if (!current) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json(
    { error: "ENDPOINT_REMOVED", message: "Use /api/projects/[projectId]/exports." },
    { status: 410 },
  );
}
