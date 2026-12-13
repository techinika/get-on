"use server";

import { revalidatePath } from "next/cache";
import { requireStaffAction, setTeamPlan as setTeamPlanRpc } from "@/lib/admin";
import { validateCreditGrantReason } from "@/lib/credit-reasons";

export type AdminTeamResult = { ok: boolean; error?: string };

export async function setTeamPlan(formData: FormData): Promise<AdminTeamResult> {
  await requireStaffAction("access.free.direct");
  const teamId = String(formData.get("team_id") ?? "");
  const plan = String(formData.get("plan_id") ?? "");
  const reasonCheck = validateCreditGrantReason(formData.get("note"));
  if (!teamId || !plan) return { ok: false, error: "Choose a plan." };
  if (!reasonCheck.ok) return { ok: false, error: reasonCheck.error };

  try {
    await setTeamPlanRpc(teamId, plan, reasonCheck.reason);
  } catch {
    return { ok: false, error: "We could not change that plan." };
  }
  revalidatePath("/admin/teams");
  return { ok: true };
}
