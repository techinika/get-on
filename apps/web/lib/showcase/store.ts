import { createAdminClient } from "@/lib/supabase/admin";

type AnySupabase = ReturnType<typeof createAdminClient>;

function readSettingsObject(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === "object" && !Array.isArray(raw)
    ? { ...(raw as Record<string, unknown>) }
    : {};
}

export async function isShowcasePluginEnabled(
  supabase: AnySupabase,
  projectId: string,
  projectSettings?: unknown,
): Promise<boolean> {
  const { data: install } = await supabase
    .from("plugin_installs")
    .select("state")
    .eq("project_id", projectId)
    .eq("plugin_id", "showcase")
    .maybeSingle();

  if (install && typeof (install as { state?: unknown }).state === "string") {
    return (install as { state: string }).state === "active";
  }

  let settings = projectSettings;
  if (settings === undefined) {
    const { data: proj } = await supabase
      .from("projects")
      .select("settings")
      .eq("id", projectId)
      .maybeSingle();
    settings = (proj as { settings?: unknown } | null)?.settings;
  }
  const root = readSettingsObject(settings);
  return root.showcaseEnabled === true;
}

export async function loadShowcasePluginActiveSet(
  supabase: AnySupabase,
  projectIds: string[],
): Promise<Set<string>> {
  const active = new Set<string>();
  if (projectIds.length === 0) return active;

  const [{ data: installs }, { data: projects }] = await Promise.all([
    supabase
      .from("plugin_installs")
      .select("project_id, state")
      .eq("plugin_id", "showcase")
      .in("project_id", projectIds),
    supabase
      .from("projects")
      .select("id, settings")
      .in("id", projectIds),
  ]);

  const installState = new Map<string, string>();
  for (const row of installs ?? []) {
    const pid = String((row as { project_id: unknown }).project_id);
    const st = String((row as { state?: unknown }).state ?? "");
    installState.set(pid, st);
    if (st === "active") active.add(pid);
  }

  for (const proj of projects ?? []) {
    const pid = String((proj as { id: unknown }).id);
    if (installState.has(pid)) continue;
    const root = readSettingsObject((proj as { settings?: unknown }).settings);
    if (root.showcaseEnabled === true) {
      active.add(pid);
    }
  }
  return active;
}

export async function syncShowcaseEnabledFlag(
  supabase: AnySupabase,
  projectId: string,
  enabled: boolean,
): Promise<void> {
  const { data: project } = await supabase
    .from("projects")
    .select("settings")
    .eq("id", projectId)
    .maybeSingle();
  const root = readSettingsObject((project as { settings?: unknown } | null)?.settings);
  root.showcaseEnabled = enabled;
  await supabase.from("projects").update({ settings: root }).eq("id", projectId);
}
