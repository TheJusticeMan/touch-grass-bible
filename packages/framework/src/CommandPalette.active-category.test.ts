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
import { DEFAULT_CATEGORY_ORDER } from "./CommandPaletteSettings";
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

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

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
    expect(menuButton?.getAttribute("aria-label")).toBe("Open Menu");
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

  test("exposes explicit labels before lazy category construction", () => {
    const { palette } = makeAppStub();
    const topics = palette.registerPalette({
      id: "topics",
      cfn: ({ state }) => new EmptyCategory(state, "Topics (www.openbible.info)"),
    });
    const naves = palette.registerPalette({
      id: "naves-topical-bible",
      cfn: ({ state }) => new EmptyCategory(state, "Nave's Topical Bible"),
    });

    expect(topics.name).toBe("Topics");
    expect(naves.name).toBe("Naves Topical Bible");
    expect(topics.description).toBe("Open this section to see what it offers");
    expect(naves.description).toBe("Open this section to see what it offers");
  });

  test("sorts palettes registered after category order is set", async () => {
    const { palette } = makeAppStub();
    palette.settings.categoryOrder.val = ["second-category", "first-category", "late-category"];
    palette.registerPalette({
      id: "first-category",
      cfn: ({ state }) => new EmptyCategory(state, "First category"),
    });
    palette.registerPalette({
      id: "second-category",
      cfn: ({ state }) => new EmptyCategory(state, "Second category"),
    });
    for (let i = 0; i < 8; i++) await Promise.resolve();

    palette.registerPalette({
      id: "late-category",
      cfn: ({ state }) => new EmptyCategory(state, "Late category"),
    });
    for (let i = 0; i < 8; i++) await Promise.resolve();

    const registeredIds = (
      palette as unknown as { regularItems: { val: Array<{ id: string }> } }
    ).regularItems.val.map(category => category.id);
    expect(registeredIds).toEqual(["second-category", "first-category", "late-category"]);
  });

  test("reorders registered sections and persists the new category order", async () => {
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

    palette.open({ topCategory: "navigator" });
    await flushMicrotasks(3);
    const reorderRow = Array.from(document.querySelectorAll<HTMLElement>(".command-item")).find(
      item => item.querySelector(".command-title")?.textContent === "Reorder Sections",
    );
    expect(reorderRow).toBeDefined();
    reorderRow!.click();
    await flushMicrotasks(3);

    const transfer = {
      value: "",
      setData(_type: string, value: string) {
        this.value = value;
      },
      getData() {
        return this.value;
      },
    } as DataTransfer;
    const first = document.querySelector<HTMLElement>(".reorderable-list > div")!;
    const second = document.querySelectorAll<HTMLElement>(".reorderable-list > div")[1];
    const dragStart = new Event("dragstart", { bubbles: true }) as DragEvent;
    Object.defineProperty(dragStart, "dataTransfer", { value: transfer });
    first.dispatchEvent(dragStart);
    const drop = new Event("drop", { bubbles: true, cancelable: true }) as DragEvent;
    Object.defineProperty(drop, "dataTransfer", { value: transfer });
    second.dispatchEvent(drop);

    await flushMicrotasks(3);
    expect(palette.settings.categoryOrder.val).toEqual(["second-category", "first-category"]);

    const stopRow = Array.from(document.querySelectorAll<HTMLElement>(".command-item")).find(
      item => item.querySelector(".command-title")?.textContent === "End Reordering",
    );
    stopRow?.click();
    await flushMicrotasks(2);
    expect(palette.sorting.val).toBeNull();

    const resetRow = Array.from(document.querySelectorAll<HTMLElement>(".command-item")).find(
      item => item.querySelector(".command-title")?.textContent === "Reset Section Order",
    );
    resetRow?.click();
    await flushMicrotasks(2);
    expect(palette.settings.categoryOrder.val).toEqual(DEFAULT_CATEGORY_ORDER);
  });

  test("shows categories registered after the navigator has mounted", async () => {
    Platform.isWideScreen.val = true;
    HTMLElement.prototype.scrollIntoView = vi.fn();
    const { palette } = makeAppStub();

    palette.open({ topCategory: "navigator" });
    await flushMicrotasks(3);

    palette.registerPalette({
      id: "topics",
      cfn: ({ state }) => new EmptyCategory(state, "Topics (www.openbible.info)"),
    });
    palette.registerPalette({
      id: "naves-topical-bible",
      cfn: ({ state }) => new EmptyCategory(state, "Nave's Topical Bible"),
    });
    await flushMicrotasks(3);

    const visibleTitles = Array.from(document.querySelectorAll(".command-item .command-title")).map(
      element => element.textContent?.trim() ?? "",
    );
    expect(visibleTitles).toContain("Topics (www.openbible.info)");
    expect(visibleTitles).toContain("Nave's Topical Bible");
  });
});
