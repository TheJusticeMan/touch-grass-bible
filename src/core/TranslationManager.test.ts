import { describe, expect, it, vi } from "vitest";
import { booksOfTheBible } from "../models/booksOfTheBible";
import { VerseRef } from "../models/VerseRef";
import { TranslationManager } from "./TranslationManager";

const fullKJV = Object.fromEntries(booksOfTheBible.map(book => [book, [null, [null, "KJV text"]]]));
const partialWeb = { GENESIS: [null, [null, "WEB text"]] };
const catalog = {
  schemaVersion: 1,
  defaultTranslation: "KJV",
  translations: [
    {
      id: "KJV",
      name: "King James Version",
      shortName: "KJV",
      language: "English",
      source: { provider: "test", module: null, edition: null },
      rights: { statement: null },
      asset: { path: "KJV.json", sha256: "0".repeat(64), bytes: 1 },
    },
    {
      id: "WEB",
      name: "World English Bible",
      shortName: "WEB",
      language: "English",
      source: { provider: "test", module: null, edition: null },
      rights: { statement: null },
      asset: { path: "WEB.json", sha256: "1".repeat(64), bytes: 1 },
    },
  ],
};

function makeManager(
  loadJSON = vi.fn(async (path: string) => {
    if (path.endsWith("catalog.json")) return catalog;
    return path.endsWith("KJV.json") ? fullKJV : partialWeb;
  }),
) {
  const app = {
    files: { loadJSON },
    console: { log: vi.fn(), warn: vi.fn(), error: vi.fn() },
  };
  return { manager: new TranslationManager(app as never), loadJSON };
}

describe("TranslationManager full-memory runtime", () => {
  it("loads and validates a complete resident KJV with immediate verse and search access", async () => {
    const { manager } = makeManager();
    await manager.loadAvailableTranslations();
    await manager.loadTranslation("KJV");

    expect(manager.isLoaded("KJV")).toBe(true);
    expect(manager.getLoadedTranslation("KJV")?.coverage).toBe("complete");
    expect(manager.getVerseText(new VerseRef("GENESIS", 1, 1), "KJV")).toBe("KJV text");
    expect(manager.search("KJV text", "KJV", 10)).toHaveLength(10);
  });

  it("never substitutes the resident default translation for an unloaded or missing verse", async () => {
    const { manager } = makeManager();
    await manager.loadAvailableTranslations();
    await manager.loadTranslation("KJV");

    expect(() => manager.getVerseText(new VerseRef("GENESIS", 1, 1), "WEB")).toThrow(
      "Translation is not loaded: WEB",
    );
    await manager.loadTranslation("WEB");
    expect(manager.getLoadedTranslation("WEB")?.coverage).toBe("partial");
    expect(manager.getVerseText(new VerseRef("JOHN", 3, 16), "WEB")).toBeUndefined();
  });

  it("deduplicates simultaneous requests and keeps the full runtime cached", async () => {
    let resolveData!: (value: unknown) => void;
    const loadJSON = vi.fn((path: string) => {
      if (path.endsWith("catalog.json")) return Promise.resolve(catalog);
      return new Promise(resolve => (resolveData = resolve));
    });
    const { manager } = makeManager(loadJSON as never);
    await manager.loadAvailableTranslations();

    const first = manager.ensureLoaded("KJV");
    const second = manager.ensureLoaded("kjv");
    await Promise.resolve();
    resolveData(fullKJV);
    const [one, two] = await Promise.all([first, second]);
    expect(one).toBe(two);
    expect(manager.getLoadedTranslation("KJV")).toBe(one);
    expect(loadJSON).toHaveBeenCalledTimes(2);
  });

  it("rejects malformed data and does not mark it loaded", async () => {
    const loadJSON = vi.fn(async (path: string) =>
      path.endsWith("catalog.json")
        ? catalog
        : { schemaVersion: 1, defaultTranslation: "KJV", translations: [] },
    );
    const { manager } = makeManager(loadJSON as never);
    await manager.loadAvailableTranslations();
    await expect(manager.loadTranslation("KJV")).rejects.toThrow("Unknown book identifier");
    expect(manager.isLoaded("KJV")).toBe(false);
  });
});
