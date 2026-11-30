import van, { State } from "vanjs-core";
import { App } from "./App";
import {
  COMMAND_PALETTE_CONFIG_NAME,
  CommandPaletteSettings,
  DEFAULT_COMMAND_PALETTE_SETTINGS,
} from "./CommandPaletteSettings";
import { SettingsStore } from "./SettingsStore";

type IdCarrier = { id: string };

/**
 * Loads, normalizes, and persists command-palette category preferences.
 *
 * The controller owns the saved category order and disabled-category list,
 * applies ordering to the reactive category registry, and clears the active
 * category if it is disabled. Settings are stored through `SettingsStore` under
 * the framework's command-palette configuration key.
 *
 * @typeParam TPalette - Registered category wrapper with a stable `id`.
 * @remarks
 * Call `initializeSettings()` after categories/settings storage are available.
 * Mutations made before initialization are applied in memory but are not saved;
 * changes afterward are persisted with the configured delay. The legacy
 * `bookmarks` category ID is normalized to `knowledge-base` on load/update.
 *
 * @see CommandPaletteSettings
 * @see SettingsStore
 */
export class PaletteSettingsController<TPalette extends IdCarrier> {
  private readonly settingsStore: SettingsStore<CommandPaletteSettings>;
  private readonly disabledPaletteIds = van.state<string[]>([]);
  private categoryOrder: string[] = [];
  private settingsInitialized = false;
  private applyingSettings = false;

  constructor(
    app: App,
    private readonly registeredPalettes: State<TPalette[]>,
    private readonly topCategory: State<string>,
  ) {
    this.settingsStore = new SettingsStore<CommandPaletteSettings>({
      defaultValue: DEFAULT_COMMAND_PALETTE_SETTINGS,
      defaultSaveDelayMs: 500,
      fileManager: app.files,
      fileName: COMMAND_PALETTE_CONFIG_NAME,
    });
  }

  async initializeSettings(): Promise<void> {
    const settings = await this.settingsStore.load(DEFAULT_COMMAND_PALETTE_SETTINGS);
    this.applySettings(settings);
    this.settingsInitialized = true;
  }

  isCategoryDisabled(id: string): boolean {
    return this.disabledPaletteIds.val.includes(id);
  }

  private migrateLegacyPaletteIds(ids: string[]): string[] {
    return ids.map(id => (id === "bookmarks" ? "knowledge-base" : id));
  }

  setDisabledPalettes(ids: string[]): void {
    const normalized = [...new Set(this.migrateLegacyPaletteIds(ids))];
    this.disabledPaletteIds.val = normalized;

    if (normalized.includes(this.topCategory.val)) {
      this.topCategory.val = "";
    }

    this.onSettingsChanged();
  }

  disableCategory(id: string): void {
    if (this.isCategoryDisabled(id)) return;
    if (!this.registeredPalettes.val.some(p => p.id === id)) return;
    this.setDisabledPalettes([...this.disabledPaletteIds.val, id]);
  }

  enableCategory(id: string): void {
    if (!this.isCategoryDisabled(id)) return;
    this.setDisabledPalettes(this.disabledPaletteIds.val.filter(disabledId => disabledId !== id));
  }

  getDisabledPalettes(): string[] {
    return [...this.disabledPaletteIds.val];
  }

  setCategoryOrder(order: string[]): void {
    this.categoryOrder = [...new Set(this.migrateLegacyPaletteIds(order))];
    this.applyCategoryOrder();
    this.onSettingsChanged();
  }

  getCategoryOrder(): string[] {
    return [...this.categoryOrder];
  }

  applyCategoryOrder(): void {
    if (!this.categoryOrder.length) return;

    const order = this.categoryOrder;
    this.registeredPalettes.val = [...this.registeredPalettes.val].sort((a, b) => {
      const ai = order.indexOf(a.id);
      const bi = order.indexOf(b.id);
      const aIndex = ai === -1 ? Number.MAX_SAFE_INTEGER : ai;
      const bIndex = bi === -1 ? Number.MAX_SAFE_INTEGER : bi;
      return aIndex - bIndex;
    });
  }

  private applySettings(settings: CommandPaletteSettings): void {
    this.applyingSettings = true;
    this.setCategoryOrder(settings.categoryOrder);
    this.setDisabledPalettes(settings.disabledPalettes);
    this.applyingSettings = false;
  }

  private onSettingsChanged(): void {
    if (!this.settingsInitialized || this.applyingSettings) return;
    this.settingsStore.saveAfterDelay({
      categoryOrder: this.getCategoryOrder(),
      disabledPalettes: this.getDisabledPalettes(),
    });
  }
}
