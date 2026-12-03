import {
  deleteR2Objects,
  getR2Object,
  hasWorkerCredentials,
  putR2Object,
} from "@/lib/cloudflare/storage";

export type PackageBucket = "backups" | "exports" | "imports";

function r2PackageKey(kind: PackageBucket, key: string): string {
  return `packages/${kind}/${key.replace(/^\/+/, "")}`;
}

export async function putPackage(
  kind: PackageBucket,
  key: string,
  bytes: Uint8Array,
  contentType: string,
): Promise<void> {
  if (!hasWorkerCredentials()) {
    throw new Error("STORAGE_NOT_CONFIGURED");
  }
  try {
    await putR2Object(r2PackageKey(kind, key), bytes, contentType);
  } catch (error) {
    console.error("[site-package] R2 putPackage failed", kind, key, error);
    throw new Error("PACKAGE_WRITE_FAILED");
  }
}

export async function readPackage(kind: PackageBucket, key: string): Promise<Uint8Array> {
  if (!hasWorkerCredentials()) {
    throw new Error("STORAGE_NOT_CONFIGURED");
  }
  try {
    const object = await getR2Object(r2PackageKey(kind, key));
    if (object) return object.bytes;
  } catch {
    // Throw unified PACKAGE_READ_FAILED below
  }
  throw new Error("PACKAGE_READ_FAILED");
}

export async function deletePackage(kind: PackageBucket, key: string): Promise<void> {
  if (!hasWorkerCredentials()) return;
  await deleteR2Objects([r2PackageKey(kind, key)]).catch(() => undefined);
}
