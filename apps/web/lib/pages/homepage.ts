export function nextDemotedHomePath(takenPaths: Iterable<string>): string {
  const taken = new Set<string>();
  for (const path of takenPaths) {
    const clean = String(path ?? "").trim();
    if (clean) taken.add(clean);
  }
  if (!taken.has("/home")) {
    return "/home";
  }
  let suffix = 2;
  while (taken.has(`/home-${suffix}`)) {
    suffix += 1;
  }
  return `/home-${suffix}`;
}
