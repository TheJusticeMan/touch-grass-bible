import { describe, expect, test } from "vitest";
import { createScriptureRef, parseOsisReference } from "./Scripture";
import { VerseRef, VerseRefRange } from "./VerseRef";

describe("VerseRef", () => {
  test("normalizes a valid book name and serializes to OSIS", () => {
    const ref = new VerseRef("john", 3, 16);
    expect(ref.book).toBe("JOHN");
    expect(ref.toOSIS()).toBe("John.3.16");
    expect(ref.toString()).toBe("John 3:16");
  });

  test("rejects unknown books and invalid coordinates instead of inventing a verse", () => {
    expect(createScriptureRef("Unknown", 1, 1).ok).toBe(false);
    expect(() => new VerseRef("Unknown", 1, 1)).toThrow("Unknown Bible book");
    expect(() => new VerseRef("John", 0, 1)).toThrow("positive safe integers");
    expect(() => new VerseRef("John", 1, Number.NaN)).toThrow("positive safe integers");
  });

  test("parses a single OSIS verse", () => {
    expect(VerseRef.fromOSIS("John.3.16")).toEqual(new VerseRef("JOHN", 3, 16));
    expect(VerseRef.fromOSIS("Gen.1.1").book).toBe("GENESIS");
  });

  test("returns both endpoints when parsing an OSIS range", () => {
    const parsed = parseOsisReference("John.3.16-John.3.18");
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value).toEqual({
        start: { book: "JOHN", chapter: 3, verse: 16 },
        end: { book: "JOHN", chapter: 3, verse: 18 },
      });
    }
    expect(() => VerseRef.fromOSIS("John.3.16-John.3.18")).toThrow("range");
  });

  test("parses same-book, cross-chapter, and cross-book passage labels", () => {
    expect(VerseRefRange.fromOSIS("John.3.16-John.3.18").toString()).toBe("John 3:16–18");
    expect(VerseRefRange.fromOSIS("Gen.27.46-Gen.28.2").toString()).toBe("Genesis 27:46–28:2");
    const crossBook = VerseRefRange.fromOSIS("2John.1.1-3John.1.14");
    expect(crossBook.toString()).toBe("2 John 1:1–3 John 1:14");
    expect(crossBook.toOSIS()).toBe("2John.1.1-3John.1.14");
    expect(crossBook.contains(new VerseRef("3 JOHN", 1, 10))).toBe(true);
  });

  test("keeps a single OSIS reference as a non-range value", () => {
    const reference = VerseRefRange.fromOSIS("John.3.16");
    expect(reference.isRange).toBe(false);
    expect(reference.toString()).toBe("John 3:16");
    expect(reference.toOSIS()).toBe("John.3.16");
  });

  test("reports malformed OSIS and reversed ranges", () => {
    expect(VerseRef.parseOSIS("Unknown.1.1")).toMatchObject({ ok: false, error: { code: "unknown-book" } });
    expect(VerseRef.parseOSIS("John.nope.1")).toMatchObject({ ok: false, error: { code: "invalid-number" } });
    expect(VerseRef.parseOSIS("John.3.18-16")).toMatchObject({
      ok: false,
      error: { code: "reversed-range" },
    });
  });

  test("keeps the OSIS getter consistent with the parsed reference", () => {
    const ref = VerseRef.fromOSIS("John.3.16");
    expect(ref.OSIS).toBe("John.3.16");
  });

  test("compares immutable references", () => {
    const ref = new VerseRef("JOHN", 3, 16);
    expect(ref.isSameChapter(new VerseRef("JOHN", 3, 17))).toBe(true);
    expect(ref.isSame(new VerseRef("JOHN", 3, 16))).toBe(true);
    expect(Object.isFrozen(ref)).toBe(true);
  });

  test("builds external URLs from canonical references", () => {
    const ref = new VerseRef("GENESIS", 1, 1);
    expect(ref.YouVersionURL).toBe("https://www.bible.com/bible/1/Gen.1.1");
    expect(ref.blbURL).toBe("https://www.blueletterbible.org/kjv/Gen/1/1");
    expect(ref.getGatewayURL("WEB")).toContain("version=WEB");
    expect(new VerseRef("SONG SOLOMON", 1, 1).getGatewayURL()).toContain("SONG%20OF%20SOLOMON");
  });
});
