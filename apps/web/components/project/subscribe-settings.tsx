"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, MailPlus } from "lucide-react";
import { AppPage } from "@/components/app/app-page";
import { PageHeader } from "@/components/app/page-header";
import { AppCard } from "@/components/app/card";
import { InfoBox } from "@/components/app/info-box";
import { SettingsSection } from "@/components/app/settings-section";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import {
  SUBSCRIBE_DESIGN_OPTIONS,
  SUBSCRIBE_LAYOUT_OPTIONS,
  type SubscribeDesign,
  type SubscribeLayout,
  type SubscribeSettings as SubscribeSettingsType,
} from "@/lib/subscribe/types";
import { saveSubscribeSettingsAction } from "@/app/dashboard/(shell)/projects/[projectId]/subscribers/actions";

export type SubscribeFormPage = {
  pageId: string;
  pageTitle: string;
  path: string;
  blockId: string;
};

export function SubscribeSettings({
  projectId,
  projectName,
  teamName,
  initialSettings,
  formPages,
  active,
}: {
  projectId: string;
  projectName: string;
  teamName: string;
  initialSettings: SubscribeSettingsType;
  formPages: SubscribeFormPage[];
  active: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [settings, setSettings] = React.useState(initialSettings);
  const [dirty, setDirty] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  const enabledCount =
    Number(settings.showName) + Number(settings.showEmail) + Number(settings.showPhone);

  function update(patch: Partial<SubscribeSettingsType>) {
    setSettings((current) => ({ ...current, ...patch }));
    setDirty(true);
  }

  function toggleField(field: "showName" | "showEmail" | "showPhone", nextValue: boolean) {
    if (!nextValue && enabledCount <= 1) {
      toast("Keep at least one field selected (Name, Email, or Phone).", "error");
      return;
    }
    update({ [field]: nextValue } as Partial<SubscribeSettingsType>);
  }

  async function save() {
    setSaving(true);
    const res = await saveSubscribeSettingsAction(projectId, settings);
    setSaving(false);
    if (!res.ok) {
      toast(res.error, "error");
      return;
    }
    setSettings(res.settings);
    setDirty(false);
    toast("Subscription defaults saved.", "success");
    router.refresh();
  }

  return (
    <AppPage>
      <PageHeader
        breadcrumbs={[
          { label: teamName, href: "/dashboard" },
          { label: projectName, href: `/dashboard/projects/${projectId}` },
          { label: "Plugins", href: `/dashboard/projects/${projectId}/plugins` },
          { label: "Subscriptions" },
        ]}
        title="Subscriptions"
        description="Choose default form fields, layout, and style for subscribe sections added to your pages."
        actions={
          active ? (
            <Link
              href={`/dashboard/projects/${projectId}/subscribers`}
              className={buttonVariants({ variant: "secondary", size: "md" })}
            >
              <MailPlus size={18} strokeWidth={1.75} aria-hidden />
              Open subscribers
            </Link>
          ) : null
        }
      />

      {!active ? (
        <InfoBox variant="info">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>The Subscriptions plugin is off.</span>
            <Link
              href={`/dashboard/projects/${projectId}/plugins?enable=subscribe`}
              className={buttonVariants({ variant: "primary", size: "sm" })}
            >
              Turn on
            </Link>
          </div>
        </InfoBox>
      ) : (
        <>
          <AppCard className="p-6">
            <SettingsSection
              title="Default form fields"
              description="Ask visitors for Name, Email, Phone, or any combination. You can also customize fields on individual forms inside the page editor."
            >
              <div className="flex flex-col gap-3">
                <Switch
                  checked={settings.showName}
                  onCheckedChange={(checked) => toggleField("showName", checked)}
                  label="Ask for Name"
                  description="Include a full name field on subscribe forms."
                />
                <Switch
                  checked={settings.showEmail}
                  onCheckedChange={(checked) => toggleField("showEmail", checked)}
                  label="Ask for Email"
                  description="Recommended if you plan to send email campaigns."
                />
                <Switch
                  checked={settings.showPhone}
                  onCheckedChange={(checked) => toggleField("showPhone", checked)}
                  label="Ask for Phone"
                  description="Capture phone numbers alongside or instead of email."
                />
              </div>
            </SettingsSection>

            <SettingsSection
              title="Default layout & visual design"
              description="Pre-selected when adding new subscribe patterns in the editor or AI builder."
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="sub-default-layout">Layout pattern</Label>
                  <select
                    id="sub-default-layout"
                    value={settings.defaultLayout}
                    onChange={(e) =>
                      update({ defaultLayout: e.target.value as SubscribeLayout })
                    }
                    className="mt-1.5 h-11 w-full rounded-input border-[1.5px] border-border-strong bg-surface px-3 text-sm font-medium text-text outline-none focus:border-primary"
                  >
                    {SUBSCRIBE_LAYOUT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label htmlFor="sub-default-design">Visual design</Label>
                  <select
                    id="sub-default-design"
                    value={settings.defaultDesign}
                    onChange={(e) =>
                      update({ defaultDesign: e.target.value as SubscribeDesign })
                    }
                    className="mt-1.5 h-11 w-full rounded-input border-[1.5px] border-border-strong bg-surface px-3 text-sm font-medium text-text outline-none focus:border-primary"
                  >
                    {SUBSCRIBE_DESIGN_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </SettingsSection>

            <SettingsSection
              title="Button & confirmation copy"
              description="Default wording shown on subscribe buttons and after a visitor joins."
            >
              <Label htmlFor="sub-btn-label">Button label</Label>
              <Input
                id="sub-btn-label"
                className="mt-1.5"
                maxLength={40}
                value={settings.submitLabel}
                onChange={(e) => update({ submitLabel: e.target.value })}
              />

              <Label htmlFor="sub-success-msg" className="mt-4">
                Confirmation message
              </Label>
              <Textarea
                id="sub-success-msg"
                className="mt-1.5 min-h-[88px]"
                maxLength={200}
                value={settings.successMessage}
                onChange={(e) => update({ successMessage: e.target.value })}
              />
            </SettingsSection>

            <SettingsSection
              title="Email sender name"
              description="The display name shown in subscribers' inboxes when you send campaigns."
            >
              <Label htmlFor="sub-from-name" optional>
                From name
              </Label>
              <Input
                id="sub-from-name"
                className="mt-1.5"
                maxLength={80}
                value={settings.fromName}
                onChange={(e) => update({ fromName: e.target.value })}
                placeholder={projectName}
              />
              <p className="mt-1.5 text-xs text-text-muted">
                Leave blank to send campaigns using your website name ({projectName}).
              </p>
            </SettingsSection>

            <SettingsSection
              title="Subscribe forms on your website"
              description="Pages that currently contain a subscribe form section."
            >
              {formPages.length === 0 ? (
                <div className="rounded-app-card border border-dashed border-border-strong p-6 text-center">
                  <p className="text-base text-text-muted">
                    No subscribe forms added yet. Open the page editor to add one.
                  </p>
                  <Link
                    href={`/dashboard/projects/${projectId}/pages`}
                    className={cn(buttonVariants({ variant: "primary", size: "md" }), "mt-4")}
                  >
                    Go to pages
                  </Link>
                </div>
              ) : (
                <ul className="flex flex-col gap-2">
                  {formPages.map((page) => (
                    <li
                      key={`${page.pageId}-${page.blockId}`}
                      className="flex flex-wrap items-center gap-2 rounded-input border border-border px-3 py-2.5"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block text-[15px] font-semibold text-text">
                          {page.pageTitle}
                        </span>
                        <span className="block truncate text-[13px] text-text-muted">
                          {page.path}
                        </span>
                      </span>
                      <Link
                        href={`/dashboard/projects/${projectId}/pages/${page.pageId}?block=${page.blockId}`}
                        className={buttonVariants({ variant: "secondary", size: "sm" })}
                      >
                        Edit form
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </SettingsSection>
          </AppCard>

          <div className="sticky bottom-0 z-20 mt-6 flex flex-wrap items-center justify-end gap-3 border-t border-border bg-app-bg/95 py-3 backdrop-blur">
            {dirty ? <p className="mr-auto text-sm text-text-muted">You have unsaved changes.</p> : null}
            <Button
              variant="secondary"
              size="md"
              onClick={() => {
                setSettings(initialSettings);
                setDirty(false);
              }}
              disabled={!dirty}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="md"
              onClick={() => void save()}
              loading={saving}
              loadingLabel="Saving..."
              disabled={!dirty}
            >
              <Check size={18} strokeWidth={1.75} aria-hidden />
              Save changes
            </Button>
          </div>
        </>
      )}
    </AppPage>
  );
}
