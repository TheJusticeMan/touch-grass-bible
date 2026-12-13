// @vitest-environment jsdom

import van from "vanjs-core";
import { afterEach, describe, expect, it } from "vitest";
import type { CommandItem, CommandPaletteState } from "./CommandPalette";
import { Platform } from "./Platform";
import {
  SettingPagePaletteCategory,
  SettingRootPageList,
  SettingsCategoryID,
  SettingsPageCategoryID,
  type RootSettingPage,
} from "./SettingPage";
import type { stateMapping } from "./reactive";

function makeState(): stateMapping<CommandPaletteState> {
  return {
    expanded: van.state(true),
    query: van.state(""),
    topCategory: van.state("settings-root-page-list"),
    maxItems: van.state(15),
  };
}

function itemClassName(item: CommandItem): string {
  return typeof item.className === "function" ? item.className() : (item.className ?? "");
}

afterEach(() => {
  Platform.isWideScreen.val = false;
});

describe("Setting page navigation", () => {
  it("returns from a nested page, then exits the root settings category", () => {
    const state = makeState();
    const advanced = { kind: "page" as const, label: "Advanced", items: [] };
    const root: RootSettingPage = { label: "General", items: [advanced] };
    const category = new SettingPagePaletteCategory(state, van.state(root));

    category.renderItem(advanced).click?.();
    expect(category.page.val).toBe(advanced);
    expect(category.path).toEqual([advanced]);

    category.renderItem(category.allItems.val[0]).click?.();
    expect(category.page.val).toBe(root);
    expect(category.path).toEqual([]);

    category.renderItem(category.allItems.val[0]).click?.();
    expect(state.topCategory.val).toBe("");
  });

  it("opens page content automatically on wide screens", async () => {
    Platform.isWideScreen.val = true;
    const state = makeState();
    state.topCategory.val = SettingsCategoryID;
    new SettingRootPageList(state, van.state([]), () => {});

    await new Promise(resolve => setTimeout(resolve, 0));
    expect(state.topCategory.val).toBe(SettingsPageCategoryID);
  });
});

describe("SettingRootPageList active page", () => {
  it("marks the current root settings page and updates when it changes", () => {
    const general: RootSettingPage = { label: "General", items: [] };
    const appearance: RootSettingPage = { label: "Appearance", items: [] };
    const activePage = van.state(general);
    const category = new SettingRootPageList(
      makeState(),
      van.state([general, appearance]),
      page => (activePage.val = page),
      activePage,
    );

    const generalItem = category.renderItem(general);
    const appearanceItem = category.renderItem(appearance);
    expect(itemClassName(generalItem)).toBe("active-category");
    expect(itemClassName(appearanceItem)).toBe("");

    appearanceItem.click?.();
    expect(itemClassName(generalItem)).toBe("");
    expect(itemClassName(appearanceItem)).toBe("active-category");
  });
});
