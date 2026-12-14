import { beforeEach, describe, expect, it, vi } from "vitest";
import { collectConfigDiagnostics } from "@/lib/diagnostics/audit";
import { maskEmailAddress } from "@/lib/diagnostics/server";

const mockRequireStaff = vi.fn();
const mockRequireStaffAction = vi.fn();
const mockRecordStaffAction = vi.fn();
const mockLoadDiagnosticsReport = vi.fn();
const mockRunDiagnosticProbes = vi.fn();

vi.mock("@/lib/admin", async () => {
  class StaffError extends Error {
    code: string;
    constructor(code: string, message?: string) {
      super(message ?? code);
      this.name = "StaffError";
      this.code = code;
    }
  }
  return {
    StaffError,
    requireStaff: (...args: unknown[]) => mockRequireStaff(...args),
    requireStaffAction: (...args: unknown[]) => mockRequireStaffAction(...args),
    recordStaffAction: (...args: unknown[]) => mockRecordStaffAction(...args),
  };
});

vi.mock("@/lib/diagnostics/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/diagnostics/server")>();
  return {
    ...actual,
    loadDiagnosticsReport: (...args: unknown[]) => mockLoadDiagnosticsReport(...args),
    runDiagnosticProbes: (...args: unknown[]) => mockRunDiagnosticProbes(...args),
  };
});

