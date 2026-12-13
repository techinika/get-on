import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Eye } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { Card } from "@/components/ui/card";
import { AppPage } from "@/components/app/app-page";
import { RenderPage, SiteRoot, SiteHeader, SiteFooter } from "@get-on/renderer";
import { migrateContent, migrateV4ToV5 } from "@get-on/blocks";
import { builtinImageMap } from "@get-on/templates";
import { parseTheme } from "@/lib/publishing/build-input";
import { getCurrentTeam } from "@/lib/team";
import { editorV3Enabled } from "@/lib/editor/flags";
import { publicMediaUrl } from "@/lib/media";
import { EditorShell } from "./editor/editor-shell";
import { AiSectionComposer } from "./ai-section-composer";
import { PageTextEditor, type PageTextField } from "./page-text-editor";
import { collectTemplateSlots, type PageRow } from "@/lib/ai/template-slots";
import { extractSubscribeData, loadProjectActivePluginIds } from "@/lib/subscribe/store";
import { parseDesignPrefs } from "@/lib/ai/design-prefs";
import { extractRawPromptTuning, parsePromptTuning } from "@/lib/ai/prompt-tuning";

type Params = { params: Promise<{ projectId: string; pageId: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { projectId, pageId } = await params;
  const supabase = await createClient();
  const { data: page } = await supabase
    .from("pages")
    .select("title")
    .eq("id", pageId)
    .eq("project_id", projectId)
    .maybeSingle();
  const title = typeof page?.title === "string" ? page.title.trim() : "";
  return {
    title: title ? `Edit ${title}` : "Page editor",
  };
}

export default async function PageEditorPage({ params }: Params) {
  const { projectId, pageId } = await params;
  const [current, supabase] = await Promise.all([getCurrentTeam(), createClient()]);

  const [{ data: project }, { data: pageData }, { data: settingsRow }] =
    await Promise.all([
      supabase
        .from("projects")
        .select("id, subdomain, settings, name")
        .eq("id", projectId)
        .maybeSingle(),
      supabase
        .from("pages")
        .select("id, project_id, title, path, blocks, revision, show_in_menu, seo_title, seo_description")
        .eq("id", pageId)
        .eq("project_id", projectId)
        .maybeSingle(),
      supabase
        .from("project_settings")
        .select("theme, tagline, address_parts, brand_voice, design_prefs")
        .eq("project_id", projectId)
        .maybeSingle(),
    ]);

  const page = pageData as
    | {
        id: string;
        project_id: string;
        title: string;
        path: string;
        blocks: unknown;
        revision?: number;
        show_in_menu?: boolean | null;
        seo_title?: string | null;
        seo_description?: string | null;
      }
    | null;
  if (!page || !project) {
    notFound();
  }

  const content = migrateContent(page.blocks);
  const settingsRecord = (settingsRow as {
    theme?: unknown;
    tagline?: string | null;
    address_parts?: Record<string, unknown> | null;
    brand_voice?: Record<string, unknown> | null;
    design_prefs?: Record<string, unknown> | null;
  } | null) ?? null;
  const theme = parseTheme(settingsRecord?.theme);
  const projectSettings =
    project.settings && typeof project.settings === "object"
      ? (project.settings as Record<string, unknown>)
      : {};
  const { rawTuning } = extractRawPromptTuning(settingsRecord?.brand_voice);
  const initialPromptTuning = parsePromptTuning(rawTuning, {
    designPrefs: parseDesignPrefs(settingsRecord?.design_prefs),
    templateSlug: typeof projectSettings.templateSlug === "string" ? projectSettings.templateSlug : null,
  });
  const contact = projectSettings.contact as
    | { phone?: string; email?: string; address?: string }
    | undefined;
  const addressParts =
    settingsRecord?.address_parts && typeof settingsRecord.address_parts === "object"
      ? settingsRecord.address_parts
      : null;
  const formattedAddressParts = addressParts
    ? [addressParts.street, addressParts.city, addressParts.region, addressParts.postal, addressParts.country]
        .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
        .map((v) => v.trim())
        .join(", ")
    : undefined;
  const resolvedAddress =
    typeof contact?.address === "string" && contact.address.trim()
      ? contact.address
      : formattedAddressParts || undefined;
  const socialLinks = Array.isArray(projectSettings.socialLinks)
    ? (projectSettings.socialLinks as { network?: string; url?: string }[])
        .filter((link) => typeof link?.url === "string" && typeof link?.network === "string")
        .map((link) => ({ network: String(link.network), url: String(link.url) }))
    : undefined;
  const hours = typeof projectSettings.hours === "string" ? projectSettings.hours : undefined;
  const businessType = typeof projectSettings.businessType === "string" ? projectSettings.businessType : undefined;
  const tagline =
    typeof settingsRecord?.tagline === "string" && settingsRecord.tagline.trim()
      ? settingsRecord.tagline
      : typeof projectSettings.tagline === "string"
        ? projectSettings.tagline
        : undefined;

  const canEdit = Boolean(current && ["owner", "admin", "editor"].includes(current.team.role));
  const activePlugins = await loadProjectActivePluginIds(supabase, projectId, projectSettings);
  const subscribeDefaults = extractSubscribeData(projectSettings).settings;
  if (editorV3Enabled() && canEdit) {
    const [{ data: pagesData }, { data: mediaData }] = await Promise.all([
      supabase
        .from("pages")
        .select("id, title, path, is_homepage, is_hidden, show_in_menu")
        .eq("project_id", projectId)
        .order("position", { ascending: true }),
      supabase
        .from("media")
        .select("id, path, mime, width, height, alt")
        .eq("project_id", projectId)
        .is("deleted_at", null),
    ]);
    const nav = (pagesData ?? [])
      .filter((item) => !item.is_hidden && item.show_in_menu !== false)
      .map((item) => ({
        pageId: String(item.id),
        label: String(item.title),
        href: item.is_homepage || item.path === "" ? "/" : `/${String(item.path).replace(/^\//, "")}`,
      }));
    const media: Array<[string, { src: string; width?: number; height?: number; alt?: string; mime?: string | null }]> = (
      mediaData ?? []
    ).map((item) => [
      String(item.id),
      {
        src: publicMediaUrl(String(item.path)),
        width: item.width ? Number(item.width) : undefined,
        height: item.height ? Number(item.height) : undefined,
        alt: item.alt ? String(item.alt) : undefined,
        mime: item.mime ? String(item.mime) : null,
      },
    ]);
    for (const [id, image] of builtinImageMap()) media.push([id, image]);

    return (
      <EditorShell
        projectId={projectId}
        pageId={pageId}
        title={page.title}
        initialShowInMenu={page.show_in_menu !== false}
        initialSeoTitle={page.seo_title ?? ""}
        initialSeoDescription={page.seo_description ?? ""}
        initialContent={migrateV4ToV5(page.blocks)}
        revision={Number(page.revision ?? 0)}
        theme={theme}
        business={{
          name: String(project.name),
          tagline,
          businessType,
          phone: typeof contact?.phone === "string" ? contact.phone : undefined,
          email: typeof contact?.email === "string" ? contact.email : undefined,
          address: resolvedAddress,
          hours,
          socialLinks,
        }}
        media={media}
        nav={nav}
        protect={current?.team.planId === "free"}
        path={String(page.path ?? "")}
        activePlugins={activePlugins}
        subscribeDefaults={subscribeDefaults}
        initialPromptTuning={initialPromptTuning}
      />
    );
  }

  const header = (
    <SiteHeader
      businessName={String(project.name)}
      logoUrl={null}
      nav={[]}
      watermark={false}
      theme={theme}
      tagline={tagline}
      businessType={businessType}
      phone={typeof contact?.phone === "string" ? contact.phone : undefined}
    />
  );
  const footer = (
    <SiteFooter
      businessName={String(project.name)}
      phone={typeof contact?.phone === "string" ? contact.phone : undefined}
      email={typeof contact?.email === "string" ? contact.email : undefined}
      address={typeof contact?.address === "string" ? contact.address : undefined}
      hours={hours}
      nav={[]}
      showWatermark={false}
      theme={theme}
      tagline={tagline}
      socialLinks={socialLinks}
    />
  );

  return (
    <AppPage width="wide">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Link
              href={`/dashboard/projects/${projectId}/pages`}
              className="inline-flex h-11 items-center gap-2 text-sm font-semibold text-primary"
            >
              <ArrowLeft size={14} strokeWidth={1.75} aria-hidden />
              Pages
            </Link>
            <h1 className="text-h1 mt-1">Editing: {page.title}</h1>
            <p className="mt-1 text-sm text-text-muted">
              Edit your page with the preview below. Make changes from Pages or use the design tools as you go.
            </p>
          </div>
          <Link
            href={`/dashboard/projects/${projectId}/publish`}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-input border-[1.5px] border-border-strong bg-surface px-5 text-base font-semibold text-text hover:bg-surface-muted"
          >
            Publish
          </Link>
        </div>

        <Card className="overflow-hidden p-0">
          <div className="flex items-center gap-2 border-b border-border px-4 py-2">
            <Eye size={16} strokeWidth={1.75} aria-hidden />
            <span className="text-sm font-semibold">Page preview</span>
          </div>
          <div className="bg-surface-muted p-4 md:p-6">
            <div className="mx-auto max-w-[1100px] overflow-hidden rounded-card border border-border bg-surface shadow-card">
              <SiteRoot theme={theme}>
                <RenderPage
                  content={content}
                  header={header}
                  footer={footer}
                  ctx={{
                    mode: "editor",
                    contactEnabled: activePlugins.includes("contact"),
                    subscribeEnabled: activePlugins.includes("subscribe"),
                    showcaseEnabled: activePlugins.includes("showcase"),
                    theme,
                    hours,
                    address: typeof contact?.address === "string" ? contact.address : undefined,
                    phone: typeof contact?.phone === "string" ? contact.phone : undefined,
                    email: typeof contact?.email === "string" ? contact.email : undefined,
                    socialLinks,
                    getImage: (imageId) => builtinImageMap().get(imageId) ?? null,
                  }}
                />
              </SiteRoot>
            </div>
          </div>
        </Card>

        {current &&
        ["owner", "admin", "editor"].includes(current.team.role) ? (
          <>
            <PageTextEditor
              projectId={projectId}
              pageId={pageId}
              fields={(() => {
                const blockTypeById = new Map<string, string>();
                const blocks = Array.isArray(content.blocks) ? content.blocks : [];
                for (const block of blocks) {
                  if (block && typeof block === "object" && "id" in block) {
                    blockTypeById.set(String((block as { id: string }).id), String((block as { type?: string }).type ?? "Block"));
                  }
                }
                const rows: PageRow[] = [{ id: page.id, blocks: page.blocks }];
                const plan = collectTemplateSlots(rows, { includeEmpty: true });
                const fields: PageTextField[] = [];
                for (const slot of plan.slots) {
                  const ref = plan.refs.get(slot.id);
                  if (!ref) continue;
                  const blockType = blockTypeById.get(ref.blockId) ?? "Block";
                  const pathKey = String(ref.path[ref.path.length - 1] ?? "text");
                  fields.push({
                    id: slot.id,
                    text: slot.text,
                    label: `${blockType} · ${pathKey}`,
                    maxLength: ref.maxLength,
                  });
                }
                return fields;
              })()}
            />
            <AiSectionComposer projectId={projectId} pageId={pageId} />
          </>
        ) : null}

        <Card className="p-6">
          <details className="group">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-input text-base font-semibold text-text outline-offset-2 hover:bg-surface-muted [&::-webkit-details-marker]:hidden">
              Blocks (developer view)
              <ArrowLeft
                size={18}
                strokeWidth={1.75}
                aria-hidden
                className="ml-auto text-text-muted transition-transform group-open:-rotate-90"
              />
            </summary>
            <pre className="mt-3 overflow-x-auto rounded-input bg-surface-muted p-4 text-sm text-text">
              {JSON.stringify(content.blocks, null, 2)}
            </pre>
          </details>
        </Card>
      </div>
    </AppPage>
  );
}
