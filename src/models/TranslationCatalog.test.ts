import { describe, expect, it } from "vitest";
import { parseTranslationCatalog } from "./TranslationCatalog";

const validEntry = {
  id: "KJV",
  name: "King James Version",
  shortName: "KJV",
  language: "English",
  source: { provider: "test", module: null, edition: null },
  rights: { statement: "Public domain" },
  asset: { path: "KJV.json", sha256: "a".repeat(64), bytes: 123 },
};

const validCatalog = {
  schemaVersion: 1,
  defaultTranslation: "KJV",
  translations: [validEntry],
};

describe("TranslationCatalog", () => {
  it("parses a valid versioned catalog and freezes its entries", () => {
    const catalog = parseTranslationCatalog(validCatalog);
    expect(catalog.schemaVersion).toBe(1);
    expect(catalog.defaultTranslation).toBe("KJV");
    expect(catalog.translations[0].asset.sha256).toBe("a".repeat(64));
    expect(Object.isFrozen(catalog)).toBe(true);
    expect(Object.isFrozen(catalog.translations[0])).toBe(true);
  });

  it("rejects unsafe paths, invalid hashes, duplicate IDs, and missing defaults", () => {
    expect(() =>
      parseTranslationCatalog({
        ...validCatalog,
        translations: [{ ...validEntry, asset: { ...validEntry.asset, path: "../KJV.json" } }],
      }),
    ).toThrow("unsafe asset path");
    expect(() =>
      parseTranslationCatalog({
        ...validCatalog,
        translations: [{ ...validEntry, asset: { ...validEntry.asset, sha256: "bad" } }],
      }),
    ).toThrow("invalid SHA-256");
    expect(() =>
      parseTranslationCatalog({ ...validCatalog, translations: [validEntry, validEntry] }),
    ).toThrow("Duplicate translation catalog entry");
    expect(() => parseTranslationCatalog({ ...validCatalog, translations: [] })).toThrow(
      "default is not present",
    );
  });
});
