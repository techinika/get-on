import { collectContentBlocks, richTextToPlain, type RichNode } from "@get-on/blocks";

export function parseSeoSuggestion(raw: string): {
  title?: string;
  description?: string;
} {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  let title = "";
  let description = "";

  for (const line of lines) {
    const titleMatch = /^(?:title|seo\s*title|page\s*title)\s*:\s*(.+)$/i.exec(line);
    if (titleMatch && !title) {
      title = titleMatch[1]!.replace(/^["']|["']$/g, "").trim();
      continue;
    }
    const descMatch = /^(?:description|meta\s*description|seo\s*description)\s*:\s*(.+)$/i.exec(line);
    if (descMatch && !description) {
      description = descMatch[1]!.replace(/^["']|["']$/g, "").trim();
      continue;
    }
  }

  if (!title && lines.length >= 1 && !/^description\s*:/i.test(lines[0]!)) {
    title = lines[0]!.replace(/^["']|["']$/g, "").trim();
  }
  if (!description && lines.length >= 2) {
    description = lines[1]!.replace(/^["']|["']$/g, "").trim();
  }

  return {
    ...(title ? { title: title.slice(0, 60) } : {}),
    ...(description ? { description: description.slice(0, 160) } : {}),
  };
}

export function summarizePageTextForSeo(blocks: unknown, limit = 1600): string {
  const parts: string[] = [];
  const extracted = collectContentBlocks(blocks);
  for (const blk of extracted) {
    const props = (blk.props ?? {}) as Record<string, unknown>;
    for (const key of [
      "eyebrow",
      "heading",
      "subheading",
      "subtitle",
      "title",
      "text",
      "description",
      "summary",
      "caption",
      "label",
    ]) {
      const val = typeof props[key] === "string" ? props[key].trim() : "";
      if (val) parts.push(val);
    }
    if (props.doc && typeof props.doc === "object") {
      const richPlain = richTextToPlain(props.doc as RichNode).trim();
      if (richPlain) parts.push(richPlain);
    }
    if (props.rich && typeof props.rich === "object") {
      const inlinePlain = richTextToPlain(props.rich as RichNode).trim();
      const rawText = typeof props.text === "string" ? props.text.trim() : "";
      if (inlinePlain && inlinePlain !== rawText) parts.push(inlinePlain);
    }
    if (Array.isArray(props.items)) {
      for (const item of props.items) {
        if (typeof item === "string") {
          const clean = item.trim();
          if (clean) parts.push(clean);
          continue;
        }
        if (!item || typeof item !== "object") continue;
        const rec = item as Record<string, unknown>;
        const t = String(
          rec.title ?? rec.question ?? rec.name ?? rec.label ?? rec.heading ?? "",
        ).trim();
        const b = String(
          rec.text ??
            rec.answer ??
            rec.quote ??
            rec.description ??
            rec.summary ??
            rec.bio ??
            rec.role ??
            "",
        ).trim();
        if (t) parts.push(t);
        if (b) parts.push(b);
      }
    }
    if (parts.join(" ").length >= limit) break;
  }
  return parts.join(" ").slice(0, limit).trim();
}