describe("collectConfigDiagnostics", () => {
  it("flags missing Amazon Bedrock credentials, insecure defaults, and unconfigured production providers", () => {
    const result = collectConfigDiagnostics({
      env: {
        NODE_ENV: "production",
        APP_ORIGIN: "https://get-on.tech",
        NEXT_PUBLIC_SITE_URL: "https://get-on.tech",
        AI_PROVIDER: "bedrock",
        DOMAINS_PROVIDER: "cloudflare",
        PAYMENT_PROVIDER: "pesapal",
        PESAPAL_ENV: "live",
        FORM_TOKEN_SECRET: "dev-form-token-secret-change-me",
        IP_HASH_SALT: "dev-salt",
      } as unknown as NodeJS.ProcessEnv,
      db: {
        supabaseConnected: false,
        supabaseLatencyMs: null,
        supabaseError: "missing",
        emailSettings: {
          email_provider: "smtp",
          smtp_host: null,
          smtp_port: 587,
          smtp_secure: false,
          smtp_user: null,
          smtp_from: null,
          smtp_name: null,
        },
        emailSummary: null,
        aiSettings: null,
        aiModelsCount: null,
        aiModelsByProvider: null,
        domainHealth: null,
      },
    });

    const byId = new Map(result.checks.map((c) => [c.id, c]));

    expect(byId.get("ai_primary_supplier")?.status).toBe("error");
    expect(byId.get("ai_primary_supplier")?.missingVars.join(" ")).toContain(
      "AWS_BEARER_TOKEN_BEDROCK",
    );

    expect(byId.get("email_transport_routing")?.status).toBe("error");
    expect(byId.get("email_smtp")?.status).toBe("error");
    expect(byId.get("email_smtp")?.missingVars).toContain("SMTP_HOST");

    expect(byId.get("billing_payments")?.status).toBe("error");
    expect(byId.get("billing_payments")?.missingVars).toContain("PESAPAL_CONSUMER_KEY");

    expect(byId.get("domains_cloudflare_saas")?.status).toBe("error");
    expect(byId.get("domains_cloudflare_saas")?.missingVars).toContain("CF_SAAS_CNAME_TARGET");

    expect(byId.get("security_signing_secrets")?.status).toBe("error");
    expect(byId.get("security_signing_secrets")?.missingVars).toContain(
      "FORM_TOKEN_SECRET (dev default)",
    );
    expect(byId.get("security_signing_secrets")?.missingVars).toContain(
      "IP_HASH_SALT (dev default)",
    );

    expect(result.summary.error).toBeGreaterThan(0);
  });

  it("never leaks raw secret values anywhere in the audit output", () => {
    const canaries = [
      "CANARY_BEDROCK_TOKEN_9911",
      "CANARY_WORKER_SECRET_8822",
      "CANARY_RESEND_KEY_7733",
      "CANARY_SUPABASE_ROLE_6644",
      "CANARY_PESAPAL_SECRET_5555",
      "CANARY_CF_DOMAINS_TOKEN_4466",
      "CANARY_TURNSTILE_SECRET_3377",
      "CANARY_FORM_SECRET_2288",
      "CANARY_CRON_SECRET_1199",
      "CANARY_SMTP_PASS_0011",
      "CANARY_OTP_PEPPER_0099",
    ];

    const result = collectConfigDiagnostics({
      env: {
        NODE_ENV: "production",
        APP_ORIGIN: "https://get-on.tech",
        NEXT_PUBLIC_SITE_URL: "https://get-on.tech",
        NEXT_PUBLIC_SUPABASE_URL: "https://proj.supabase.co",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-public",
        SUPABASE_SERVICE_ROLE_KEY: canaries[3],
        OTP_PEPPER: canaries[10],
        AI_WORKER_URL: "https://api.get-on.tech",
        WORKER_SHARED_SECRET: canaries[1],
        RESEND_API_KEY: canaries[2],
        SMTP_HOST: "smtp.example.com",
        SMTP_USER: "mailer",
        SMTP_PASSWORD: canaries[9],
        SMTP_FROM: "no-reply@get-on.tech",
        EMAIL_TRACKING_BASE: "https://track.get-on.tech",
        AI_PROVIDER: "bedrock",
        BEDROCK_REGION: "us-east-1",
        AWS_BEARER_TOKEN_BEDROCK: canaries[0],
        DOMAINS_PROVIDER: "cloudflare",
        CF_SAAS_CNAME_TARGET: "customers.get-on.tech",
        CF_SAAS_ZONE_ID: "zone123",
        CF_API_TOKEN_DOMAINS: canaries[5],
        PAYMENT_PROVIDER: "pesapal",
        PESAPAL_ENV: "live",
        PESAPAL_CONSUMER_KEY: "pk_live_canary",
        PESAPAL_CONSUMER_SECRET: canaries[4],
        PESAPAL_IPN_ID: "ipn-123",
        NEXT_PUBLIC_TURNSTILE_ENABLED: "true",
        NEXT_PUBLIC_TURNSTILE_SITE_KEY: "0x4AAAAAAA_LIVE_SITE_KEY",
        TURNSTILE_SECRET_KEY: canaries[6],
        FORM_TOKEN_SECRET: canaries[7],
        DOWNLOAD_TOKEN_SECRET: "strong-download-secret-32chars",
        MARKETING_TOKEN_SECRET: "strong-mkt-secret-32chars",
        IP_HASH_SALT: "strong-ip-salt-32chars",
        REFERRAL_HASH_SALT: "strong-ref-salt-32chars",
        FIELD_KEYS: '{"1":"00112233445566778899aabbccddeeff"}',
        CRON_SECRET: canaries[8],
      } as unknown as NodeJS.ProcessEnv,
      db: {
        supabaseConnected: true,
        supabaseLatencyMs: 24,
        supabaseError: null,
        emailSettings: {
          email_provider: "auto",
          smtp_host: null,
          smtp_port: 587,
          smtp_secure: false,
          smtp_user: null,
          smtp_from: null,
          smtp_name: null,
        },
        emailSummary: { queued: 0, suppressions: 0, recent_failures: 0 },
        aiSettings: {
          enabled: true,
          images_enabled: true,
          moderation_enabled: true,
          assistant_enabled: true,
          gateway_id: null,
        },
        aiModelsCount: 5,
        aiModelsByProvider: { bedrock: 5 },
        domainHealth: {
          provider: "cloudflare",
          total_requests: 10,
          total_failures: 0,
          consecutive_failures: 0,
          circuit_open: false,
        },
      },
    });

    const serialized = JSON.stringify(result);
    for (const secret of canaries) {
      expect(serialized).not.toContain(secret);
    }
    expect(result.summary.error).toBe(0);
    expect(result.summary.warning).toBe(0);
  });

  it("detects Bedrock regional prefix mismatches and resolves eu-north-1 defaults automatically", () => {
    const mismatch = collectConfigDiagnostics({
      env: {
        NODE_ENV: "production",
        APP_ORIGIN: "https://get-on.tech",
        NEXT_PUBLIC_SITE_URL: "https://get-on.tech",
        AI_PROVIDER: "bedrock",
        BEDROCK_REGION: "eu-north-1",
        AWS_BEARER_TOKEN_BEDROCK: "token-ok",
        BEDROCK_MODEL_QUALITY: "us.anthropic.claude-sonnet-4-5-20250929-v1:0",
      } as unknown as NodeJS.ProcessEnv,
    });
    const mismatchCheck = mismatch.checks.find((c) => c.id === "ai_models_routing");
    expect(mismatchCheck?.status).toBe("error");
    expect(mismatchCheck?.details).toContain('uses "us." instead of "eu."');

    const euHybrid = collectConfigDiagnostics({
      env: {
        NODE_ENV: "production",
        APP_ORIGIN: "https://get-on.tech",
        NEXT_PUBLIC_SITE_URL: "https://get-on.tech",
        AI_PROVIDER: "bedrock",
        BEDROCK_REGION: "eu-north-1",
        AWS_BEARER_TOKEN_BEDROCK: "token-ok",
        WORKER_SHARED_SECRET: "worker-secret-ok",
      } as unknown as NodeJS.ProcessEnv,
    });
    const euCheck = euHybrid.checks.find((c) => c.id === "ai_models_routing");
    expect(euCheck?.status).toBe("ready");
    expect(euCheck?.details).toContain("eu.anthropic.claude-sonnet-4-5-20250929-v1:0");
    expect(euCheck?.details).toContain("eu.anthropic.claude-haiku-4-5-20251001-v1:0");
    expect(euCheck?.details).toContain("@cf/black-forest-labs/flux-1-schnell (Workers AI)");
  });

  it("masks email addresses safely", () => {
    expect(maskEmailAddress("owner@acme.co")).toBe("ow***@acme.co");
    expect(maskEmailAddress("a@b.com")).toBe("a***@b.com");
    expect(maskEmailAddress(null)).toBe("—");
  });
});

