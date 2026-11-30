import {
  CommandCategory,
  CommandItem,
  CommandPaletteState,
  slider,
  stateMapping,
  van,
} from "@touchgrass/framework";
import Plugin from "src/core/Plugin";

/**
 * Registers the app's appearance controls in the command palette.
 *
 * The plugin currently contributes the font-size category and relies on the
 * host's registration lifecycle to remove it when disabled.
 *
 * @see AppearanceCategory
 */
export default class AppearancePlugin extends Plugin {
  async onload(): Promise<void> {
    this.registerPalette("appearance", ({ state }) => new AppearanceCategory(state, this));
  }
}

/**
 * Command-palette surface for app appearance preferences.
 *
 * The category exposes font size through a shared slider control; updates are
 * applied by `TouchGrassBibleApp.setFontSize()` and saved immediately. Its
 * command list is otherwise empty, so the slider is rendered as a category extra.
 *
 * @see AppearancePlugin
 */
class AppearanceCategory extends CommandCategory<string> {
  allItems = van.state<string[]>([]);
  criteria: Array<(item: string) => string> = [item => item];

  constructor(
    state: stateMapping<CommandPaletteState>,
    public plugin: AppearancePlugin,
  ) {
    super(state, "Appearance", "Customize the appearance of Touch Grass Bible");
    this.extras = van.derive(() => [
      {
        title: "Font Size",
        description: "Adjust the font size of the Bible text",
        extras: slider({
          value: this.plugin.app.settings.style.fontSize,
          onchange: (value: number) => this.plugin.app.setFontSize(value, true),
        }),
      },
    ]);

    this.allItems = van.state<string[]>([]);
  }

  renderItem(command: string): CommandItem {
    return {
      title: command,
      description: "No appearance settings available yet",
    };
  }
}
