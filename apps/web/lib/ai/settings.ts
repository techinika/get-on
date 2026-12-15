import type { AiModel, SkillBlock } from "@get-on/ai";
import {
  MODEL_SEEDS,
  adaptBedrockModelIdForRegion,
  bedrockCatalogSeeds,
  bedrockModelSeeds,
} from "@get-on/ai";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAdminSupabaseConfigured } from "@/lib/supabase/fallback";
import { aiConfig, type AiConfig } from "./config";
import { EMPTY_DESIGN_PREFS, parseDesignPrefs, type DesignPrefs } from "./design-prefs";
import {
  DEFAULT_PROMPT_TUNING,
  extractRawPromptTuning,
  parsePromptTuning,
  type PromptTuningConfig,
} from "./prompt-tuning";

type Admin = ReturnType<typeof createAdminClient>;

const BEDROCK_CATALOG_REVISION = "v2-18-models";
const catalogSyncByRegion = new Map<string, Promise<void>>();

export async function ensureBedrockCatalogSynced(
  region: string = aiConfig().bedrock.region,
): Promise<void> {
  if (process.env.NODE_ENV === "test" || !isAdminSupabaseConfigured()) {
    return;
  }
  const normalizedRegion = region.trim().toLowerCase() || "us-east-1";
  const cacheKey = `${normalizedRegion}:${BEDROCK_CATALOG_REVISION}`;
  const existing = catalogSyncByRegion.get(cacheKey);
  if (existing) {
    return existing;
  }

  const syncPromise = (async () => {
    try {
      const admin = createAdminClient();
      const catalog = bedrockCatalogSeeds(normalizedRegion);
      const approvedIds = new Set(catalog.map((model) => model.id));
      const rows = catalog.map((model) => ({
        id: model.id,
        provider: model.provider,
        model_id: model.modelId,
        purposes: model.purposes,
        neurons_per_m_input: model.neuronsPerMInput,
        neurons_per_m_output: model.neuronsPerMOutput,
        neurons_per_image: model.neuronsPerImage,
        context_tokens: model.contextTokens,
        max_output_tokens: model.maxOutputTokens,
        supports_json: model.supportsJson,
        supports_vision: model.supportsVision,
        enabled: model.enabled,
        fallback_id: model.fallbackId,
        notes: model.notes,
      }));
      const { error: upsertError } = await admin
        .from("ai_models")
        .upsert(rows, { onConflict: "id", ignoreDuplicates: true });
      if (upsertError) {
        throw upsertError;
      }

      const { data: existingBedrock, error: listError } = await admin
        .from("ai_models")
        .select("id, fallback_id")
        .eq("provider", "bedrock");
      if (listError) {
        throw listError;
      }

      const staleFallbacks = (existingBedrock ?? [])
        .filter(
          (row) =>
            approvedIds.has(String(row.id)) &&
            typeof row.fallback_id === "string" &&
            row.fallback_id.length > 0 &&
            !approvedIds.has(row.fallback_id),
        )
        .map((row) => String(row.id));

      for (const id of staleFallbacks) {
        await admin
          .from("ai_models")
          .update({
            fallback_id: id === "bedrock-gpt-oss-20b" ? null : "bedrock-gpt-oss-20b",
          })
          .eq("id", id);
      }

      const deprecatedIds = (existingBedrock ?? [])
        .map((row) => String(row.id))
        .filter((id) => !approvedIds.has(id));

      if (deprecatedIds.length > 0) {
        await admin
          .from("ai_models")
          .update({ fallback_id: null })
          .in("id", deprecatedIds);
        const { error: deleteError } = await admin
          .from("ai_models")
          .delete()
          .in("id", deprecatedIds);
        if (deleteError) {
          throw deleteError;
        }
      }
    } catch (error) {
      catalogSyncByRegion.delete(cacheKey);
      console.error("[ai] failed to sync Bedrock catalog to ai_models", error);
    }
  })();

  catalogSyncByRegion.set(cacheKey, syncPromise);
  return syncPromise;
}

