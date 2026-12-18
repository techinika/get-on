"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import type { AssistantDockProps } from "@/components/agent/assistant-dock";
import { useRouter } from "next/navigation";
import {
  addressFromName,
  normalizeAddress,
  validateAddress,
} from "@/lib/address";
import { friendlyError } from "@/lib/errors";
import { parseDesignPrefs } from "@/lib/ai/design-prefs";
import { StepAbout } from "./step-about";
import { StepBusinessName } from "./step-business-name";
import { StepBusinessType } from "./step-business-type";
import { StepContact } from "./step-contact";
import { StepDesign } from "./step-design";
import type { DesignLookPreview } from "./design-actions";
import { StepReview } from "./step-review";
import { StepStart, type TemplateChoice } from "./step-start";
import {
  DEFAULT_STATE,
  STEP_META,
  TOTAL_STEPS,
  type AddressStatusState,
  type StartChoice,
  type WizardState,
} from "./types";
import { WizardActions, WizardProgress, WizardTopBar } from "./wizard-chrome";

const STORAGE_KEY = "get-on-wizard";
const AssistantDock = dynamic(
  () =>
    import("@/components/agent/assistant-dock").then((m) => m.AssistantDock),
  { ssr: false },
);
const ADDRESS_CHECK_DEBOUNCE_MS = 400;

function clampStep(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 1;
  return Math.min(TOTAL_STEPS, Math.max(1, Math.round(value)));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function toAddressStatus(data: unknown): AddressStatusState {
  if (isRecord(data)) {
    if (data.status === "available") return { status: "available" };
    if (data.status === "taken") {
      const suggestions = Array.isArray(data.suggestions)
        ? data.suggestions
            .filter((item): item is string => typeof item === "string")
            .slice(0, 3)
        : [];
      return { status: "taken", suggestions };
    }
    if (data.status === "invalid") {
      return {
        status: "invalid",
        reason:
          typeof data.reason === "string" && data.reason
            ? data.reason
            : "Please try a different web address.",
      };
    }
  }
  return {
    status: "invalid",
    reason: "We could not check that right now. Please try again.",
  };
}

function restoredState(): WizardState | null {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    return {
      ...DEFAULT_STATE,
      ...parsed,
      step: clampStep(parsed.step),
      contact: {
        ...DEFAULT_STATE.contact,
        ...(isRecord(parsed.contact) ? parsed.contact : {}),
      },
      includeContactForm:
        typeof parsed.includeContactForm === "boolean"
          ? parsed.includeContactForm
          : DEFAULT_STATE.includeContactForm,
      includeSubscribeForm:
        typeof parsed.includeSubscribeForm === "boolean"
          ? parsed.includeSubscribeForm
          : DEFAULT_STATE.includeSubscribeForm,
      subscribeFields: isRecord(parsed.subscribeFields)
        ? {
            showName: Boolean(parsed.subscribeFields.showName),
            showEmail: parsed.subscribeFields.showEmail !== false,
            showPhone: Boolean(parsed.subscribeFields.showPhone),
          }
        : DEFAULT_STATE.subscribeFields,
      templateSlug:
        typeof parsed.templateSlug === "string" ? parsed.templateSlug : null,
      designPrefs: parseDesignPrefs(parsed.designPrefs),
      designBrief:
        typeof parsed.designBrief === "string"
          ? parsed.designBrief.slice(0, 400)
          : DEFAULT_STATE.designBrief,
      designLookIndex:
        typeof parsed.designLookIndex === "number" &&
        Number.isFinite(parsed.designLookIndex)
          ? parsed.designLookIndex
          : null,
      designLookName:
        typeof parsed.designLookName === "string"
          ? parsed.designLookName.slice(0, 80)
          : null,
      addressStatus: DEFAULT_STATE.addressStatus,
    };
  } catch {
    return null;
  }
}

