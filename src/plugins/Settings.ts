import info from "@build-info";
import {
  CommandCategory,
  CommandItem,
  CommandPaletteState,
  pluginOptions,
  stateMapping,
  toggle,
} from "@touchgrass/framework";
import van from "vanjs-core";
import { DEFAULT_SETTINGS } from "../config/TGAppSettings";
import Plugin from "../core/Plugin";
import { PluginOptionsCategoryID, SettingsCategoryID } from "./categoryIDs";

type SettingsItem = {
  id: string;
  title: string;
  description: string;
  keywords?: string[];
  click?: () => void | Promise<void>;
  extras?: HTMLElement;
};

/**
 * Registers the app Settings category and built-in Plugin Options category.
 *
 * Settings actions are assembled by `SettingsCategory`; plugin enable/disable
 * rows are provided by the framework's `pluginOptions` category and the app's
 * internal plugin manager.
 *
 * @remarks
 * Registrations use the plugin lifecycle helper, so unloading this plugin
 * removes both categories. External plugin actions appear only when the host
 * has initialized the external-plugin runtime.
 *
 * @see SettingsCategory
 * @see pluginOptions
 */
export default class SettingsPlugin extends Plugin {
  async onload(): Promise<void> {
    this.registerPalette(SettingsCategoryID, ({ state }) => new SettingsCategory(state, this));
    this.registerPalette(PluginOptionsCategoryID, ({ state }) => new pluginOptions(state, this.app.plugins));
  }
}

/**
 * Builds searchable Settings actions for app preferences and data management.
 *
 * The category toggles debug logging, imports/exports and resets settings,
 * exposes keyboard/help and build information, and conditionally offers
 * external-plugin installation, management, and uninstall actions.
 *
 * @remarks
 * Installed plugin filenames are reactive UI state used to rebuild uninstall
 * entries. Item callbacks keep the palette open while asynchronous actions run;
 * destructive reset/uninstall flows use the palette confirmation prompt.
 *
 * @see SettingsPlugin
 * @see SettingsItem
 */
class SettingsCategory extends CommandCategory<SettingsItem> {
  allItems = van.state<SettingsItem[]>([]);
  criteria: Array<(item: SettingsItem) => string> = [
    item => item.title,
    item => item.description,
    item => item.keywords?.join(" ") ?? "",
  ];

  private readonly installedPlugins = van.state<string[]>([]);

  constructor(
    state: stateMapping<CommandPaletteState>,
    public plugin: SettingsPlugin,
  ) {
    super(state, "Settings", "Configure Touch Grass Bible settings");
    this.allItems = van.derive(() => {
      void this.installedPlugins.val;
      return this.buildItems();
    });
  }

  renderItem(item: SettingsItem): CommandItem {
    return {
      title: item.title,
      description: item.description,
      click: item.click
        ? () => {
            void item.click?.();
            return false;
          }
        : undefined,
      extras: item.extras,
    };
  }

