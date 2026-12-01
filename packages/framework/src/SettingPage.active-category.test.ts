// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import van from "vanjs-core";
import type { CommandItem, CommandPaletteState } from "./CommandPalette";
import { SettingRootPageList, type RootSettingPage } from "./SettingPage";
import type { stateMapping } from "./Workspace";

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