export function Wizard({
  assistant,
  templates,
  initialTemplateSlug,
  planName = "Free",
  maxWebsites = 1,
}: {
  assistant?: Pick<
    AssistantDockProps,
    "role" | "userId" | "planId" | "teamName" | "credits"
  >;
  templates: TemplateChoice[];
  initialTemplateSlug: string | null;
  planName?: string;
  maxWebsites?: number | null;
}) {
  const router = useRouter();
  const [chat, setChat] = React.useState<{ id: string; brief: string } | null>(
    null,
  );
  const [chatOpen, setChatOpen] = React.useState(false);
  const [chatTab, setChatTab] =
    React.useState<AssistantDockProps["tab"]>("assistant");
  const [chatWidth, setChatWidth] = React.useState(400);
  const [opening, setOpening] = React.useState(false);
  const [chatError, setChatError] = React.useState(false);
  const [state, setState] = React.useState<WizardState>(() => ({
    ...DEFAULT_STATE,
    startChoice: initialTemplateSlug ? "template" : DEFAULT_STATE.startChoice,
    templateSlug: initialTemplateSlug,
  }));
  const [hydrated, setHydrated] = React.useState(false);
  const [checkNonce, setCheckNonce] = React.useState(0);
  const [checkedKey, setCheckedKey] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [limitReached, setLimitReached] = React.useState(false);
  const [designLooks, setDesignLooks] = React.useState<DesignLookPreview[]>([]);
  const [designLooksStale, setDesignLooksStale] = React.useState(false);
  const headingRef = React.useRef<HTMLHeadingElement>(null);
  const prevStepRef = React.useRef<number | null>(null);

  const effectiveAddress = state.customAddress
    ? normalizeAddress(state.customAddressValue)
    : addressFromName(state.name);

  // Restore any saved draft once, after mount (sessionStorage is client-only;
  // reading it during render would break SSR hydration). Passing the identical
  // DEFAULT_STATE reference is a no-op bail-out.
  React.useEffect(() => {
    const restored = restoredState();
    const next = restored ?? DEFAULT_STATE;
    const safeStep =
      next.step === 5 && next.startChoice !== "ai" ? 4 : next.step;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time sync from sessionStorage
    setState(
      initialTemplateSlug
        ? {
            ...next,
            step: safeStep,
            startChoice: "template",
            templateSlug: initialTemplateSlug,
          }
        : { ...next, step: safeStep },
    );
    setHydrated(true);
  }, [initialTemplateSlug]);

  React.useEffect(() => {
    if (!hydrated) return;
    try {
      window.sessionStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ ...state, address: effectiveAddress }),
      );
    } catch {
      // Storage may be full or blocked; the wizard still works without it.
    }
  }, [state, hydrated, effectiveAddress]);

  React.useEffect(() => {
    if (prevStepRef.current !== null && prevStepRef.current !== state.step) {
      headingRef.current?.focus();
    }
    prevStepRef.current = state.step;
  }, [state.step]);

  // Debounced availability check. The displayed status is derived during
  // render; this effect only fetches and stores the latest result.
  const checkKey = `${checkNonce}:${effectiveAddress}`;
  React.useEffect(() => {
    if (!hydrated) return;
    const candidate = effectiveAddress;
    if (!candidate || !validateAddress(candidate).ok || checkedKey === checkKey)
      return;

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetch(`/api/address?q=${encodeURIComponent(candidate)}`, {
        signal: controller.signal,
      })
        .then(async (response) => {
          if (controller.signal.aborted) return;
          const data: unknown = await response.json();
          if (controller.signal.aborted) return;
          setState((prev) => ({
            ...prev,
            addressStatus: toAddressStatus(data),
          }));
          setCheckedKey(checkKey);
        })
        .catch(() => {
          // Aborted (stale) or offline; keep the current status.
        });
    }, ADDRESS_CHECK_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [effectiveAddress, hydrated, checkNonce, checkedKey, checkKey]);

  let addressStatus: AddressStatusState;
  if (!effectiveAddress) {
    addressStatus = { status: "idle" };
  } else {
    const local = validateAddress(effectiveAddress);
    if (!local.ok) {
      addressStatus = {
        status: "invalid",
        reason: local.reason ?? "Please try a different web address.",
      };
    } else if (checkedKey === checkKey) {
      addressStatus = state.addressStatus;
    } else {
      addressStatus = { status: "checking" };
    }
  }

  const hasDesignStep = state.startChoice === "ai";
  async function continueWithAssistant() {
    const brief = JSON.stringify({
      wizardBrief: {
        name: state.name,
        address: effectiveAddress,
        businessType: state.businessType,
        about: state.about,
        style:
          state.designPrefs.styles.join(", ") ||
          state.designLookName ||
          undefined,
        designPrefs: state.designPrefs,
        designBrief: state.designBrief,
        designLookIndex: state.designLookIndex ?? undefined,
        contact: state.contact,
        includeContactForm: state.includeContactForm,
        includeSubscribeForm: state.includeSubscribeForm,
        showcase:state.showcase,
        subscribeFields: state.subscribeFields,
      },
    });
    if (chat?.brief === brief) {
      setChatOpen(true);
      return;
    }
    setOpening(true);
    setChatError(false);
    try {
      const res = await fetch("/api/agent/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: brief,
      });
      if (!res.ok) throw new Error();
      const { conversation } = await res.json();
      setChat({ id: conversation.id, brief });
      setChatOpen(true);
    } catch {
      setChatError(true);
    } finally {
      setOpening(false);
    }
  }
  const [quote, setQuote] = React.useState<{
    budget: number;
    plugins: string[];
    pages: number;
  } | null>(null);
  const [quoteFailed, setQuoteFailed] = React.useState(false);
  const [quoteAttempt, setQuoteAttempt] = React.useState(0);
  const requestKey = React.useRef("");
  React.useEffect(() => {
    if (!hasDesignStep || state.step !== 7) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setQuote(null);
      setQuoteFailed(false);
      void fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          ...state,
          logoData: undefined,
          address: effectiveAddress,
          quote: true,
        }),
      })
        .then(async (response) => {
          if (!response.ok) throw new Error();
          const result = await response.json();
          if (!controller.signal.aborted) setQuote(result);
        })
        .catch(() => {
          if (!controller.signal.aborted) setQuoteFailed(true);
        });
    }, 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [hasDesignStep, state, effectiveAddress, quoteAttempt]);
  const visibleSteps = hasDesignStep
    ? [1, 2, 3, 4, 5, 6, 7]
    : [1, 2, 3, 4, 6, 7];
  const displayStep = Math.max(1, visibleSteps.indexOf(state.step) + 1);
  const displayTotal = visibleSteps.length;

  const nextStep = (step: number) =>
    step === 4 && !hasDesignStep ? 6 : step + 1;
  const previousStep = (step: number) =>
    step === 6 && !hasDesignStep ? 4 : step - 1;

  const setStep = (step: number) => {
    setQuote(null);
    setSubmitError(null);
    setState((prev) => ({ ...prev, step: clampStep(step) }));
  };

  const canContinue =
    state.step === 1
      ? state.name.trim().length > 0 && addressStatus.status === "available"
      : state.step === 2
        ? state.businessType.trim().length > 0
        : state.step === 7
          ? !limitReached && (!hasDesignStep || quote !== null)
          : true;

  const handleContinue = () => {
    if (!canContinue) return;
    if (state.step === 7) {
      void createProject();
      return;
    }
    setStep(nextStep(state.step));
  };

  const handleSkip = () => setStep(nextStep(state.step));

  const saveAndExit = () => {
    try {
      window.sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage failures.
    }
    router.push("/dashboard");
  };

  const selectSuggestion = (value: string) => {
    setSubmitError(null);
    setState((prev) => ({
      ...prev,
      customAddress: true,
      customAddressValue: value,
    }));
    setCheckNonce((nonce) => nonce + 1);
  };

  async function createProject() {
    if (!requestKey.current) {
      requestKey.current = crypto.randomUUID();
      try {
        const key = `${STORAGE_KEY}:request:${effectiveAddress}`;
        requestKey.current =
          window.sessionStorage.getItem(key) || requestKey.current;
        window.sessionStorage.setItem(key, requestKey.current);
      } catch {
        /* Keep the same key in memory if storage is unavailable. */
      }
    }
    setSubmitting(true);
    setSubmitError(null);
    setLimitReached(false);
    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestKey: requestKey.current,
          budget: quote?.budget,
          name: state.name.trim(),
          address: effectiveAddress,
          about: state.about,
          businessType: state.businessType,
          startChoice: state.startChoice,
          ...(state.startChoice === "template" && state.templateSlug
            ? { templateSlug: state.templateSlug }
            : {}),
          contact: {
            phone: state.contact.phone.trim(),
            email: state.contact.email.trim(),
            address: state.contact.address.trim(),
          },
          includeContactForm: state.includeContactForm,
          includeSubscribeForm: state.includeSubscribeForm,
          showcase:state.showcase,
          ...(state.includeSubscribeForm
            ? { subscribeFields: state.subscribeFields }
            : {}),
          ...(state.startChoice === "ai"
            ? {
                designPrefs: state.designPrefs,
                designBrief: state.designBrief,
                designLookIndex: state.designLookIndex,
              }
            : {}),
          ...(state.logoData ? { logoData: state.logoData } : {}),
        }),
      });
      const data: unknown = await response.json().catch(() => null);

      if (
        response.ok &&
        isRecord(data) &&
        isRecord(data.project) &&
        typeof data.project.id === "string"
      ) {
        try {
          window.sessionStorage.removeItem(STORAGE_KEY);
          window.sessionStorage.removeItem(
            `${STORAGE_KEY}:request:${effectiveAddress}`,
          );
        } catch {
          // Ignore storage failures.
        }
        const ai = isRecord(data.ai) ? data.ai : null;
        const aiStatus = ai && typeof ai.status === "string" ? ai.status : null;
        const aiCode = ai && typeof ai.code === "string" ? ai.code : null;
        const query =
          aiStatus === "failed" || aiStatus === "fallback"
            ? `?ai=failed${aiCode ? `&code=${encodeURIComponent(aiCode)}` : ""}`
            : aiStatus === "ready"
              ? "?ai=ready"
              : "";
        router.push(`/dashboard/projects/${data.project.id}${query}`);
        return;
      }

      const code =
        isRecord(data) && typeof data.error === "string"
          ? data.error
          : "UNKNOWN";

      if (code === "SUBDOMAIN_TAKEN") {
        setState((prev) => ({
          ...prev,
          step: 1,
          customAddress: true,
          customAddressValue: effectiveAddress,
        }));
        setCheckNonce((nonce) => nonce + 1);
        return;
      }

      if (code === "LIMIT_WEBSITES_REACHED") {
        setLimitReached(true);
        return;
      }

      setSubmitError(friendlyError(code));
    } catch {
      setSubmitError(friendlyError("NETWORK_ERROR"));
    } finally {
      setSubmitting(false);
    }
  }

  const meta = STEP_META[state.step - 1];

  return (
    <div className="flex min-h-screen flex-col bg-bg">
      <WizardTopBar onExit={saveAndExit} />
      {assistant && chat && (
        <AssistantDock
          key={chat.id}
          {...assistant}
          initialConversationId={chat.id}
          projectId={null}
          projectName={state.name}
          open={chatOpen}
          enabled
          tab={chatTab}
          width={chatWidth}
          onWidthChange={setChatWidth}
          onTabChange={setChatTab}
          onClose={() => setChatOpen(false)}
          onGenerated={(id) => {
            try {
              window.sessionStorage.removeItem(STORAGE_KEY);
            } catch {}
            router.push(`/dashboard/projects/${id}`);
          }}
        />
      )}
      <WizardProgress step={displayStep} totalSteps={displayTotal} />

      <main className="mx-auto w-full max-w-[560px] px-6 pb-24 pt-8 md:pb-16 md:pt-16">
        <div key={state.step} className="animate-step-in">
          <p className="text-sm text-text-muted">
            Step {displayStep} of {displayTotal}
          </p>
          <h1 ref={headingRef} tabIndex={-1} className="mt-2 text-h1">
            {meta.title}
          </h1>
          <p className="mt-2 text-base text-text-muted">{meta.sub}</p>
          {assistant && (
            <button
              type="button"
              onClick={continueWithAssistant}
              disabled={opening || submitting}
              className="mt-2 min-h-11 text-sm font-semibold text-primary underline"
            >
              Continue with the assistant
            </button>
          )}
          {chatError && (
            <p role="alert">Couldn’t open the assistant. Please try again.</p>
          )}

          <div className="mt-8">
            {state.step === 1 ? (
              <StepBusinessName
                name={state.name}
                onNameChange={(name) => setState((prev) => ({ ...prev, name }))}
                effectiveAddress={effectiveAddress}
                customAddress={state.customAddress}
                customAddressValue={state.customAddressValue}
                addressStatus={addressStatus}
                onToggleCustom={() =>
                  setState((prev) => ({
                    ...prev,
                    customAddress: !prev.customAddress,
                    customAddressValue: prev.customAddress
                      ? prev.customAddressValue
                      : prev.customAddressValue || effectiveAddress,
                  }))
                }
                onCustomAddressChange={(customAddressValue) =>
                  setState((prev) => ({ ...prev, customAddressValue }))
                }
                onSelectSuggestion={selectSuggestion}
              />
            ) : null}

            {state.step === 2 ? (
              <StepBusinessType
                value={state.businessType}
                onChange={(businessType) =>
                  setState((prev) => ({ ...prev, businessType }))
                }
              />
            ) : null}

            {state.step === 3 ? (
              <StepAbout
                value={state.about}
                onChange={(about) => setState((prev) => ({ ...prev, about }))}
              />
            ) : null}

            {state.step === 4 ? (
              <StepStart
                value={state.startChoice}
                onChange={(startChoice: StartChoice) =>
                  setState((prev) => ({
                    ...prev,
                    startChoice,
                    templateSlug:
                      startChoice === "template"
                        ? (prev.templateSlug ?? templates[0]?.slug ?? null)
                        : prev.templateSlug,
                  }))
                }
                templates={templates}
                templateSlug={state.templateSlug}
                onTemplateChange={(templateSlug) =>
                  setState((prev) => ({ ...prev, templateSlug }))
                }
              />
            ) : null}

            {state.step === 5 ? (
              <StepDesign
                name={state.name.trim()}
                businessType={state.businessType}
                about={state.about}
                prefs={state.designPrefs}
                brief={state.designBrief}
                looks={designLooks}
                looksStale={designLooksStale}
                selectedIndex={state.designLookIndex}
                onPrefsChange={(designPrefs) =>
                  setState((prev) => ({ ...prev, designPrefs }))
                }
                onBriefChange={(designBrief) =>
                  setState((prev) => ({ ...prev, designBrief }))
                }
                onLooksChange={setDesignLooks}
                onLooksStaleChange={setDesignLooksStale}
                onSelectLook={(designLookIndex, designLookName) =>
                  setState((prev) => ({
                    ...prev,
                    designLookIndex,
                    designLookName,
                  }))
                }
              />
            ) : null}

            {state.step === 6 ? (
              <StepContact
                contact={state.contact}
                onContactChange={(contact) =>
                  setState((prev) => ({ ...prev, contact }))
                }
                logoData={state.logoData}
                logoError={state.logoError}
                onLogoChange={(logoData) =>
                  setState((prev) => ({ ...prev, logoData }))
                }
                onLogoError={(logoError) =>
                  setState((prev) => ({ ...prev, logoError }))
                }
                includeContactForm={state.includeContactForm}
                onIncludeContactFormChange={(includeContactForm) =>
                  setState((prev) => ({ ...prev, includeContactForm }))
                }
                includeSubscribeForm={state.includeSubscribeForm}
                onIncludeSubscribeFormChange={(includeSubscribeForm) =>
                  setState((prev) => ({ ...prev, includeSubscribeForm }))
                }
                subscribeFields={state.subscribeFields}
                onSubscribeFieldsChange={(subscribeFields) =>
                  setState((prev) => ({ ...prev, subscribeFields }))
                }
              />
            ) : null}

            {state.step===6 && hasDesignStep && <label className="mt-5 flex min-h-11 items-center gap-2">
              <input type="checkbox" checked={state.showcase??/showcase|product catalog|portfolio gallery/i.test(`${state.about} ${state.designBrief}`)} onChange={event=>{const showcase=event.target.checked;setState(prev=>({...prev,showcase}));}}/>
              Show a collection of products or projects
            </label>}
            {state.step === 7 ? (
              <StepReview
                name={state.name.trim()}
                address={effectiveAddress}
                businessType={state.businessType}
                startChoice={state.startChoice}
                includeContactForm={quote?quote.plugins.includes("contact"):state.includeContactForm}
                includeSubscribeForm={quote?quote.plugins.includes("subscribe"):state.includeSubscribeForm}
                subscribeFields={state.subscribeFields}
                designLookName={state.designLookName}
                designBrief={state.designBrief}
                submitError={submitError}
                limitReached={limitReached}
                planName={planName}
                maxWebsites={maxWebsites}
                onEditStep={setStep}
              />
            ) : null}
            {state.step === 7 && hasDesignStep && (
              <div role="status" className="mt-4 text-sm">
                {quote ? (
                  <p>
                    {quote.pages} {quote.pages===1?"page":"pages"} · Up to {quote.budget} credits.{" "}
                    {quote.plugins.length
                      ? `Features: ${quote.plugins.join(", ")}. `
                      : "No extra features. "}
                    We’ll write your draft in the background.
                    {((state.includeContactForm && !quote.plugins.includes("contact")) || (state.includeSubscribeForm && !quote.plugins.includes("subscribe")) || (state.showcase && !quote.plugins.includes("showcase"))) && " Some features aren’t available with your role or plan. You can change your selection before creating the draft."}
                  </p>
                ) : quoteFailed ? (
                  <button
                    type="button"
                    className="underline"
                    onClick={() => setQuoteAttempt((n) => n + 1)}
                  >
                    Couldn’t estimate credits. Try again
                  </button>
                ) : (
                  "Checking your design and credits…"
                )}
              </div>
            )}
          </div>

          {meta.skippable ? (
            <div className="mt-4 text-center">
              <button
                type="button"
                onClick={handleSkip}
                className="inline-flex min-h-11 items-center text-sm text-text-muted underline underline-offset-2 hover:text-text"
              >
                Skip this step
              </button>
            </div>
          ) : null}
        </div>

        <WizardActions
          showBack={state.step > 1 && !limitReached && !submitting}
          onBack={() => setStep(previousStep(state.step))}
          onContinue={handleContinue}
          continueDisabled={!canContinue}
          continueLabel={state.step === 7 ? "Create my website" : "Continue"}
          continueLoading={submitting}
          continueLoadingLabel={
            state.startChoice === "ai"
              ? "Writing your pages..."
              : "Setting up your website..."
          }
        />
      </main>
    </div>
  );
}
