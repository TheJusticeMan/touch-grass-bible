import { van, type CommandPaletteState, type stateMapping } from "@touchgrass/framework";
import { describe, expect, test } from "vitest";
import { BibleRuntime } from "../models/BibleRuntime";
import { VerseRef } from "../models/VerseRef";
import type BibleSearchPlugin from "./Search";
import { GoToVerseCategory } from "./Search";

const johnChapter3 = [null, ...Array.from({ length: 16 }, (_, index) => `John 3:${index + 1}`)];
const runtime = BibleRuntime.fromLegacyJson("KJV", {
  JOHN: [null, [null, "John 1:1"], [null, "John 2:1"], johnChapter3],
});

function makeState(query: string): stateMapping<CommandPaletteState> {
  return {
    expanded: van.state(true),
    query: van.state(query),
    topCategory: van.state(""),
    maxItems: van.state(15),
  };
}

function makePlugin(verse = new VerseRef("JOHN", 1, 1)) {
  return {
    app: {
      verseState: { val: verse },
      translationState: { val: "KJV" },
      translationManager: {
        getLoadedTranslation: () => runtime,
        getVerseText: (reference: VerseRef) => runtime.getVerseText(reference),
      },
    },
  } as unknown as BibleSearchPlugin;
}

describe("GoToVerseCategory", () => {
  test.each(["John 3:16", "John3:16", "John:3,16"])("shows a direct reference query: %s", query => {
    const category = new GoToVerseCategory(makeState(query), makePlugin());

    expect(category.getItems()).toEqual([{ book: "JOHN", chapter: 3, verse: 16 }]);
  });

  test("selecting a direct reference navigates to the matching verse", () => {
    const plugin = makePlugin();
    const category = new GoToVerseCategory(makeState("John 3:16"), plugin);

    expect(category.renderItem(category.getItems()[0]).click?.()).toBe(true);
    expect(plugin.app.verseState.val).toEqual(new VerseRef("JOHN", 3, 16));
  });

  test("describes reference entry and displays its placeholder hint", () => {
    const category = new GoToVerseCategory(makeState(""), makePlugin());

    expect(category.description.val).toBe("Navigate by reference or browse books and chapters");
    expect(category.searchPlaceholder).toBe("Type a reference (e.g. John 3:16)");
  });
});