export type AdminAiModelCatalogRow = {
  id: string;
  provider?: string | null;
  model_id: string | null;
  purposes: unknown[] | null;
  context_tokens?: number | null;
  max_output_tokens?: number | null;
  neurons_per_m_input?: number | null;
  neurons_per_m_output?: number | null;
  supports_json: boolean | null;
  supports_vision: boolean | null;
  fallback_id: string | null;
  enabled: boolean | null;
  notes?: string | null;
};

export async function loadAiModelCatalog(
  config: AiConfig = aiConfig(),
  rpcFallbackRows: AdminAiModelCatalogRow[] = [],
): Promise<AdminAiModelCatalogRow[]> {
  if (config.provider === "bedrock") {
    await ensureBedrockCatalogSynced(config.bedrock.region).catch(() => undefined);
  }

  let rows: AdminAiModelCatalogRow[] = Array.isArray(rpcFallbackRows)
    ? rpcFallbackRows
    : [];

  if (isAdminSupabaseConfigured()) {
    try {
      const admin = createAdminClient();
      const { data } = await admin
        .from("ai_models")
        .select(
          "id, provider, model_id, purposes, context_tokens, max_output_tokens, neurons_per_m_input, neurons_per_m_output, supports_json, supports_vision, fallback_id, enabled, notes",
        )
        .order("id");
      if (Array.isArray(data) && data.length > 0) {
        rows = data as AdminAiModelCatalogRow[];
      }
    } catch {
      // Keep RPC fallback rows if admin enrichment query fails
    }
  }

  return rows
    .map((m) => ({
      ...m,
      model_id:
        (m.provider === "bedrock" || String(m.id).startsWith("bedrock-")) && m.model_id
          ? adaptBedrockModelIdForRegion(String(m.model_id), config.bedrock.region)
          : m.model_id,
    }))
    .sort((a, b) => {
      const aBedrock =
        a.provider === "bedrock" || String(a.id).startsWith("bedrock-") ? 0 : 1;
      const bBedrock =
        b.provider === "bedrock" || String(b.id).startsWith("bedrock-") ? 0 : 1;
      if (aBedrock !== bBedrock) return aBedrock - bBedrock;
      const aEnabled = a.enabled !== false ? 0 : 1;
      const bEnabled = b.enabled !== false ? 0 : 1;
      if (aEnabled !== bEnabled) return aEnabled - bEnabled;
      return String(a.id).localeCompare(String(b.id));
    });
}

export type AiSettings = {
  enabled: boolean;
  creditNeurons: number;
  dailyCapCredits: number;
  freeGrantCredits: number;
  maxPromptChars: number;
  moderationEnabled: boolean;
  imagesEnabled: boolean;
  payloadRetentionDays: number;
  gatewayId: string | null;
  defaultLanguage: string;
  assistantEnabled: boolean;
  assistantConfirmCredits: number;
  assistantTurnCapCredits: number;
};

export type BrandContext = {
  brandVoice: Record<string, unknown>;
  businessFacts: Array<{ label: string; value: string }>;
  businessType: string | null;
  templateSlug: string | null;
  designPrefs?: DesignPrefs;
  promptTuning?: PromptTuningConfig;
};

export const DEFAULT_AI_SETTINGS: AiSettings = {
  enabled: true,
  creditNeurons: 100,
  dailyCapCredits: 50000,
  freeGrantCredits: 25,
  maxPromptChars: 20000,
  moderationEnabled: true,
  imagesEnabled: true,
  payloadRetentionDays: 30,
  gatewayId: null,
  defaultLanguage: "en",
  assistantEnabled: true,
  assistantConfirmCredits: 5,
  assistantTurnCapCredits: 12,
};

