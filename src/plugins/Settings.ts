import info from "@build-info";
import { mergeReactive } from "@touchgrass/framework";
import { MAX_BASE_FONT_SIZE, MIN_BASE_FONT_SIZE } from "src/ui/pinchZoom";
import van from "vanjs-core";
import { DEFAULT_SETTINGS, TGAppSettings } from "../config/TGAppSettings";
import Plugin from "../core/Plugin";

/**
 * Registers the app's built-in Settings pages.
 *
 * The framework owns the shared settings-list and settings-page palette
 * categories; this plugin only contributes app-specific page contents.
 *
 * @remarks
 * Page registrations use the plugin lifecycle helper, so unloading this plugin
 * removes its pages while framework-owned navigation remains available.
 *
 * @see SettingsUI
 */
export default class SettingsPlugin extends Plugin {
  /**
   * Registers appearance, plugin, external-plugin, and extra settings pages.
   */
  async onload(): Promise<void> {
    this.registerSettingPage({
      id: "appearance",
      label: "Appearance",
      description: "Choose how the app looks and feels",
      items: [
        {
          kind: "setting",
          label: "Font Size",
          type: "range",
          value: this.app.settings.fontSize,
          min: MIN_BASE_FONT_SIZE,
          max: MAX_BASE_FONT_SIZE,
        },
      ],
    });

    this.registerSettingPage({
      id: "plugins",
      label: "Features",
      description: "Choose which parts of the app are available",
      items: van.derive(
        () => (
          void this.app.plugins.children.val,
          Array.from(this.app.plugins.plugins.values()).map(({ manifest }) => {
            const reactive = van.state(this.app.plugins.isEnabled(manifest.id));
            van.derive(() =>
              setTimeout(
                () =>
                  this.app.plugins.isEnabled(manifest.id) !== reactive.val &&
                  this.app.plugins.toggle(manifest.id, reactive.val),
              ),
            );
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
        id: "external-plugins",
        label: "Add-Ons",
        description: "Manage trusted extras that personalize your app",
        items: van.derive(() => [
          {
            kind: "action" as const,
            label: "Choose an Add-On",
            description: "Only use software from people you trust; it can access your app and saved data",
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
          ...installedPlugins.val.map(filename => {
            const displayName = filename.endsWith(".js") ? filename.slice(0, -3) : filename;
            return {
              kind: "action" as const,
              label: "Remove Add-On",
              description: `Installed as ${displayName}. Choose it again to restore it`,
              click: async () => {
                const confirmed = await this.app.commandPalette.confirm(
                  `Remove ${displayName} from this app?`,
                );
                if (!confirmed) return;
                try {
                  await this.app.externalPlugins!.uninstallPlugin(filename);
                  this.app.console.log(`Plugin uninstalled: ${filename}`);
                  await refreshInstalledPlugins();
                } catch (error) {
                  this.app.console.error(`Failed to uninstall plugin: ${filename}`, error);
                }
              },
            };
          }),
        ]),
      });
    }

    this.registerSettingPage({
      id: "extra",
      label: "More Options",
      description: "Manage troubleshooting, backups, and shortcuts",
      items: [
        {
          kind: "setting",
          label: "Troubleshooting Details",
          description: "Show messages that can help diagnose problems",
          type: "boolean",
          value: this.app.settings.enableLogging,
        },
        {
          kind: "action",
          label: "Download Settings",
          description: "Save a copy of your preferences",
          click: () => {
            this.app.files.downloadFile("TouchGrassBibleSettings.json", this.app.settings);
            return false;
          },
        },
        {
          kind: "action",
          label: "Restore Preferences",
          description: "Use a saved copy of your app options",
          click: async () => {
            this.app.files.uploadFile(
              ".json",
              newSettings => {
                mergeReactive(this.app.settings, newSettings as Partial<TGAppSettings>);
              },
              error => this.app.console.error("Failed to parse settings file:", error),
              message => this.app.console.warn(message),
            );
          },
        },
        {
          kind: "action",
          label: "Restore Default Preferences",
          description: "Return app options to their original choices",
          click: async () => {
            const confirmed = await this.app.commandPalette.confirm(
              "Are you sure you want to delete all your data including bookmarks?",
            );
            if (!confirmed) return;
            mergeReactive(this.app.settings, DEFAULT_SETTINGS);
          },
        },
        {
          kind: "action",
          label: "Keyboard Shortcuts",
          description:
            "Ctrl+Enter opens search\n" +
            "Escape closes the menu\n" +
            "Arrow keys move between choices\n" +
            "Enter selects a choice\n" +
            "Backspace returns to the previous section\n" +
            "Arrow Right opens the next section",
          click: () => {},
        },
        {
          kind: "action",
          label: info.name,
          description: `Version ${info.version}\nCreated by ${info.author}\nUpdated ${new Date(
            info.build,
          ).toString()}\nLicense ${info.license}\n\n${info.description}`,
          click: () => {},
        },
      ],
    });
  }
}
