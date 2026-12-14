import type { Tool } from "../core/ToolsAPI";
import { VerseRef, VerseRefRange } from "../models/VerseRef";
import type { TranslationToolsContext } from "./toolContexts";
import { resolveAvailableTranslation } from "./toolUtils";

export type CrossReferenceToolArgs = { osis: string; translation?: string; limit?: number };
export type CrossReferenceToolResult = {
  source: string;
  reference: string;
  osis: string;
  translation: string;
  references: {
    reference: string;
    osis: string;
    startOsis: string;
    endOsis: string;
    isRange: boolean;
    votes: number;
    text: string | null;
  }[];
};

const MAX_CROSS_REFERENCE_RESULTS = 50;

export function rankCrossReferences(
  crossReferences: Record<string, [string, number][]>,
  osis: string,
  limit = 20,
): { reference: string; votes: number }[] {
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_CROSS_REFERENCE_RESULTS) {
    throw new Error(`Cross-reference limit must be an integer between 1 and ${MAX_CROSS_REFERENCE_RESULTS}.`);
  }
  return (crossReferences[osis] ?? [])
    .filter(([reference, score]) => typeof reference === "string" && Number.isFinite(score))
    .slice()
    .sort((left, right) => right[1] - left[1])
    .slice(0, limit)
    .map(([reference, votes]) => ({ reference, votes }));
}

export function createBibleGetCrossReferencesTool(
  translationContext: TranslationToolsContext,
  crossReferences: Record<string, [string, number][]>,
): Tool<CrossReferenceToolArgs, CrossReferenceToolResult> {
  return {
    displayName: "Find Related Passages",
    definition: {
      function: {
        name: "bible_get_cross_references",
        description:
          "Suggest passages from Treasury of Scripture Knowledge (TSK+); these are study leads, not proof of a direct link.",
        parameters: {
          type: "object",
          properties: {
            osis: {
              type: "string",
              trim: true,
              pattern: "^[A-Za-z0-9]+\\.[1-9][0-9]*\\.[1-9][0-9]*$",
            },
            translation: { type: "string", minLength: 1, maxLength: 40 },
            limit: { type: "integer", minimum: 1, maximum: MAX_CROSS_REFERENCE_RESULTS },
          },
          required: ["osis"],
          additionalProperties: false,
        },
      },
    },
    getActivityText: args => {
      const [bookCode, chapterText, verseText] = args.osis.trim().split(".");
      const book = VerseRef.BookShortNames.find(
        candidate => candidate.toLowerCase() === bookCode?.toLowerCase(),
      );
      return book
        ? `Finding related passages for ${book} ${chapterText}:${verseText} in ${
            args.translation || translationContext.defaultTranslation()
          }`
        : "Finding related passages for the selected verse";
    },
    execute: async args => {
      const normalizedOsis = args.osis.trim();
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
        translationContext.defaultTranslation(),
        translationContext.availableTranslations(),
      );
      const loaded = await translationContext.loadTranslation(translation);
      if (!loaded) throw new Error(`Translation data is unavailable: ${translation}`);
      const verse = VerseRef.fromOSIS(`${bookCode}.${chapter}.${verseNumber}`);
      const references = rankCrossReferences(crossReferences, verse.toOSIS(), args.limit ?? 20).map(
        ({ reference, votes }) => {
          const target = VerseRefRange.fromOSIS(reference);
          const text = loaded.bible.getRangeText(target, 50);
          return {
            reference: target.toString(),
            osis: target.toOSIS(),
            startOsis: target.start.toOSIS(),
            endOsis: target.end.toOSIS(),
            isRange: target.isRange,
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
  };
}
