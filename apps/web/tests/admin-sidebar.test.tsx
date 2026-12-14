import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ShellSidebar } from "@/components/shell/shell-sidebar";
import { ShellBottomTabs } from "@/components/shell/shell-bottom-tabs";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let mockPathname = "/admin/diagnostics";

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({
    push: vi.fn(),
    prefetch: vi.fn(),
  }),
}));

describe("Admin navigation isolation", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    mockPathname = "/admin/diagnostics";
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("shows only admin sidebar menus on /admin routes and omits /dashboard menus", () => {
    act(() =>
      root.render(
        <ShellSidebar
          projects={[]}
          usage={{ websites: 1, members: 1 }}
          planId="free"
          project={null}
          collapsed={false}
          onToggleCollapsed={() => {}}
          isAdmin
          isSuperAdmin
        />,
      ),
    );

    const hrefs = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href"));

    expect(hrefs).toContain("/admin");
    expect(hrefs).toContain("/admin/teams");
    expect(hrefs).toContain("/admin/sites");
    expect(hrefs).toContain("/admin/domains");
    expect(hrefs).toContain("/admin/billing");
    expect(hrefs).toContain("/admin/approvals");
    expect(hrefs).toContain("/admin/templates");
    expect(hrefs).toContain("/admin/referrals");
    expect(hrefs).toContain("/admin/ai");
    expect(hrefs).toContain("/admin/email");
    expect(hrefs).toContain("/admin/operations");
    expect(hrefs).toContain("/admin/diagnostics");

    expect(hrefs.some((href) => href?.startsWith("/dashboard"))).toBe(false);
    expect(container.textContent).not.toContain("AI credits");
    expect(container.textContent).not.toContain("Invite and earn");
    expect(container.textContent).not.toContain("See plans");
  });

  it("shows dashboard menus when on /dashboard routes", () => {
    mockPathname = "/dashboard";
    act(() =>
      root.render(
        <ShellSidebar
          projects={[]}
          usage={{ websites: 1, members: 1 }}
          planId="free"
          project={null}
          collapsed={false}
          onToggleCollapsed={() => {}}
          isAdmin
          isSuperAdmin
        />,
      ),
    );

    const hrefs = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toContain("/dashboard");
    expect(hrefs).toContain("/dashboard/plan");
    expect(hrefs.some((href) => href?.startsWith("/admin"))).toBe(false);
  });

  it("shows admin tabs in mobile bottom nav on /admin routes", () => {
    mockPathname = "/admin/ai";
    act(() => root.render(<ShellBottomTabs project={null} />));

    const hrefs = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual([
      "/admin",
      "/admin/teams",
      "/admin/ai",
      "/admin/email",
      "/admin/diagnostics",
    ]);
  });
});
