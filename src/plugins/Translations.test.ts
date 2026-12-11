import { van } from "@touchgrass/framework";
import { describe, expect, it, vi } from "vitest";
import type TouchGrassBibleApp from "../main";
import TranslationsPlugin from "./Translations";

const manifest = {
  id: "translations",
  name: "Translations",
  description: "Translation selection",
  version: "1.0.0",
};

function makePlugin(loadTranslation: (translation: string) => Promise<void>) {
  const app = {
    translationManager: { loadTranslation },
    translationState: van.state("KJV"),
  } as unknown as TouchGrassBibleApp;
  return { app, plugin: new TranslationsPlugin(app, manifest) };
}

describe("TranslationsPlugin.switchTranslation", () => {
  it("loads the selected translation before updating app state", async () => {
    const loadTranslation = vi.fn(async () => undefined);
    const { app, plugin } = makePlugin(loadTranslation);

    await plugin.switchTranslation("WEB");

    expect(loadTranslation).toHaveBeenCalledWith("WEB");
    expect(app.translationState.val).toBe("WEB");
  });

  it("keeps the current translation when loading the requested one fails", async () => {
    const loadTranslation = vi.fn(async () => {
      throw new Error("Translation unavailable");
    });
    const { app, plugin } = makePlugin(loadTranslation);

    await expect(plugin.switchTranslation("WEB")).rejects.toThrow("Translation unavailable");

    expect(app.translationState.val).toBe("KJV");
  });
});
