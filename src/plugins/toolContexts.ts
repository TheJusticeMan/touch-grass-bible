import type { TranslationManager } from "../core/TranslationManager";
import type { BibleRuntime } from "../models/BibleRuntime";

export type TranslationToolInfo = {
  code: string;
  shortname: string;
  name: string;
  lang: string | null;
  copyright: string | null;
};

export type LoadedStudyTranslation = {
  code: string;
  bible: BibleRuntime;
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
          shortname: info?.shortName ?? code,
          name: info?.name ?? code,
          lang: info?.language ?? null,
          copyright: info?.rights.statement ?? null,
        };
      }),
  };
}