  private buildItems(): SettingsItem[] {
    const items: SettingsItem[] = [
      {
        id: "debug-console",
        title: "Debug console",
        description: "Toggle the in-app debug console for logging and debugging purposes",
        keywords: ["logging", "console"],
        extras: toggle({
          checked: this.plugin.app.console.enabled,
          onclick: (e: MouseEvent, state) => {
            e.stopPropagation();
            this.plugin.app.console.enabled = state.val;
            this.plugin.app.settings.enableLogging = state.val;
            this.plugin.app.settingsStore.save();
          },
        }),
      },
      {
        id: "download-settings",
        title: "Download settings",
        description: "Download your current settings as a JSON file",
        click: () => {
          this.plugin.app.settingsStore.save();
          this.plugin.app.files.downloadFile("TouchGrassBibleSettings.json", this.plugin.app.settings);
        },
      },
      {
        id: "upload-settings",
        title: "Upload settings",
        description: "Upload a JSON file to update your settings",
        click: () => {
          this.plugin.app.files.uploadFile(
            ".json",
            newSettings => {
              this.plugin.app.settings = Object.assign({}, DEFAULT_SETTINGS, newSettings as object);
              this.plugin.app.settingsStore.save();
            },
            error => this.plugin.app.console.error("Failed to parse settings file:", error),
            message => this.plugin.app.console.warn(message),
          );
        },
      },
      {
        id: "reset-settings",
        title: "Reset settings",
        description: "Reset settings to default values",
        click: async () => {
          const confirmed = await this.plugin.app.commandPalette.confirm(
            "Are you sure you want to delete all your data including bookmarks?",
          );
          if (!confirmed) return;
          this.plugin.app.settings = { ...DEFAULT_SETTINGS };
          this.plugin.app.settingsStore.save();
        },
      },
    ];

    if (this.plugin.app.externalPlugins) {
      items.push(
        {
          id: "install-plugin",
          title: "Install plugin",
          description: "Upload a trusted JavaScript plugin (.js); plugins have full app access.",
          keywords: ["external", "js"],
          click: () => {
            this.plugin.app.files.uploadTextFile(
              ".js",
              jsCode => {
                const filename = `plugin-${Date.now()}.js`;
                void this.plugin.app
                  .externalPlugins!.installPlugin(jsCode, filename)
                  .then(async () => {
                    const report = await this.plugin.app.externalPlugins!.loadAll();
                    this.installedPlugins.val = await this.plugin.app.externalPlugins!.getInstalledPlugins();
                    const failure = report.failed.find(result => result.filename === filename);
                    if (failure) {
                      this.plugin.app.console.error(
                        `Plugin file was saved but failed to load: ${filename}`,
                        failure.error,
                      );
                      return;
                    }
                    this.plugin.app.console.log(`Plugin installed and loaded: ${filename}`);
                  })
                  .catch(error =>
                    this.plugin.app.console.error(`Failed to install plugin "${filename}":`, error),
                  );
              },
              error => this.plugin.app.console.error("Failed to upload plugin:", error),
              message => this.plugin.app.console.warn(message),
            );
          },
        },
        {
          id: "manage-plugins",
          title: "Manage plugins",
          description: "View and manage installed plugins",
          keywords: ["external", "uninstall"],
          click: async () => {
            try {
              const installedPlugins = await this.plugin.app.externalPlugins!.getInstalledPlugins();
              if (installedPlugins.length === 0) {
                this.plugin.app.console.log("No plugins installed");
                this.installedPlugins.val = [];
                return;
              }

              this.installedPlugins.val = installedPlugins;
            } catch (error) {
              this.plugin.app.console.error("Failed to read installed plugins:", error);
            }
          },
        },
      );

      items.push(
        ...this.installedPlugins.val.map(filename => ({
          id: `uninstall-${filename}`,
          title: `Uninstall: ${filename}`,
          description: "Remove this plugin",
          keywords: [filename, "plugin", "external"],
          click: async () => {
            const confirmed = await this.plugin.app.commandPalette.confirm(`Uninstall plugin: ${filename}?`);
            if (!confirmed) return;
            try {
              await this.plugin.app.externalPlugins!.uninstallPlugin(filename);
              this.plugin.app.console.log(`Plugin uninstalled: ${filename}`);
              this.installedPlugins.val = this.installedPlugins.val.filter(item => item !== filename);
            } catch (error) {
              this.plugin.app.console.error(`Failed to uninstall plugin "${filename}":`, error);
            }
          },
        })),
      );
    }

    items.push(
      {
        id: "keyboard-shortcuts",
        title: "Keyboard shortcuts",
        description:
          "Ctrl+Enter -> Open command palette\n" +
          "Escape -> Close palette\n" +
          "Arrow Up/Down -> Navigate palette items\n" +
          "Enter -> Select item\n" +
          "Backspace -> Go back in navigation\n" +
          "Arrow Right -> Open navigation panel",
        keywords: ["shortcuts", "keyboard", "help"],
      },
      {
        id: "app-info",
        title: info.name,
        description: `Version: ${info.version}\nAuthor: ${info.author}\nBuilt: ${new Date(
          info.build,
        ).toString()}\nLicense: ${info.license}\n\n${info.description}`,
        keywords: ["version", "about", "license"],
      },
    );

    return items;
  }
}
