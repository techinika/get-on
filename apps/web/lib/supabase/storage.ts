import type { SupabaseClient } from "@supabase/supabase-js";

const ensuredBuckets = new Set<string>();

export async function ensureBucket(
  admin: SupabaseClient,
  bucket: string,
  options: { public?: boolean } = {},
): Promise<void> {
  if (ensuredBuckets.has(bucket)) return;
  try {
    const { data, error } = await admin.storage.getBucket(bucket);
    if (!error && data) {
      ensuredBuckets.add(bucket);
      return;
    }
    const { error: createError } = await admin.storage.createBucket(bucket, {
      public: options.public ?? false,
    });
    if (
      !createError ||
      /already exists|duplicate/i.test(createError.message ?? "")
    ) {
      ensuredBuckets.add(bucket);
    }
  } catch {
    // Non-fatal: downstream storage call will report a concrete error if missing.
  }
}

export function resetBucketCacheForTests(): void {
  ensuredBuckets.clear();
}
