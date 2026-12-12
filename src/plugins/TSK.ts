import { CommandCategory, CommandItem, CommandPaletteState, stateMapping, van } from "@touchgrass/framework";
import { Waypoints } from "lucide";
import { VerseRef, VerseRefRange } from "src/models/VerseRef";
import Plugin from "../core/Plugin";
import { createBibleGetCrossReferencesTool, rankCrossReferences } from "./TSKTools";
import { TSKCrossRefCategoryID } from "./categoryIDs";
import { createAppTranslationToolsContext } from "./toolContexts";

type OSIS = string; // OSIS reference format, e.g., "Gen.1.1"

/**
 * Loads Treasury of Scripture Knowledge data and exposes ranked cross-references.
 *
 * The plugin registers a palette category, a contextual verse action, and the
 * `bible_get_cross_references` tool. It parses OSIS targets as verse or passage
 * ranges, renders the full span, and navigates to the range's first verse.
 *
 * @remarks
 * If the cross-reference asset is unavailable, the plugin logs the failure and
 * keeps an empty map. TSK+ entries are study leads; their vote/rank data should
 * not be presented as proof of an explicit textual link.
 *
 * @see CrossRefCategory
 * @see VerseRef
 */
export default class TSK extends Plugin {
  crossRefs: { [OSIS: string]: [OSIS, number][] } = {};
  async onload(): Promise<void> {
    try {
      this.crossRefs = await this.app.files.loadJSON<{
        [OSIS: string]: [OSIS, number][];
      }>("assets/crossrefs.json");
    } catch (e) {
      this.console.error("Failed to load crossrefs.json. Cross references will be unavailable.", e);
    }
    this.registerPalette(TSKCrossRefCategoryID, ({ state }) => new CrossRefCategory(state, this));
    const translationContext = createAppTranslationToolsContext(
      this.app.translationManager,
      () => this.app.translationState.val,
    );
    this.addAPIcommand(createBibleGetCrossReferencesTool(translationContext, this.crossRefs));

    this.addVerseAction({
      id: "cross-ref",
      name: "View cross references (TSK+)",
      description:
        "View cross references for this verse from the Treasury of Scripture Knowledge and related resources",
      icon: Waypoints,
      isAvailable: verseInfo => this.crossReferenceRangesForVerse(verseInfo.verse).length > 0,
      onTrigger: verseInfo => {
        this.app.verseState.val = verseInfo.verse;
        this.app.commandPalette.open({ topCategory: TSKCrossRefCategoryID });
      },
    });
  }

  crossReferenceRangesForVerseWithScores(
    verse: VerseRef,
    limit = 50,
  ): { verse: VerseRefRange; votes: number }[] {
    return rankCrossReferences(this.crossRefs, verse.toOSIS(), limit).map(({ reference, votes }) => ({
      verse: VerseRefRange.fromOSIS(reference),
      votes,
    }));
  }

  crossReferenceRangesForVerse(verse: VerseRef): VerseRefRange[] {
    return this.crossReferenceRangesForVerseWithScores(verse).map(entry => entry.verse);
  }

  crossRefsForVerseWithScores(verse: VerseRef, limit = 50): { verse: VerseRef; votes: number }[] {
    return this.crossReferenceRangesForVerseWithScores(verse, limit).map(({ verse: range, votes }) => ({
      verse: range.start,
      votes,
    }));
  }

  /** Legacy single-verse view; range suggestions resolve to their first verse. */
  crossRefsForVerse(verse: VerseRef): VerseRef[] {
    return this.crossReferenceRangesForVerse(verse).map(range => range.start);
  }
}

/**
 * Palette category that follows the app's selected verse and lists its TSK+ links.
 *
 * The category derives its title and items from `verseState`, searches both
 * references and verse text, and renders target passages. Selecting a result
 * updates the current verse and keeps the palette in the cross-reference flow.
 *
 * @see TSK
 * @see VerseRef
 */
class CrossRefCategory extends CommandCategory<VerseRefRange> {
  allItems = van.state<VerseRefRange[]>([]);
  criteria: Array<(item: VerseRefRange) => string> = [
    range => range.toString(),
    range =>
      this.plugin.app.translationManager.getRangeText(range, this.plugin.app.translationState.val) ?? "",
  ];

  constructor(
    state: stateMapping<CommandPaletteState>,
    public plugin: TSK,
  ) {
    super(state, "Cross references (TSK+)", "Cross references for the selected verse");
    this.allItems = van.derive(() => {
      const verse = this.plugin.app.verseState.val;

      if (verse) {
        this.title.val = `Cross references for ${verse.toString()}`;
        return this.plugin.crossReferenceRangesForVerse(verse);
      }

      this.title.val = "Cross references (TSK+)";
      return [];
    });
  }

  renderItem(range: VerseRefRange): CommandItem {
    return {
      title: range.toString(),
      description:
        this.plugin.app.translationManager.getRangeText(range, this.plugin.app.translationState.val) ?? "",
      context: () => {
        this.plugin.app.verseState.val = range.start;
        return { topCategory: TSKCrossRefCategoryID };
      },
      click: () => {
        this.plugin.app.verseState.val = range.start;
        this.updateViewState({ topCategory: TSKCrossRefCategoryID });
        return true;
      },
    };
  }
}
