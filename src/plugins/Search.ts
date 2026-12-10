import { CommandCategory, CommandItem, CommandPaletteState, stateMapping, van } from "@touchgrass/framework";
import Plugin from "../core/Plugin";
import { VerseRef, bibleData } from "../models/VerseRef";
import { BibleSearchCategoryID, GoToVerseCategoryID, TSKCrossRefCategoryID } from "./categoryIDs";
import { BibleMatch, parseGoToVerseQuery } from "./searchParser.ts";
import {
  createBibleGetChapterTool,
  createBibleGetPassageTool,
  createBibleGetVerseTool,
  createBibleSearchTool,
} from "./SearchTools";
import { createAppTranslationToolsContext } from "./toolContexts";

/**
 * Registers Bible text search, structured verse navigation, and passage lookup.
 *
 * The plugin adds separate palette categories for substring search and
 * book/chapter/verse parsing. It also exposes tools for verse/chapter lookup,
 * phrase search, and passage retrieval using available translations.
 *
 * @remarks
 * Search categories depend on loaded translation data. Tool callers receive an
 * explicit error when the requested translation cannot be resolved or loaded.
 *
 * @see BibleSearchCategory
 * @see GoToVerseCategory
 * @see TranslationManager
 */
export default class BibleSearchPlugin extends Plugin {
  async onload(): Promise<void> {
    this.registerPalette(BibleSearchCategoryID, ({ state }) => new BibleSearchCategory(state, this));
    this.registerPalette(GoToVerseCategoryID, ({ state }) => new GoToVerseCategory(state, this));
    const translationContext = createAppTranslationToolsContext(
      this.app.translationManager,
      () => this.app.translationState.val,
    );
    this.addAPIcommand(createBibleGetVerseTool(translationContext));
    this.addAPIcommand(createBibleGetChapterTool(translationContext));
    this.addAPIcommand(createBibleGetPassageTool(translationContext));
    this.addAPIcommand(createBibleSearchTool(translationContext));
  }
}

/**
 * Command-palette category that scans the active Bible text for verse matches.
 *
 * It searches the currently selected `VerseRef.bible` for case-insensitive
 * substring matches, stops collecting at the palette item limit, and renders
 * each match with its verse text.
 *
 * @remarks
 * An empty query clears results. Selecting a verse updates the app verse and
 * opens the TSK+ category; context navigation does the same while retaining
 * palette navigation semantics.
 *
 * @see BibleSearchPlugin
 * @see GoToVerseCategory
 */
class BibleSearchCategory extends CommandCategory<VerseRef> {
  allItems = van.state<VerseRef[]>([]);
  criteria: Array<(item: VerseRef) => string> = [verse => verse.toString(), verse => verse.vTXT];
  bible: bibleData = {}; // Default to an empty object

  constructor(
    state: stateMapping<CommandPaletteState>,
    public plugin: BibleSearchPlugin,
  ) {
    super(state, "Search bible", "Search for verses in the Bible");
  }

  getItems(): VerseRef[] {
    this.bible = VerseRef.bible;
    const query = this.state.query.val.trim();
    if (!query) {
      this.allItems.val = [];
      return super.getItems();
    }

    const maxResults = this.state.maxItems.val;

    const results: VerseRef[] = [];
    const quarylcase = query.toLowerCase();

    for (const book in this.bible) {
      const chapters = this.bible[book];
      for (let chapter = 1; chapter < chapters.length; chapter++) {
        const verses = chapters[chapter];
        for (let verse = 1; verse < verses!.length; verse++) {
          if (verses![verse]!.toLowerCase().includes(quarylcase)) {
            results.push(new VerseRef(book, chapter, verse));
            if (results.length >= maxResults) {
              this.allItems.val = results;
              return super.getItems();
            }
          }
        }
      }
    }

    this.allItems.val = results;
    return super.getItems();
  }

  renderItem(verse: VerseRef): CommandItem {
    return {
      title: verse.toString(),
      description: verse.vTXT,
      context: () => {
        this.plugin.app.verseState.val = verse;
        return { topCategory: TSKCrossRefCategoryID };
      },
      click: () => {
        this.plugin.app.verseState.val = verse;
        this.updateViewState({ topCategory: TSKCrossRefCategoryID });
        return true;
      },
    };
  }
}

/**
 * Palette category that progressively parses book, chapter, and verse queries.
 *
 * `parseGoToVerseQuery()` turns the current query into partial or complete
 * `BibleMatch` values. When the category is active with an empty/unmatched query,
 * it offers the canonical book list; selecting a result updates the app verse.
 *
 * @remarks
 * The parser and ranking live in `searchParser.ts`; this category is the palette
 * adapter that presents those matches and routes context/selection to TSK+.
 *
 * @example
 * ```ts
 * const category = new GoToVerseCategory(state, bibleSearchPlugin);
 * ```
 *
 * @see BibleMatch
 * @see BibleSearchPlugin
 */
export class GoToVerseCategory extends CommandCategory<BibleMatch> {
  allItems = van.state<BibleMatch[]>([]);
  searchPlaceholder = "Type a reference (e.g. John 3:16)";
  criteria: Array<(item: BibleMatch) => string> = [
    cmd => `${cmd.book}${cmd.chapter ? ` ${cmd.chapter}` : ""}${cmd.verse ? `:${cmd.verse}` : ""}`,
  ];

  constructor(
    state: stateMapping<CommandPaletteState>,
    public plugin: BibleSearchPlugin,
  ) {
    super(state, "Go to verse", "Navigate by reference or browse books and chapters");
  }

  getItems(): BibleMatch[] {
    this.allItems.val = parseGoToVerseQuery(this.state.query.val, VerseRef.booksOfTheBible, VerseRef.bible);
    if (this.allItems.val.length === 0 && this.state.topCategory.val === GoToVerseCategoryID) {
      this.allItems.val = VerseRef.booksOfTheBible.map(book => ({ book }));
    }

    return this.allItems.val;
  }

  renderItem(command: BibleMatch): CommandItem {
    const { book, chapter, verse } = command;
    const verseRef = new VerseRef(book, chapter ?? 1, verse ?? 1);

    return {
      title: book + (chapter ? ` ${chapter}` : "") + (verse ? `:${verse}` : ""),
      description: verseRef.vTXT,
      context: () => {
        this.plugin.app.verseState.val = verseRef;
        return { topCategory: TSKCrossRefCategoryID };
      },
      click: () => {
        this.plugin.app.verseState.val = verseRef;
        this.updateViewState({ topCategory: TSKCrossRefCategoryID });
        return true;
      },
    };
  }
}
