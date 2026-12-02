import {
  deleteR2Objects,
  getR2Object,
  hasWorkerCredentials,
  putR2Object,
} from "@/lib/cloudflare/storage";
import { createAdminClient } from "@/lib/supabase/admin";
import { ensureBucket } from "@/lib/supabase/storage";

export type PackageBucket = "backups" | "exports" | "imports";

function bucketName(kind: PackageBucket): string {
  if (kind === "backups") return process.env.BACKUP_BUCKET ?? "project-backups";
  if (kind === "imports") return process.env.IMPORT_BUCKET ?? "project-imports";
  return process.env.EXPORT_BUCKET ?? "project-exports";
}

function r2PackageKey(kind: PackageBucket, key: string): string {
  return `packages/${kind}/${key.replace(/^\/+/, "")}`;
}

function arrayBufferOf(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export async function putPackage(
  kind: PackageBucket,
  key: string,
  bytes: Uint8Array,
  contentType: string,
): Promise<void> {
  if (hasWorkerCredentials()) {
    try {
      await putR2Object(r2PackageKey(kind, key), bytes, contentType);
      return;
    } catch (error) {
      console.error("[site-package] R2 putPackage failed", kind, key, error);
      throw new Error("PACKAGE_WRITE_FAILED");
    }
  }

  const admin = createAdminClient();
  const bucket = bucketName(kind);
  await ensureBucket(admin, bucket, { public: false });
  const { error } = await admin.storage
    .from(bucket)
    .upload(key, arrayBufferOf(bytes), { contentType, upsert: false });
  if (error) {
    console.error("[site-package] putPackage upload failed", bucket, error.message);
    throw new Error("PACKAGE_WRITE_FAILED");
  }
}

export async function readPackage(kind: PackageBucket, key: string): Promise<Uint8Array> {
  if (hasWorkerCredentials()) {
    try {
      const object = await getR2Object(r2PackageKey(kind, key));
      if (object) return object.bytes;
    } catch {
      // Fall through to legacy Supabase Storage for pre-migration packages
    }
  }

  const admin = createAdminClient();
  const { data, error } = await admin.storage.from(bucketName(kind)).download(key);
  if (error || !data) throw new Error("PACKAGE_READ_FAILED");
  return new Uint8Array(await data.arrayBuffer());
}

export async function deletePackage(kind: PackageBucket, key: string): Promise<void> {
  if (hasWorkerCredentials()) {
    await deleteR2Objects([r2PackageKey(kind, key)]).catch(() => undefined);
  }
  const admin = createAdminClient();
  await admin.storage.from(bucketName(kind)).remove([key]).catch(() => undefined);
}
