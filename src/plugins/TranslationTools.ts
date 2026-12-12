import type { Tool } from "../core/ToolsAPI";
import type { StudyPassageInput, StudyPassageResult } from "./SearchTools";
import { getPassageFromBible } from "./SearchTools";
import type { TranslationToolsContext } from "./toolContexts";
import { resolveAvailableTranslation } from "./toolUtils";

export type CompareTranslationsArgs = StudyPassageInput & { translations: string[] };
export type CompareTranslationsResult = { reference: string; translations: StudyPassageResult[] };

export function createBibleListTranslationsTool(
  context: TranslationToolsContext,
): Tool<Record<string, never>, ReturnType<TranslationToolsContext["listTranslations"]>> {
  return {
    displayName: "List Available Translations",
    definition: {
      function: {
        name: "bible_list_translations",
        description: "List Bible translations available in this Touch Grass Bible installation.",
        parameters: { type: "object", properties: {}, additionalProperties: false },
      },
    },
    getActivityText: () => "Listing available Bible translations",
    execute: () => context.listTranslations(),
  };
}

export function createBibleCompareTranslationsTool(
  context: TranslationToolsContext,
): Tool<CompareTranslationsArgs, CompareTranslationsResult> {
  return {
    displayName: "Compare Translations",
    definition: {
      function: {
        name: "bible_compare_translations",
        description: "Compare a passage in 2-5 translations without blending their wording.",
        parameters: {
          type: "object",
          properties: {
            book: { type: "string", minLength: 1, maxLength: 80 },
            chapter: { type: "integer", minimum: 1 },
            startVerse: { type: "integer", minimum: 1 },
            endVerse: { type: "integer", minimum: 1 },
            contextVerses: { type: "integer", minimum: 0, maximum: 10 },
            translations: {
              type: "array",
              minItems: 2,
              maxItems: 5,
              items: { type: "string", minLength: 1, maxLength: 40 },
            },
          },
          required: ["book", "chapter", "startVerse", "translations"],
          additionalProperties: false,
        },
      },
    },
    getActivityText: args =>
      `Comparing ${args.book} ${args.chapter}:${args.startVerse} in ${args.translations.join(", ")}`,
    execute: async args => {
      const codes = args.translations.map(code =>
        resolveAvailableTranslation(code, context.defaultTranslation(), context.availableTranslations()),
      );
      if (new Set(codes).size !== codes.length) throw new Error("Choose each translation only once.");
      const translations = await Promise.all(
        codes.map(async code => {
          const loaded = await context.loadTranslation(code);
          if (!loaded) throw new Error(`Translation data is unavailable: ${code}`);
          return getPassageFromBible(loaded.bible, args, loaded.code);
        }),
      );
      return { reference: translations[0].reference, translations };
    },
  };
}
