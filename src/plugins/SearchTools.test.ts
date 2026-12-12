import { describe, expect, it } from "vitest";
import { BibleRuntime } from "../models/BibleRuntime";
import { getPassageFromBible } from "./SearchTools";
import { resolveAvailableTranslation } from "./toolUtils";

const sampleBible = BibleRuntime.fromLegacyJson("TEST", {
  JOHN: [null, [null, "one", "two", "three", "four", "five"]],
});

describe("Bible search tool helpers", () => {
  it("returns the exact requested passage and keeps surrounding context separate", () => {
    const result = getPassageFromBible(
      sampleBible,
      { book: "john", chapter: 1, startVerse: 2, endVerse: 3, contextVerses: 1 },
      "KJV",
    );

    expect(result).toEqual({
      reference: "JOHN 1:2-3",
      translation: "KJV",
      contextBefore: [{ reference: "JOHN 1:1", text: "one" }],
      passage: [
        { reference: "JOHN 1:2", text: "two" },
        { reference: "JOHN 1:3", text: "three" },
      ],
      contextAfter: [{ reference: "JOHN 1:4", text: "four" }],
    });
  });

  it("uses sensible defaults for the end verse and context window", () => {
    const result = getPassageFromBible(sampleBible, { book: "John", chapter: 1, startVerse: 4 }, "ASV");

    expect(result.reference).toBe("JOHN 1:4");
    expect(result.passage).toHaveLength(1);
    expect(result.contextBefore).toEqual([]);
    expect(result.contextAfter).toEqual([]);
  });

  it("rejects invalid references and oversized ranges", () => {
    expect(() =>
      getPassageFromBible(sampleBible, { book: "John", chapter: 1, startVerse: 0 }, "KJV"),
    ).toThrow(/positive/i);
    expect(() =>
      getPassageFromBible(sampleBible, { book: "John", chapter: 1, startVerse: 3, endVerse: 2 }, "KJV"),
    ).toThrow(/end verse/i);
    expect(() =>
      getPassageFromBible(sampleBible, { book: "John", chapter: 1, startVerse: 1, endVerse: 200 }, "KJV"),
    ).toThrow(/range/i);
  });

  it("normalizes only translations that are actually available", () => {
    expect(resolveAvailableTranslation("kjv", "ASV", ["ASV", "KJV"])).toBe("KJV");
    expect(resolveAvailableTranslation(undefined, "ASV", ["ASV", "KJV"])).toBe("ASV");
    expect(() => resolveAvailableTranslation("NET", "ASV", ["ASV", "KJV"])).toThrow(/not available/i);
  });
});
