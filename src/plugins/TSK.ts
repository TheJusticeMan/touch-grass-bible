import { CommandCategory, CommandItem, CommandPaletteState, stateMapping, van } from "@touchgrass/framework";
import { Waypoints } from "lucide";
import { VerseRef } from "src/models/VerseRef";
import Plugin from "../core/Plugin";
import { rankCrossReferences, resolveAvailableTranslation } from "../core/studyTools.mjs";
import { TSKCrossRefCategoryID } from "./categoryIDs";

type CrossReferenceToolArgs = {
  osis: string;
  translation?: string;
  limit?: number;
};

type CrossReferenceToolResult = {
  source: string;
  reference: string;
  osis: string;
  translation: string;
  references: { reference: string; osis: string; votes: number; text: string | null }[];
};

type OSIS = string; // OSIS reference format, e.g., "Gen.1.1"

/**
 * Loads Treasury of Scripture Knowledge data and exposes ranked cross-references.
 *
 * The plugin registers a palette category, a contextual verse action, and the
 * `bible_get_cross_references` tool. It converts OSIS references to `VerseRef`
 * values and can attach target verse text from a loaded translation.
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
    this.addAPIcommand<CrossReferenceToolArgs, CrossReferenceToolResult>({
      definition: {
        function: {
          name: "bible_get_cross_references",
          description:
            "Return ranked TSK+ cross-reference suggestions for a Bible verse; these are study leads, not proof of an explicit link.",
          parameters: {
            type: "object",
            properties: {
              osis: { type: "string", description: "Single-verse OSIS reference, e.g. John.3.16." },
              translation: { type: "string" },
              limit: { type: "integer" },
            },
            required: ["osis"],
            additionalProperties: false,
          },
        },
      },
      execute: async args => {
        const normalizedOsis = args.osis.trim();
        if (!/^[A-Za-z0-9]+\.[1-9][0-9]*\.[1-9][0-9]*$/.test(normalizedOsis)) {
          throw new Error(`Invalid single-verse OSIS reference: ${args.osis}`);
        }
        const [requestedBookCode, chapterText, verseText] = normalizedOsis.split(".");
        const bookCode = VerseRef.BookShortNames.find(
          candidate => candidate.toLowerCase() === requestedBookCode?.toLowerCase(),
        );
        const chapter = Number.parseInt(chapterText, 10);
        const verseNumber = Number.parseInt(verseText, 10);
        if (
          !bookCode ||
          !Number.isInteger(chapter) ||
          !Number.isInteger(verseNumber) ||
          chapter < 1 ||
          verseNumber < 1
        ) {
          throw new Error(`Invalid single-verse OSIS reference: ${args.osis}`);
        }
        const translation = resolveAvailableTranslation(
          args.translation,
          this.app.translationState.val,
          this.app.translationManager.availableTranslations,
        );
        const bible = await this.app.translationManager.ensureLoaded(translation);
        if (!bible) throw new Error(`Translation data is unavailable: ${translation}`);
        const verse = VerseRef.fromOSIS(`${bookCode}.${chapter}.${verseNumber}`);
        const references = rankCrossReferences(this.crossRefs, verse.toOSIS(), args.limit ?? 20).map(
          ({ reference, votes }) => {
            const target = VerseRef.fromOSIS(reference);
            const text = bible[target.book]?.[target.chapter]?.[target.verse];
            return {
              reference: `${target.book} ${target.chapter}:${target.verse}`,
              osis: target.toOSIS(),
              votes,
              text: typeof text === "string" ? text : null,
            };
          },
        );
        return {
          source: "Treasury of Scripture Knowledge (TSK+)",
          reference: `${verse.book} ${verse.chapter}:${verse.verse}`,
          osis: verse.toOSIS(),
          translation,
          references,
        };
      },
    });

    this.addVerseAction({
      id: "cross-ref",
      name: "View cross references (TSK+)",
      description:
        "View cross references for this verse from the Treasury of Scripture Knowledge and related resources",
      icon: Waypoints,
      isAvailable: verseInfo => this.crossRefsForVerse(verseInfo.verse).length > 0,
      onTrigger: verseInfo => {
        this.app.verseState.val = verseInfo.verse;
        this.app.commandPalette.open({ topCategory: TSKCrossRefCategoryID });
      },
    });
  }

  crossRefsForVerseWithScores(verse: VerseRef, limit = 50): { verse: VerseRef; votes: number }[] {
    return rankCrossReferences(this.crossRefs, verse.toOSIS(), limit).map(({ reference, votes }) => ({
      verse: VerseRef.fromOSIS(reference),
      votes,
    }));
  }

  crossRefsForVerse(verse: VerseRef): VerseRef[] {
    return [...(this.crossRefs[verse.toOSIS()] ?? [])]
      .sort((left, right) => right[1] - left[1])
      .map(([reference]) => VerseRef.fromOSIS(reference));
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
class CrossRefCategory extends CommandCategory<VerseRef> {
  allItems = van.state<VerseRef[]>([]);
  criteria: Array<(item: VerseRef) => string> = [verse => verse.toString(), verse => verse.vTXT];

  constructor(
    state: stateMapping<CommandPaletteState>,
    public plugin: TSK,
  ) {
    super(state, "Cross references (TSK+)", "Cross references for the selected verse");
    this.allItems = van.derive(() => {
      const verse = this.plugin.app.verseState.val;

      if (verse) {
        this.title.val = `Cross references for ${verse.toString()}`;
        return this.plugin.crossRefsForVerse(verse);
      }

      this.title.val = "Cross references (TSK+)";
      return [];
    });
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
