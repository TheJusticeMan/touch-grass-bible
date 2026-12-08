import type { TranslationManager } from "../core/TranslationManager";
import type { bibleData } from "../models/VerseRef";

export type TranslationToolInfo = {
  code: string;
  shortname: string;
  name: string;
  lang: string | null;
  copyright: string | null;
};

export type LoadedStudyTranslation = {
  code: string;
  bible: bibleData;
};

export type TranslationToolsContext = {
  availableTranslations(): string[];
  defaultTranslation(): string;
  loadTranslation(code: string): Promise<LoadedStudyTranslation | undefined>;
  listTranslations(): TranslationToolInfo[];
};

type TranslationManagerForTools = Pick<
  TranslationManager,
  "availableTranslations" | "ensureLoaded" | "getTranslationMetadata"
>;

function textOrNull(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

export function createAppTranslationToolsContext(
  manager: TranslationManagerForTools,
  getDefaultTranslation: () => string,
): TranslationToolsContext {
  return {
    availableTranslations: () => [...manager.availableTranslations],
    defaultTranslation: getDefaultTranslation,
    async loadTranslation(code) {
      const bible = await manager.ensureLoaded(code);
      return bible ? { code, bible } : undefined;
    },
    listTranslations: () =>
      manager.availableTranslations.map(code => {
        const info = manager.getTranslationMetadata(code);
        return {
          code,
          shortname: textOrNull(info?.shortname) ?? code,
          name: textOrNull(info?.name) ?? code,
          lang: textOrNull(info?.lang),
          copyright: textOrNull(info?.copyright_statement),
        };
      }),
  };
}
