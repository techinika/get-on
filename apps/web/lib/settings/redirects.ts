export function normalizeFromPath(input: string) {
  let p = input.trim();
  if (!p.startsWith("/")) p = "/" + p;
  p = p.toLowerCase();
  if (p !== "/" && p.endsWith("/")) p = p.slice(0, -1);
  return p;
}

export function isValidFromPath(p: string) {
  if (p.length < 1 || p.length > 200) return false;
  if (p === "/") return true;
  if (p.endsWith("/")) return false;
  if (p.includes("..")) return false;
  return /^\/[a-z0-9/_.~%-]*$/.test(p);
}

export function isValidToPath(p: string) {
  if (!p || p.length > 500) return false;
  if (/[\u0000-\u001f\u007f\s\\]/.test(p)) return false;
  if (p.startsWith("/")) {
    if (p.startsWith("//") || p.includes("..")) return false;
    return /^\/[a-zA-Z0-9/_.~%-]*(?:\?[a-zA-Z0-9_.~%&+=:/-]*)?(?:#[a-zA-Z0-9_.~%:/-]*)?$/.test(p);
  }
  try {
    const u = new URL(p);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}
