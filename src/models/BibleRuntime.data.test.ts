import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { BibleRuntime } from "./BibleRuntime";
import { VerseRef } from "./VerseRef";

function loadRuntime(code: string): BibleRuntime {
  const sourcePath = resolve(process.cwd(), "data", "translations", `${code}.json`);
  // The test calls this helper only with the fixed KJV, YLT, and TYNDALE fixtures.
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  const payload: unknown = JSON.parse(readFileSync(sourcePath, "utf8"));
  return BibleRuntime.fromLegacyJson(code, payload);
}

describe("checked-in translation data", () => {
  it("loads the resident KJV as a complete translation", () => {
    const kjv = loadRuntime("KJV");
    expect(kjv.coverage).toBe("complete");
    expect(kjv.getVerseText(new VerseRef("GENESIS", 1, 1))).toBeTruthy();
    expect(kjv.search("In the beginning", 1)).toHaveLength(1);
  });

  it("normalizes the YLT book-name alias used by its source file", () => {
    const ylt = loadRuntime("YLT");
    expect(ylt.coverage).toBe("complete");
    expect(ylt.getChapterCount("SONG OF SOLOMON")).toBeGreaterThan(0);
    expect(ylt.getVerseText(new VerseRef("SONG OF SOLOMON", 1, 1))).toBeTruthy();
  });

  it("represents Tyndale as a partial translation instead of pretending it is complete", () => {
    const tyndale = loadRuntime("TYNDALE");
    expect(tyndale.coverage).toBe("partial");
    expect(tyndale.getBookIds()).toHaveLength(33);
  });
});
