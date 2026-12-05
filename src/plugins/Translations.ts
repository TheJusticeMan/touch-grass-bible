import { CommandCategory, CommandItem, CommandPaletteState, stateMapping, van } from "@touchgrass/framework";
import Plugin from "../core/Plugin";
import { createBibleCompareTranslationsTool, createBibleListTranslationsTool } from "./TranslationTools";
import { createAppTranslationToolsContext } from "./toolContexts";
import { translation } from "../models/VerseRef";
import { TranslationsCategoryID } from "./categoryIDs";

/**
 * Registers translation selection and passage-comparison capabilities.
 *
 * The plugin exposes a palette category and a tool for listing available
 * translations, plus the `bible_compare_translations` tool. Switching first loads the requested data,
 * updates app translation state, then schedules persistence of app settings.
 *
 * @remarks
 * Comparison accepts two to five distinct available translation codes and
 * returns each passage separately rather than blending their wording.
 *
 * @see translationCategory
 * @see TranslationManager
 */
export default class TranslationsPlugin extends Plugin {
  async onload(): Promise<void> {
    this.registerPalette(TranslationsCategoryID, ({ state }) => new translationCategory(state, this));
    const translationContext = createAppTranslationToolsContext(
      this.app.translationManager,
      () => this.app.translationState.val,
    );
    this.addAPIcommand(createBibleListTranslationsTool(translationContext));
    this.addAPIcommand(createBibleCompareTranslationsTool(translationContext));
  }

  async switchTranslation(newTranslation: translation): Promise<void> {
    await this.app.translationManager.loadTranslation(newTranslation);
    this.app.translationState.val = newTranslation;
    this.app.settingsStore.saveAfterDelay();
  }
}

/**
 * Palette category listing the translations discovered by `TranslationManager`.
 *
 * Rows use metadata display names and short names while retaining the canonical
 * translation code as the category item. Selecting a row delegates loading and
 * app-state persistence to `TranslationsPlugin.switchTranslation()`.
 *
 * @see TranslationsPlugin
 * @see TranslationManager
 */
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
