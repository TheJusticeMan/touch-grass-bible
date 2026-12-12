// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { App } from "../App";
import { Workspace } from "./index";
import { View } from "./State";
import type { PanelContainerSerialized } from "./Types";

const layout: PanelContainerSerialized = {
  type: "panel",
  direction: "horizontal",
  activeIndex: 0,
  size: 1,
  children: [
    {
      type: "view",
      activeIndex: 0,
      size: 1,
      isPersistent: true,
      children: [{ viewType: "main", title: "Main", state: "" }],
    },
  ],
};

class FloatingTestView extends View {
  readonly viewTypeId = "floating-test";

  constructor() {
    super("Floating test", {});
  }

  create(): HTMLElement {
    return document.createElement("div");
  }
}

describe("Workspace floating-view browser history", () => {
  it("pushes history when floating views open and browser back closes only the top one", async () => {
    let shouldHandleNativeBack: (() => boolean) | undefined;
    const app = {
      files: {
        loadConfig: vi.fn().mockResolvedValue("{}"),
        saveConfig: vi.fn().mockResolvedValue(undefined),
      },
      platformBridge: {
        windowControls: undefined,
        registerBackButtonHandler: vi.fn(async (handler: () => boolean) => {
          shouldHandleNativeBack = handler;
        }),
      },
      historyPush: vi.fn(),
    } as unknown as App;
    const addListener = vi.spyOn(window, "addEventListener");
    const workspace = new Workspace(document.body, layout, app);
    await vi.waitFor(() => expect(document.querySelector(".workspace-container")).not.toBeNull());

    const popstateListener = addListener.mock.calls.find(
      ([name]) => name === "popstate",
    )?.[1] as EventListener;
    const keydownListener = addListener.mock.calls.find(([name]) => name === "keydown")?.[1] as EventListener;
    workspace.layout.registerView("floating-test", () => new FloatingTestView());

    workspace.layout.addFloatingView("floating-test");
    workspace.layout.addFloatingView("floating-test");
    expect(app.historyPush).toHaveBeenCalledTimes(2);
    expect(workspace.layout.floatingViews.children.val).toHaveLength(2);
    expect(shouldHandleNativeBack?.()).toBe(true);

    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(workspace.layout.floatingViews.children.val).toHaveLength(1);
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(workspace.layout.floatingViews.children.val).toHaveLength(0);
    expect(shouldHandleNativeBack?.()).toBe(false);

    window.removeEventListener("popstate", popstateListener);
    window.removeEventListener("keydown", keydownListener);
    addListener.mockRestore();
  });
});
