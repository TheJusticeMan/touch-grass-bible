import { van, type CommandPaletteState, type stateMapping } from "@touchgrass/framework";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { VerseRef, type bibleData } from "../models/VerseRef";
import type BibleSearchPlugin from "./Search";
import { GoToVerseCategory } from "./Search";

const johnChapter3 = ["", ...Array.from({ length: 16 }, (_, index) => `John 3:${index + 1}`)];
const mockBible: bibleData = {
  JOHN: [[], ["", "John 1:1"], ["", "John 2:1"], johnChapter3],
};

const originalBooks = VerseRef.booksOfTheBible;
const originalTranslations = VerseRef.bibleTranslations;
const originalDefaultTranslation = VerseRef.defaultTranslation;

function makeState(query: string): stateMapping<CommandPaletteState> {
  return {
    expanded: van.state(true),
    query: van.state(query),
    topCategory: van.state(""),
    maxItems: van.state(15),
  };
}

beforeEach(() => {
  VerseRef.booksOfTheBible = ["JOHN"];
  VerseRef.bibleTranslations = { KJV: mockBible };
  VerseRef.defaultTranslation = "KJV";
});

afterEach(() => {
  VerseRef.booksOfTheBible = originalBooks;
  VerseRef.bibleTranslations = originalTranslations;
  VerseRef.defaultTranslation = originalDefaultTranslation;
});

describe("GoToVerseCategory", () => {
  test.each(["John 3:16", "John3:16", "John:3,16"])("shows a direct reference query: %s", query => {
    const category = new GoToVerseCategory(makeState(query), {} as BibleSearchPlugin);

    expect(category.getItems()).toEqual([{ book: "JOHN", chapter: 3, verse: 16 }]);
  });

  test("selecting a direct reference navigates to the matching verse", () => {
    const app = { verseState: { val: new VerseRef("JOHN", 1, 1) } };
    const plugin = { app } as unknown as BibleSearchPlugin;
    const category = new GoToVerseCategory(makeState("John 3:16"), plugin);
    const command = category.renderItem(category.getItems()[0]);

    expect(command.click?.()).toBe(true);
    expect(app.verseState.val).toEqual(new VerseRef("JOHN", 3, 16));
  });

  test("describes reference entry and displays its placeholder hint", () => {
    const category = new GoToVerseCategory(makeState(""), {} as BibleSearchPlugin);

    expect(category.description.val).toBe("Navigate by reference or browse books and chapters");
    expect(category.searchPlaceholder).toBe("Type a reference (e.g. John 3:16)");
  });
});
