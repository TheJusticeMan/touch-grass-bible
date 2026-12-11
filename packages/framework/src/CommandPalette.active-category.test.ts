// @vitest-environment jsdom

import van from "vanjs-core";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { App } from "./App";
import {
  CommandCategory,
  CommandPalette,
  type CommandItem,
  type CommandPaletteState,
} from "./CommandPalette";
import { Platform } from "./Platform";
import type { stateMapping } from "./reactive";
import { Workspace } from "./Workspace";
import type { PanelContainerSerialized } from "./Workspace/Types";

const MINIMAL_LAYOUT: PanelContainerSerialized = {
  type: "panel",
  direction: "horizontal",
  activeIndex: 0,
  size: 1,
  children: [],
};

class EmptyCategory extends CommandCategory<string> {
  allItems = van.state<string[]>([]);
  criteria = [(item: string) => item];

  constructor(state: stateMapping<CommandPaletteState>, title: string) {
    super(state, title);
  }

  renderItem(item: string): CommandItem {
    return { title: item, description: "" };
  }
}

class HintCategory extends EmptyCategory {
  searchPlaceholder = "Type a reference (e.g. John 3:16)";
}

function makeAppStub() {
  const app = {
    platformBridge: {},
    files: {
      loadConfig: async () => "",
      saveConfig: async () => {},
    },
    workspace: undefined as unknown as Workspace,
  };

  const workspace = new Workspace(document.body, MINIMAL_LAYOUT, app as unknown as App);
  app.workspace = workspace;

  const palette = new CommandPalette(app as unknown as App);
  workspace.layout.registerView("command-palette", () => palette);

  return { palette };
}

async function flushMicrotasks(turns = 1): Promise<void> {
  for (let i = 0; i < turns; i++) await new Promise<void>(resolve => setTimeout(resolve, 0));
}

function activeCategoryTitles(): string[] {
  return Array.from(document.querySelectorAll(".command-item.active-category .command-title")).map(
    element => element.textContent?.trim() ?? "",
  );
}

afterEach(() => document.body.replaceChildren());

describe("active category rows", () => {
  test("places a palette menu button beside the search input", async () => {
    Platform.isWideScreen.val = true;
    HTMLElement.prototype.scrollIntoView = vi.fn();
    const { palette } = makeAppStub();

    palette.open();
    await flushMicrotasks(2);

    const row = document.querySelector(".palette-search-row");
    const input = row?.querySelector<HTMLInputElement>(".palette-search");
    const menuButton = row?.querySelector<HTMLButtonElement>(".palette-menu-button");

    expect(row).not.toBeNull();
    expect(input).not.toBeNull();
    expect(menuButton?.getAttribute("aria-label")).toBe("Open palette menu");
  });

  test("uses a category-specific search placeholder", async () => {
    Platform.isWideScreen.val = true;
    HTMLElement.prototype.scrollIntoView = vi.fn();
    const { palette } = makeAppStub();
    palette.registerPalette({
      id: "reference-entry",
      cfn: ({ state }) => new HintCategory(state, "Go to verse"),
    });

    palette.open({ topCategory: "reference-entry" });
    await flushMicrotasks(3);

    expect(document.querySelector<HTMLInputElement>(".palette-search")?.placeholder).toBe(
      "Type a reference (e.g. John 3:16)",
    );
  });

  test("highlights the active category in the navigator list reactively", async () => {
    Platform.isWideScreen.val = true;
    HTMLElement.prototype.scrollIntoView = vi.fn();
    const { palette } = makeAppStub();
    palette.registerPalette({
      id: "first-category",
      cfn: ({ state }) => new EmptyCategory(state, "First category"),
    });
    palette.registerPalette({
      id: "second-category",
      cfn: ({ state }) => new EmptyCategory(state, "Second category"),
    });

    palette.open({ topCategory: "first-category" });
    await flushMicrotasks(3);
    const allTitles = Array.from(document.querySelectorAll(".command-item .command-title")).map(
      element => element.textContent?.trim() ?? "",
    );
    expect(allTitles).toContain("First category");
    expect(activeCategoryTitles()).toContain("First category");
    expect(activeCategoryTitles()).not.toContain("Second category");

    palette.state.topCategory.val = "second-category";
    await flushMicrotasks(2);
    expect(activeCategoryTitles()).toContain("Second category");
    expect(activeCategoryTitles()).not.toContain("First category");
  });
});
