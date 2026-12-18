import { z } from "zod";

export const templateFillDraftSchema = z.object({
  slots: z
    .array(
      z.object({
        id: z.string().min(1).max(160),
        text: z.string().max(1200),
      }),
    )
    .min(1)
    .max(80),
});

export type TemplateFillDraft = z.infer<typeof templateFillDraftSchema>;

// Keep only unambiguous requested fields. The combined result must still pass
// the full schema and moderation before any page is written.
export function repairSlots(expected: readonly string[], value: unknown) {
  const parsed = templateFillDraftSchema.safeParse(value);
  const good = new Map<string, string>();
  const seen = new Set<string>();
  for (const { id, text } of parsed.data?.slots ?? []) {
    if (!expected.includes(id)) continue;
    if (seen.has(id)) good.delete(id);
    else if (text.trim()) good.set(id, text);
    seen.add(id);
  }
  return {
    kept: Array.from(good, ([id, text]) => ({ id, text })),
    missing: expected.filter((id) => !good.has(id)),
  };
}

export function slotProblems(
  expected: readonly string[],
  draft: TemplateFillDraft,
): string[] {
  const missing = new Set(expected);
  const issues: string[] = [];
  for (const { id, text } of draft.slots) {
    if (!missing.delete(id)) issues.push("Unexpected or repeated field");
    if (!text.trim()) issues.push("Empty field");
  }
  if (missing.size) issues.push(`Missing fields: ${[...missing].join(", ")}`);
  return [...new Set(issues)];
}

export const templateFillJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["slots"],
  properties: {
    slots: {
      type: "array",
      minItems: 1,
      maxItems: 80,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "text"],
        properties: {
          id: { type: "string", minLength: 1, maxLength: 160 },
          text: { type: "string", maxLength: 1200 },
        },
      },
    },
  },
};
