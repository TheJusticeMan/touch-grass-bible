// @vitest-environment jsdom

import van from "vanjs-core";
import { describe, expect, it, vi } from "vitest";
import type { App } from "./App";
import { SettingsCategoryID, SettingsPageCategoryID, SettingsUI } from "./SettingPage";

const AISettingsID = "study-assistant";

function makeSettingsUI() {
  const commandPalette = {
    open: vi.fn(),
    registerPalette: vi.fn(),
    useState: vi.fn((initialValue: unknown) => van.state(initialValue)),
  };
  const app = { commandPalette } as unknown as App;
  return { settingsUI: new SettingsUI(app), commandPalette };
}

describe("SettingsUI", () => {
  it("registers framework settings categories and opens a page by ID", () => {
    const { settingsUI, commandPalette } = makeSettingsUI();
    expect(commandPalette.registerPalette).toHaveBeenCalledTimes(2);
    expect(commandPalette.registerPalette).toHaveBeenCalledWith(
      expect.objectContaining({ id: SettingsCategoryID }),
    );
    expect(commandPalette.registerPalette).toHaveBeenCalledWith(
      expect.objectContaining({ id: SettingsPageCategoryID, hidden: true }),
    );

    const id = settingsUI.registerPage({ id: AISettingsID, label: "AI", items: [] }, "ai");
    expect(id).toBe(AISettingsID);
    expect(settingsUI.pages.val).toMatchObject([{ id: AISettingsID, label: "AI" }]);
    expect(settingsUI.openPage(AISettingsID)).toBe(true);
    expect(settingsUI.currentPage.val.id).toBe(AISettingsID);
    expect(commandPalette.open).toHaveBeenCalledWith({ topCategory: SettingsPageCategoryID });
  });

  it("creates plugin-scoped IDs and removes pages by the returned ID", () => {
    const { settingsUI } = makeSettingsUI();
    const id = settingsUI.registerPage({ label: "Reader Tools", items: [] }, "reader");
    expect(id).toBe("reader:reader-tools");
    expect(settingsUI.openPage(id)).toBe(true);
    expect(settingsUI.unregisterPage(id)).toBe(true);
    expect(settingsUI.pages.val).toEqual([]);
    expect(settingsUI.currentPage.val.label).toBe("Choose a Setting");
    expect(settingsUI.unregisterPage(id)).toBe(false);
  });

  it("opens the settings list when no page ID is supplied and rejects unknown IDs", () => {
    const { settingsUI, commandPalette } = makeSettingsUI();
    expect(settingsUI.openPage()).toBe(true);
    expect(commandPalette.open).toHaveBeenCalledWith({ topCategory: SettingsCategoryID });
    expect(settingsUI.openPage("not-registered")).toBe(false);
  });
});
