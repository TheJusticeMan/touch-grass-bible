import { describe, expect, it } from "vitest";
import { BibleRuntime } from "./BibleRuntime";
import { booksOfTheBible } from "./booksOfTheBible";
import { VerseRef, VerseRefRange } from "./VerseRef";

function sampleBible() {
  const sparseChapter: Array<string | null> = [null];
  sparseChapter[2] = null;
  sparseChapter[3] = "";
  return {
    GENESIS: [null, [null, "Alpha and omega", "In the beginning", "God created light"], sparseChapter],
    EXODUS: [null, [null, "Let my people go"]],
    REVELATION: [null, [null, "The final testimony", "Amen"]],
  };
}

describe("BibleRuntime", () => {
  it("normalizes source aliases and indexes a complete translation in canonical book order", () => {
    const runtime = BibleRuntime.fromLegacyJson("YLT", {
      "SONG SOLOMON": [null, [null, "Song text"]],
      GENESIS: [null, [null, "In the beginning"]],
    });

    expect(runtime.coverage).toBe("partial");
    expect(runtime.getBookIds()).toEqual(["GENESIS", "SONG OF SOLOMON"]);
    expect(runtime.getVerseText(new VerseRef("SONG OF SOLOMON", 1, 1))).toBe("Song text");
  });

  it("validates unknown books and malformed structures at the runtime boundary", () => {
    expect(() => BibleRuntime.fromLegacyJson("bad", { GENESISS: [null, [null, "x"]] })).toThrow(
      "Unknown book identifier",
    );
    expect(() => BibleRuntime.fromLegacyJson("bad", { GENESIS: [null, "not-a-chapter"] })).toThrow(
      "Invalid chapter",
    );
    expect(() =>
      BibleRuntime.fromLegacyJson("bad", {
        GENESIS: [null],
        "SONG SOLOMON": [null],
        "SONG OF SOLOMON": [null],
      }),
    ).toThrow("Duplicate book aliases");
  });

  it("distinguishes present, intentionally omitted, sparse, out-of-range, and absent content", () => {
    const runtime = BibleRuntime.fromLegacyJson("TEST", sampleBible());
    expect(runtime.getVerse(new VerseRef("GENESIS", 2, 1)).status).toBe("missing");
    expect(runtime.getVerse(new VerseRef("GENESIS", 2, 2)).status).toBe("omitted");
    expect(runtime.getVerse(new VerseRef("GENESIS", 2, 3))).toMatchObject({ status: "present", text: "" });
    expect(runtime.getVerse(new VerseRef("GENESIS", 2, 4)).status).toBe("out-of-range");
    expect(runtime.getVerse(new VerseRef("JOSHUA", 1, 1)).status).toBe("missing-book");
    expect(runtime.getVerse(new VerseRef("GENESIS", 99, 1)).status).toBe("missing-chapter");
  });

  it("does synchronous case-insensitive search from its in-memory text index", () => {
    const runtime = BibleRuntime.fromLegacyJson("KJV", sampleBible());
    expect(runtime.search("IN THE beginning", 10)).toEqual([
      { reference: { book: "GENESIS", chapter: 1, verse: 2 }, text: "In the beginning" },
    ]);
    expect(runtime.search("", 10)).toEqual([]);
    expect(runtime.search("not present", 10)).toEqual([]);
  });

  it("reads passage text across chapters and books without losing the range endpoints", () => {
    const runtime = BibleRuntime.fromLegacyJson("KJV", {
      GENESIS: [null, [null, "One", "Two"], [null, "Three"]],
      EXODUS: [null, [null, "Four"]],
    });
    const range = VerseRefRange.fromOSIS("Gen.1.2-Exod.1.1");
    expect(runtime.getVersesInRange(range).map(hit => hit.reference)).toEqual([
      { book: "GENESIS", chapter: 1, verse: 2 },
      { book: "GENESIS", chapter: 2, verse: 1 },
      { book: "EXODUS", chapter: 1, verse: 1 },
    ]);
    expect(runtime.getRangeText(range)).toBe("Two Three Four");
  });

  it("includes the final present verse in random selection and distance endpoints", () => {
    const runtime = BibleRuntime.fromLegacyJson("KJV", sampleBible());
    const final = new VerseRef("REVELATION", 1, 2);
    expect(runtime.getRandomVerse(() => 0.999999)).toEqual(final);
    expect(runtime.getReferenceAtDistance(1)).toEqual(final);
    expect(runtime.getReferenceAtDistance(0)).toEqual(new VerseRef("GENESIS", 1, 1));
    expect(runtime.getDistance(final)).toBe(1);
  });

  it("navigates actual resident chapters rather than guessing array offsets", () => {
    const runtime = BibleRuntime.fromLegacyJson("KJV", sampleBible());
    expect(runtime.getNextChapter(new VerseRef("GENESIS", 1, 1))).toEqual(new VerseRef("GENESIS", 2, 1));
    expect(runtime.getNextChapter(new VerseRef("REVELATION", 1, 1))).toEqual(new VerseRef("GENESIS", 1, 1));
    expect(runtime.getPreviousChapter(new VerseRef("GENESIS", 1, 1))).toEqual(
      new VerseRef("REVELATION", 1, 1),
    );
  });

  it("reports full coverage only when all canonical books are represented", () => {
    const fullBible = Object.fromEntries(booksOfTheBible.map(book => [book, [null, [null, "verse"]]]));
    expect(BibleRuntime.fromLegacyJson("TEST", fullBible).coverage).toBe("complete");
    expect(BibleRuntime.fromLegacyJson("TEST", { GENESIS: [null, [null, "verse"]] }).coverage).toBe(
      "partial",
    );
  });
});
