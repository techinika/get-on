import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Wizard } from "@/components/wizard/wizard";
import { getCurrentTeam, planLimits } from "@/lib/team";
import { templatesForPlan } from "@/lib/templates/catalog";
import { getAssistantFeature } from "@/lib/agent/settings";
import { canUseAssistant } from "@/lib/agent/auth";
import { getAgentBalance } from "@/lib/agent/conversations";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAdminSupabaseConfigured } from "@/lib/supabase/fallback";

export const metadata: Metadata = {
  title: "Create a website",
};

type Props = { searchParams: Promise<{ template?: string }> };

export default async function NewWebsitePage({ searchParams }: Props) {
  const current = await getCurrentTeam();
  if (!current) redirect("/login");

  const { template } = await searchParams;
  const plan = planLimits(current.team.planId);
  const assistant =
    canUseAssistant(current.team.role) &&
    isAdminSupabaseConfigured() &&
    (await getAssistantFeature()).enabled
      ? {
          userId: current.user.id,
          role: current.team.role,
          teamName: current.team.teamName,
          planId: current.team.planId,
          credits: await getAgentBalance(
            createAdminClient(),
            current.team.teamId,
          ),
        }
      : undefined;
  const templates = templatesForPlan(current.team.planId)
    .filter((item) => item.available)
    .map((item) => ({
      slug: item.slug,
      name: item.name,
      tagline: item.tagline,
    }));

  const initialTemplateSlug =
    typeof template === "string" &&
    templates.some((item) => item.slug === template)
      ? template
      : null;

  return (
    <Wizard
      assistant={assistant}
      templates={templates}
      initialTemplateSlug={initialTemplateSlug}
      planName={plan.name}
      maxWebsites={plan.maxWebsites}
    />
  );
}
