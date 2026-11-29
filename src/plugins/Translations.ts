import { CommandCategory, CommandItem, CommandPaletteState, stateMapping, van } from "@touchgrass/framework";
import Plugin from "../core/Plugin";
import {
  getPassageFromBible,
  resolveAvailableTranslation,
  type StudyPassageInput,
  type StudyPassageResult,
} from "../core/studyTools.mjs";
import { translation } from "../models/VerseRef";
import { TranslationsCategoryID } from "./categoryIDs";

type CompareTranslationsArgs = StudyPassageInput & { translations: string[] };

type CompareTranslationsResult = {
  reference: string;
  translations: StudyPassageResult[];
};

export default class TranslationsPlugin extends Plugin {
  async onload(): Promise<void> {
    this.registerPalette(TranslationsCategoryID, ({ state }) => new translationCategory(state, this));
    this.addAPIcommand<CompareTranslationsArgs, CompareTranslationsResult>({
      definition: {
        function: {
          name: "bible_compare_translations",
          description: "Compare the same passage in separate translations without blending their wording.",
          parameters: {
            type: "object",
            properties: {
              book: { type: "string" },
              chapter: { type: "integer" },
              startVerse: { type: "integer" },
              endVerse: { type: "integer" },
              contextVerses: { type: "integer" },
              translations: {
                type: "array",
                items: { type: "string" },
                description: "Choose 2–5 available translation shortnames.",
              },
            },
            required: ["book", "chapter", "startVerse", "translations"],
            additionalProperties: false,
          },
        },
      },
      execute: async args => {
        if (args.translations.length < 2 || args.translations.length > 5) {
          throw new Error("Choose between 2 and 5 translations.");
        }
        const codes = args.translations.map(code =>
          resolveAvailableTranslation(
            code,
            this.app.translationState.val,
            this.app.translationManager.availableTranslations,
          ),
        );
        if (new Set(codes).size !== codes.length) {
          throw new Error("Choose each translation only once.");
        }
        const translations = await Promise.all(
          codes.map(async code => {
            const bible = await this.app.translationManager.ensureLoaded(code);
            if (!bible) throw new Error(`Translation data is unavailable: ${code}`);
            return getPassageFromBible(bible, args, code);
          }),
        );
        return { reference: translations[0].reference, translations };
      },
    });
  }

  async switchTranslation(newTranslation: translation): Promise<void> {
    await this.app.translationManager.loadTranslation(newTranslation);
    this.app.translationState.val = newTranslation;
    this.app.settingsStore.saveAfterDelay();
  }
}

class translationCategory extends CommandCategory<string> {
  allItems = van.state<string[]>([]);
  criteria: Array<(item: string) => string> = [
    str => this.plugin.app.translationManager.getTranslationDisplayName(str),
    str => this.plugin.app.translationManager.getTranslationShortName(str),
  ];

  constructor(
    state: stateMapping<CommandPaletteState>,
    public plugin: TranslationsPlugin,
  ) {
    super(state, "Translations", "List of available Bible translations");
    this.allItems = van.derive(() => this.plugin.app.translationManager.availableTranslations);
  }

  renderItem(command: string): CommandItem {
    return {
      title: this.plugin.app.translationManager.getTranslationDisplayName(command),
      description: this.plugin.app.translationManager.getTranslationShortName(command),
      click: () => (void this.plugin.switchTranslation(command as translation), true),
    };
  }
}