function numeric(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

export async function loadAiSettings(admin: Admin): Promise<AiSettings> {
  const { data } = await admin
    .from("ai_settings")
    .select("*")
    .eq("id", true)
    .maybeSingle();
  if (!data) return DEFAULT_AI_SETTINGS;
  return {
    enabled: data.enabled !== false,
    creditNeurons: numeric(data.credit_neurons, DEFAULT_AI_SETTINGS.creditNeurons),
    dailyCapCredits: numeric(
      data.daily_cap_credits,
      DEFAULT_AI_SETTINGS.dailyCapCredits,
    ),
    freeGrantCredits: numeric(
      data.free_grant_credits,
      DEFAULT_AI_SETTINGS.freeGrantCredits,
    ),
    maxPromptChars: numeric(
      data.max_prompt_chars,
      DEFAULT_AI_SETTINGS.maxPromptChars,
    ),
    moderationEnabled: data.moderation_enabled !== false,
    imagesEnabled: data.images_enabled !== false,
    payloadRetentionDays: numeric(
      data.payload_retention_days,
      DEFAULT_AI_SETTINGS.payloadRetentionDays,
    ),
    gatewayId: typeof data.gateway_id === "string" ? data.gateway_id : null,
    defaultLanguage:
      typeof data.default_language === "string"
        ? data.default_language
        : DEFAULT_AI_SETTINGS.defaultLanguage,
    assistantEnabled: data.assistant_enabled !== false,
    assistantConfirmCredits: numeric(
      data.assistant_confirm_credits,
      DEFAULT_AI_SETTINGS.assistantConfirmCredits,
    ),
    assistantTurnCapCredits: numeric(
      data.assistant_turn_cap_credits,
      DEFAULT_AI_SETTINGS.assistantTurnCapCredits,
    ),
  };
}

function toModel(row: Record<string, unknown>): AiModel {
  return {
    id: String(row.id),
    provider: String(row.provider ?? "workers-ai"),
    modelId: String(row.model_id),
    purposes: Array.isArray(row.purposes)
      ? (row.purposes as AiModel["purposes"])
      : [],
    neuronsPerMInput:
      row.neurons_per_m_input === null
        ? null
        : numeric(row.neurons_per_m_input, 0),
    neuronsPerMOutput:
      row.neurons_per_m_output === null
        ? null
        : numeric(row.neurons_per_m_output, 0),
    neuronsPerImage:
      row.neurons_per_image === null
        ? null
        : numeric(row.neurons_per_image, 0),
    contextTokens: numeric(row.context_tokens, 1),
    maxOutputTokens: numeric(row.max_output_tokens, 0),
    supportsJson: row.supports_json === true,
    supportsVision: row.supports_vision === true,
    enabled: row.enabled !== false,
    fallbackId:
      typeof row.fallback_id === "string" ? row.fallback_id : null,
    notes: typeof row.notes === "string" ? row.notes : null,
    verifiedAt: typeof row.verified_at === "string" ? row.verified_at : null,
  };
}

export async function loadAiModels(
  admin: Admin,
  config: AiConfig = aiConfig(),
): Promise<AiModel[]> {
  if (config.provider === "bedrock") {
    await ensureBedrockCatalogSynced(config.bedrock.region);
  }

  const { data } = await admin
    .from("ai_models")
    .select("*")
    .eq("enabled", true)
    .order("id");
  const rows = (data ?? []).map((row) => toModel(row as Record<string, unknown>));

  if (config.provider === "bedrock") {
    const regionalSeeds = bedrockModelSeeds(
      config.bedrock.models,
      config.bedrock.region,
    ).filter((seed) =>
      config.imageProvider === "workers-ai"
        ? !seed.purposes.includes("image")
        : true,
    );
    const bedrockRows = rows
      .filter(
        (model) =>
          model.provider === "bedrock" &&
          (config.imageProvider === "workers-ai"
            ? !model.purposes.includes("image")
            : true),
      )
      .map((model) => ({
        ...model,
        modelId: adaptBedrockModelIdForRegion(model.modelId, config.bedrock.region),
      }));

    const merged = bedrockRows.length === 0 ? [...regionalSeeds] : [...bedrockRows];
    if (bedrockRows.length > 0) {
      const coveredPurposes = new Set(bedrockRows.flatMap((model) => model.purposes));
      for (const seed of regionalSeeds) {
        if (merged.some((existing) => existing.id === seed.id)) continue;
        if (
          (seed.id === "bedrock-writer-fast" && !coveredPurposes.has("guard")) ||
          seed.purposes.some((purpose) => !coveredPurposes.has(purpose))
        ) {
          merged.push(seed);
          for (const purpose of seed.purposes) {
            coveredPurposes.add(purpose);
          }
        }
      }
    }

    if (config.imageProvider === "workers-ai") {
      const workerImageRows = rows.filter(
        (model) => model.provider !== "bedrock" && model.purposes.includes("image"),
      );
      if (workerImageRows.length > 0) {
        merged.push(...workerImageRows);
      } else {
        const defaultFlux = MODEL_SEEDS.find((seed) => seed.purposes.includes("image"));
        if (defaultFlux) merged.push(defaultFlux);
      }
    }

    return merged;
  }

  const workersRows = rows.filter((model) => model.provider !== "bedrock");
  if (workersRows.length === 0) return MODEL_SEEDS;
  return workersRows;
}

export async function loadTeamBalance(
  admin: Admin,
  teamId: string,
): Promise<{ total: number; buckets: unknown[] }> {
  const { data } = await admin.rpc("ai_balance", { p_team: teamId });
  const value =
    data && typeof data === "object"
      ? (data as Record<string, unknown>)
      : {};
  return {
    total: numeric(value.total, 0),
    buckets: Array.isArray(value.buckets) ? value.buckets : [],
  };
}

export async function loadUsedThisCycle(
  admin: Admin,
  teamId: string,
  userId: string,
): Promise<number> {
  const { data } = await admin.rpc("credits_used_in_cycle", {
    p_team: teamId,
    p_user: userId,
  });
  return numeric(data, 0);
}

export async function loadMemberCap(
  admin: Admin,
  teamId: string,
  userId: string,
): Promise<number | null> {
  const { data } = await admin
    .from("credit_member_caps")
    .select("monthly_credits")
    .eq("team_id", teamId)
    .eq("user_id", userId)
    .maybeSingle();
  return data ? numeric(data.monthly_credits, 0) : null;
}

export async function loadDailyUsage(
  admin: Admin,
  teamId: string,
): Promise<{ credits: number; requests: number }> {
  const day = new Date().toISOString().slice(0, 10);
  const { data } = await admin
    .from("ai_usage_daily")
    .select("credits, requests")
    .eq("day", day)
    .eq("team_id", teamId)
    .maybeSingle();
  return {
    credits: numeric(data?.credits, 0),
    requests: numeric(data?.requests, 0),
  };
}

export async function loadPlatformUsage(
  admin: Admin,
): Promise<{ credits: number; requests: number }> {
  const day = new Date().toISOString().slice(0, 10);
  const { data } = await admin
    .from("ai_usage_platform_daily")
    .select("credits, requests")
    .eq("day", day)
    .maybeSingle();
  return {
    credits: numeric(data?.credits, 0),
    requests: numeric(data?.requests, 0),
  };
}

export async function loadBrandContext(
  admin: Admin,
  projectId: string | null,
): Promise<BrandContext> {
  if (!projectId) {
    return {
      brandVoice: {},
      businessFacts: [],
      businessType: null,
      templateSlug: null,
      designPrefs: EMPTY_DESIGN_PREFS,
      promptTuning: DEFAULT_PROMPT_TUNING,
    };
  }

  const [{ data: project }, { data: settings }] = await Promise.all([
    admin.from("projects").select("settings").eq("id", projectId).maybeSingle(),
    admin
      .from("project_settings")
      .select("brand_voice, business_facts, design_prefs")
      .eq("project_id", projectId)
      .maybeSingle(),
  ]);

  const projectSettings =
    project?.settings && typeof project.settings === "object"
      ? (project.settings as Record<string, unknown>)
      : {};
  const rawBrandVoice =
    settings?.brand_voice && typeof settings.brand_voice === "object"
      ? (settings.brand_voice as Record<string, unknown>)
      : {};
  const { cleanBrandVoice, rawTuning } = extractRawPromptTuning(rawBrandVoice);
  const designPrefs = parseDesignPrefs(settings?.design_prefs);
  const originSlug =
    projectSettings.templateOrigin &&
    typeof projectSettings.templateOrigin === "object" &&
    typeof (projectSettings.templateOrigin as Record<string, unknown>).slug === "string" &&
    ((projectSettings.templateOrigin as Record<string, unknown>).slug as string).trim()
      ? ((projectSettings.templateOrigin as Record<string, unknown>).slug as string).trim()
      : null;
  const templateSlug =
    typeof projectSettings.templateSlug === "string" && projectSettings.templateSlug.trim()
      ? projectSettings.templateSlug.trim()
      : originSlug;
  const promptTuning = parsePromptTuning(rawTuning, {
    designPrefs,
    templateSlug,
  });

  const businessFacts = Array.isArray(settings?.business_facts)
    ? (settings.business_facts as Array<{ label?: unknown; value?: unknown }>)
        .filter((fact) => fact && typeof fact === "object")
        .map((fact) => ({
          label: String(fact.label ?? "").slice(0, 40),
          value: String(fact.value ?? "").slice(0, 120),
        }))
        .filter((fact) => fact.label && fact.value)
    : [];

  return {
    brandVoice: cleanBrandVoice,
    businessFacts,
    businessType:
      typeof projectSettings.businessType === "string"
        ? projectSettings.businessType
        : null,
    templateSlug,
    designPrefs,
    promptTuning,
  };
}

export async function loadSkills(
  admin: Admin,
  taskId: string,
  context: BrandContext,
  language: string,
): Promise<SkillBlock[]> {
  const scopes = ["global", "task", "language"];
  if (context.businessType) scopes.push("business_type");
  if (context.templateSlug) scopes.push("template");

  const { data: packs } = await admin
    .from("skill_packs")
    .select("id, scope, scope_value, priority, active_version_id")
    .eq("status", "active")
    .not("active_version_id", "is", null)
    .in("scope", scopes);
  if (!packs || packs.length === 0) return [];

  const selected = packs.filter((pack) => {
    if (pack.scope === "global") return true;
    if (pack.scope === "task") return pack.scope_value === taskId;
    if (pack.scope === "language") return pack.scope_value === language;
    if (pack.scope === "business_type") {
      return pack.scope_value === context.businessType;
    }
    if (pack.scope === "template") {
      return pack.scope_value === context.templateSlug;
    }
    return false;
  });
  if (selected.length === 0) return [];

  const versionIds = selected
    .map((pack) => pack.active_version_id)
    .filter((id): id is string => typeof id === "string");
  const { data: versions } = await admin
    .from("skill_pack_versions")
    .select("id, pack_id, version, content")
    .in("id", versionIds);

  const byPack = new Map(
    (versions ?? []).map((version) => [version.pack_id, version]),
  );

  return selected
    .map((pack) => {
      const version = byPack.get(pack.id);
      if (!version) return null;
      return {
        id: pack.id,
        version: numeric(version.version, 1),
        priority: numeric(pack.priority, 100),
        scope: String(pack.scope),
        text: String(version.content ?? ""),
      } satisfies SkillBlock;
    })
    .filter((skill): skill is SkillBlock => skill !== null);
}

export async function ensureFreeGrant(
  admin: Admin,
  teamId: string,
  userId: string,
  amount: number,
): Promise<boolean> {
  if (amount <= 0) return false;

  const { data: profile } = await admin
    .from("profiles")
    .select("free_ai_grant_at")
    .eq("id", userId)
    .maybeSingle();
  if (profile?.free_ai_grant_at) return false;

  const { data: claimed, error: claimError } = await admin
    .from("profiles")
    .update({ free_ai_grant_at: new Date().toISOString() })
    .eq("id", userId)
    .is("free_ai_grant_at", null)
    .select("id")
    .maybeSingle();
  if (claimError || !claimed) return false;

  const { error } = await admin.rpc("grant_credits", {
    p_team: teamId,
    p_kind: "free_grant",
    p_amount: amount,
    p_expires: null,
    p_source: `free:${userId}`,
    p_note: "Free AI credits to start",
  });
  if (error) {
    await admin
      .from("profiles")
      .update({ free_ai_grant_at: null })
      .eq("id", userId);
    throw error;
  }
  return true;
}