describe("/api/admin/diagnostics route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRecordStaffAction.mockResolvedValue("audit-1");
    mockLoadDiagnosticsReport.mockResolvedValue({
      audit: collectConfigDiagnostics({ env: { NODE_ENV: "test" } as unknown as NodeJS.ProcessEnv }),
      db: {
        supabaseConnected: false,
        supabaseLatencyMs: null,
        supabaseError: null,
        emailSettings: null,
        emailSummary: null,
        aiSettings: null,
        aiModelsCount: null,
        aiModelsByProvider: null,
        domainHealth: null,
      },
      recentErrors: { emailFailures: [], aiErrors: [], domainRuns: [] },
    });
  });

  it("rejects non-staff callers on GET with 401", async () => {
    const { StaffError } = await import("@/lib/admin");
    mockRequireStaff.mockRejectedValue(new StaffError("NOT_STAFF"));
    const { GET } = await import("@/app/api/admin/diagnostics/route");

    const res = await GET();
    expect(res.status).toBe(401);
  });

  it("returns report for authenticated staff on GET", async () => {
    mockRequireStaff.mockResolvedValue({
      userId: "staff-1",
      email: "staff@get-on.tech",
      role: "super_admin",
      mfaSatisfied: true,
    });
    const { GET } = await import("@/app/api/admin/diagnostics/route");

    const res = await GET();
    const json = (await res.json()) as { ok: boolean; report?: unknown };
    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.report).toBeDefined();
  });

  it("validates probe name and checks permission for email_send_test on POST", async () => {
    const { StaffError } = await import("@/lib/admin");
    mockRequireStaff.mockResolvedValue({
      userId: "staff-1",
      email: "staff@get-on.tech",
      role: "customer_success",
      mfaSatisfied: true,
    });
    mockRequireStaffAction.mockRejectedValue(new StaffError("STAFF_NOT_ALLOWED"));

    const { POST } = await import("@/app/api/admin/diagnostics/route");

    const badProbeRes = await POST(
      new Request("http://localhost:3000/api/admin/diagnostics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ probe: "invalid_probe" }),
      }),
    );
    expect(badProbeRes.status).toBe(400);

    const forbiddenEmailRes = await POST(
      new Request("http://localhost:3000/api/admin/diagnostics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          probe: "email_send_test",
          testEmailTo: "ops@get-on.tech",
        }),
      }),
    );
    expect(forbiddenEmailRes.status).toBe(403);
  });

  it("runs probes and records staff audit entry on POST", async () => {
    mockRequireStaff.mockResolvedValue({
      userId: "staff-1",
      email: "staff@get-on.tech",
      role: "super_admin",
      mfaSatisfied: true,
    });
    mockRequireStaffAction.mockResolvedValue({
      userId: "staff-1",
      email: "staff@get-on.tech",
      role: "super_admin",
      mfaSatisfied: true,
    });
    mockRunDiagnosticProbes.mockResolvedValue([
      {
        probe: "ai",
        label: "AI Supplier (bedrock)",
        status: "ready",
        latencyMs: 142,
        summary: "model responded (142 ms)",
        detail: "OK",
        checkedAt: new Date().toISOString(),
      },
    ]);

    const { POST } = await import("@/app/api/admin/diagnostics/route");
    const res = await POST(
      new Request("http://localhost:3000/api/admin/diagnostics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ probe: "ai" }),
      }),
    );

    const json = (await res.json()) as {
      ok: boolean;
      results: Array<{ probe: string; status: string }>;
    };
    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.results[0]).toMatchObject({ probe: "ai", status: "ready" });
    expect(mockRecordStaffAction).toHaveBeenCalledWith(
      expect.objectContaining({
        targetType: "platform_diagnostics",
        targetId: "ai",
      }),
    );
  });
});
