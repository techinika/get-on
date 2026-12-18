import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PageContentV5 } from "@get-on/blocks";
import { useEditorStore } from "@/lib/editor/v5-store";
import { EditorShell } from "@/app/dashboard/(shell)/projects/[projectId]/pages/[pageId]/editor/editor-shell";
import { savePageContent } from "@/app/dashboard/(shell)/projects/[projectId]/pages/[pageId]/editor/actions";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock(
  "@/app/dashboard/(shell)/projects/[projectId]/pages/[pageId]/editor/actions",
  () => ({ savePageContent: vi.fn() }),
);
vi.mock(
  "@/app/dashboard/(shell)/projects/[projectId]/pages/[pageId]/editor/canvas",
  () => ({ EditorCanvas: () => null }),
);
vi.mock(
  "@/app/dashboard/(shell)/projects/[projectId]/pages/[pageId]/editor/left-panel",
  () => ({ LeftPanel: () => null }),
);
vi.mock(
  "@/app/dashboard/(shell)/projects/[projectId]/pages/[pageId]/editor/inspector",
  () => ({ Inspector: () => null }),
);
vi.mock(
  "@/app/dashboard/(shell)/projects/[projectId]/pages/[pageId]/editor/prompt-tuning-dialog",
  () => ({ PromptTuningDialog: () => null }),
);

const initialContent: PageContentV5 = {
  schemaVersion: 5,
  root: { id: "page", type: "page", props: {}, children: [] },
};
const save = vi.mocked(savePageContent);
const edit = (title: string) =>
  act(() => useEditorStore.getState().updateProps("page", { title }));
const waitForSave = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(1250);
  });

describe("page editor draft saves", () => {
  let root: Root;
  let host: HTMLDivElement;
  function render(revision: number) {
    root.render(
      <EditorShell
        projectId="project"
        pageId="home"
        title="Home"
        path="/"
        initialContent={initialContent}
        revision={revision}
        theme={{}}
        business={{ name: "Test" }}
        media={[]}
        nav={[]}
        protect={false}
      />,
    );
  }
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    save
      .mockReset()
      .mockImplementation(async ({ expectedRevision }) => ({
        ok: true as const,
        revision: expectedRevision + 1,
      }));
    host = document.createElement("div");
    root = createRoot(host);
    act(() => render(1));
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("saves a second edit with the new revision after the first save finished", async () => {
    edit("First");
    await waitForSave();
    edit("Second");
    await waitForSave();
    expect(save.mock.calls.map(([input]) => input.expectedRevision)).toEqual([
      1, 2,
    ]);
    expect(useEditorStore.getState().saveState).toBe("saved");
  });

  it("preserves edits during a pending save and server revalidation", async () => {
    let finish!: () => void;
    save.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ ok: true, revision: 2 });
        }),
    );
    edit("First");
    await waitForSave();
    edit("Second");
    act(() => render(2));
    await act(async () => finish());
    expect(save.mock.calls[1]?.[0].content.root.props?.title).toBe("Second");
    expect(useEditorStore.getState().revision).toBe(3);
  });

  it("allows manual retry after a rejected server action", async () => {
    save.mockRejectedValueOnce(new Error("network"));
    edit("Retry");
    await waitForSave();
    expect(useEditorStore.getState().saveState).toBe("error");
    await act(async () => {
      host
        .querySelector<HTMLButtonElement>('button[title^="Save draft"]')!
        .click();
    });
    expect(save).toHaveBeenCalledTimes(2);
    expect(useEditorStore.getState().saveState).toBe("saved");
  });

  it("resumes autosave on reconnect without another edit", async () => {
    edit("Offline");
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    await waitForSave();
    expect(save).not.toHaveBeenCalled();
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    await waitForSave();
    expect(save).toHaveBeenCalledOnce();
  });
});
