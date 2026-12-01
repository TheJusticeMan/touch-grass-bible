import info from "@build-info";
import {
  SettingPagePaletteCategory,
  SettingRootPageList,
  SettingsCategoryID,
  SettingsPageCategoryID,
} from "@touchgrass/framework";
import { MAX_BASE_FONT_SIZE, MIN_BASE_FONT_SIZE } from "src/ui/pinchZoom";
import van from "vanjs-core";
import { DEFAULT_SETTINGS } from "../config/TGAppSettings";
import Plugin from "../core/Plugin";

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
 */
export default class SettingsPlugin extends Plugin {
  /**
   * Registers appearance, plugin, external-plugin, and extra settings pages.
   */
  async onload(): Promise<void> {
    const fontsize = van.state(DEFAULT_SETTINGS.style.fontSize);
    van.derive(() => {
      const value = fontsize.val;
      DEFAULT_SETTINGS.style.fontSize = value;
      this.app.setFontSize(value, true);
    });
    this.registerSettingPage({
      label: "Appearance",
      description: "Customize the appearance of the app",
      items: [
        {
          kind: "setting",
          label: "Font size",
          type: "range",
          value: fontsize,
          min: MIN_BASE_FONT_SIZE,
          max: MAX_BASE_FONT_SIZE,
        },
      ],
    });

    this.registerSettingPage({
      label: "Plugins",
      description: "Manage installed plugins",
      items: van.derive(
        () => (
          void this.app.plugins.children.val,
          Array.from(this.app.plugins.plugins.values()).map(({ manifest }) => {
            const reactive = van.state(this.app.plugins.isEnabled(manifest.id));
            van.derive(() => {
              const value = reactive.val;
              setTimeout(() => this.app.plugins.toggle(manifest.id, value));
            });
            return {
              kind: "setting",
              label: manifest.name,
              description: manifest.description,
              type: "boolean",
              value: reactive,
            };
          })
        ),
      ),
    });

    if (this.app.externalPlugins) {
      const installedPlugins = van.state<string[]>([]);

      const refreshInstalledPlugins = async () => {
        try {
          installedPlugins.val = await this.app.externalPlugins!.getInstalledPlugins();
        } catch (error) {
          this.app.console.error("Failed to read installed plugins:", error);
        }
      };

      void refreshInstalledPlugins();

      this.registerSettingPage({
        label: "External plugins",
        description: "Install and manage external JavaScript plugins",
        items: van.derive(() => [
          {
            kind: "action" as const,
            label: "Install plugin",
            description: "Upload a trusted JavaScript plugin (.js); plugins have full app access.",
            click: () => {
              this.app.files.uploadTextFile(
                ".js",
                jsCode => {
                  const filename = `plugin-${Date.now()}.js`;
                  void this.app
                    .externalPlugins!.installPlugin(jsCode, filename)
                    .then(async () => {
                      const report = await this.app.externalPlugins!.loadAll();
                      await refreshInstalledPlugins();
                      const failure = report.failed.find(result => result.filename === filename);
                      if (failure) {
                        this.app.console.error(
                          `Plugin file was saved but failed to load: ${filename}`,
                          failure.error,
                        );
                        return;
                      }
                      this.app.console.log(`Plugin installed and loaded: ${filename}`);
                    })
                    .catch(error => this.app.console.error(`Failed to install plugin "${filename}":`, error));
                },
                error => this.app.console.error("Failed to upload plugin:", error),
                message => this.app.console.warn(message),
              );
            },
          },
          ...installedPlugins.val.map(filename => ({
            kind: "action" as const,
            label: `Uninstall: ${filename}`,
            description: "Remove this plugin",
            click: async () => {
              const confirmed = await this.app.commandPalette.confirm(`Uninstall plugin: ${filename}?`);
              if (!confirmed) return;
              try {
                await this.app.externalPlugins!.uninstallPlugin(filename);
                this.app.console.log(`Plugin uninstalled: ${filename}`);
                await refreshInstalledPlugins();
              } catch (error) {
                this.app.console.error(`Failed to uninstall plugin "${filename}":`, error);
              }
            },
          })),
        ]),
      });
    }

    const debugConsole = van.state(false);
    van.derive(() => {
      this.app.console.enabled = debugConsole.val;
      this.app.settings.enableLogging = debugConsole.val;
      this.app.settingsStore.save();
    });

    this.registerSettingPage({
      label: "Extra",
      description: "Manage extra app settings",
      items: [
        {
          kind: "setting",
          label: "Debug console",
          description: "Toggle the in-app debug console",
          type: "boolean",
          value: debugConsole,
        },
        {
          kind: "action",
          label: "Download settings",
          description: "Export the current app settings",
          click: () => {
            this.app.settingsStore.save();
            this.app.files.downloadFile("TouchGrassBibleSettings.json", this.app.settings);
            return false;
          },
        },
        {
          kind: "action",
          label: "Upload settings",
          description: "Import app settings from a file",
          click: async () => {
            this.app.files.uploadFile(
              ".json",
              newSettings => {
                this.app.settings = Object.assign({}, DEFAULT_SETTINGS, newSettings as object);
                this.app.settingsStore.save();
              },
              error => this.app.console.error("Failed to parse settings file:", error),
              message => this.app.console.warn(message),
            );
          },
        },
        {
          kind: "action",
          label: "Reset settings",
          description: "Reset all app settings to default",
          click: async () => {
            const confirmed = await this.app.commandPalette.confirm(
              "Are you sure you want to delete all your data including bookmarks?",
            );
            if (!confirmed) return;
            this.app.settings = { ...DEFAULT_SETTINGS };
            this.app.settingsStore.save();
          },
        },
        {
          kind: "action",
          label: "Keyboard Shortcuts",
          description:
            "Ctrl+Enter -> Open command palette\n" +
            "Escape -> Close palette\n" +
            "Arrow Up/Down -> Navigate palette items\n" +
            "Enter -> Select item\n" +
            "Backspace -> Go back in navigation\n" +
            "Arrow Right -> Open navigation panel",
          click: () => {},
        },
        {
          kind: "action",
          label: info.name,
          description: `Version: ${info.version}\nAuthor: ${info.author}\nBuilt: ${new Date(
            info.build,
          ).toString()}\nLicense: ${info.license}\n\n${info.description}`,
          click: () => {},
        },
      ],
    });

    const currentSettingPage = this.app.commandPalette.useState(this.app.rootSettingPages.val[0]);

    this.registerPalette(
      SettingsCategoryID,
      ({ state }) =>
        new SettingRootPageList(state, this.app.rootSettingPages, item => (currentSettingPage.val = item)),
    );
    this.registerPalette(
      SettingsPageCategoryID,
      ({ state }) => new SettingPagePaletteCategory(state, currentSettingPage),
      true, // hidden by default
    );
  }
}
