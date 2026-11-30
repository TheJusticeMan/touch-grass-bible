import van from "vanjs-core";
import { App } from "./App";
import { CommandCategory, CommandPaletteState, Command, CommandItem } from "./CommandPalette";

import { BrowserConsole } from "./MyBrowserConsole";
import { toggle } from "./UIComponents";
import { stateMapping, View } from "./Workspace";

type StateTargetLike<T> = {
  onChange(listener: (value: T, previous: T) => void): () => void;
};

/**
 * Base lifecycle unit for plugin-like objects.
 *
 * `Component` provides a small asynchronous lifecycle with child composition
 * and teardown registration helpers. It is used as the foundation for both the
 * public plugin API and internal plugin manager.
 *
 * @remarks
 * Lifecycle ordering is:
 * 1. `load()` calls `onload()` once.
 * 2. Children are loaded after the parent hook resolves.
 * 3. `unload()` calls `onunload()`, then registered unloaders, then child unload.
 *
 * Repeated `load()` or `unload()` calls are safe and return the current instance.
 *
 * @example
 * ```ts
 * class MyComponent extends Component {
 *   async onload(): Promise<void> {
 *     this.registerUnload(() => console.log("cleanup"));
 *   }
 * }
 *
 * const component = new MyComponent();
 * await component.load();
 * await component.unload();
 * ```
 */
export abstract class Component {
  /** Indicates whether this component has completed a successful load cycle. */
  private loaded = false;

  /** Child components that inherit this component's lifecycle. */
  private children: Component[] = [];

  /**
   * Teardown callbacks executed during `unload()`.
   *
   * Use `registerUnload()` to add callbacks so cleanup remains centralized.
   */
  unloaders: (() => void)[] = [];

  /**
   * Loads this component once, then loads all child components.
   *
   * @returns The current instance for fluent chaining.
   */
  async load() {
    if (this.loaded) return this; // Prevent double load

    try {
      await this.onload();
      this.loaded = true;
      await Promise.all(this.children.map(child => child.load()));
      return this;
    } catch (error) {
      if (this.loaded) {
        try {
          await this.unload();
        } catch {
          // Preserve the startup error; cleanup errors must not hide its cause.
        }
      } else {
        try {
          await this.onunload();
        } catch {
          // Continue running registered cleanup callbacks.
        }
        this.runUnloaders();
        await Promise.allSettled(this.children.map(child => child.unload()));
      }
      this.loaded = false;
      throw error;
    }
  }

  /**
   * Unloads this component once, running teardown callbacks and child unloads.
   *
   * @returns The current instance for fluent chaining.
   */
  async unload() {
    if (!this.loaded) return this; // Prevent double unload

    const errors: unknown[] = [];
    try {
      await this.onunload();
    } catch (error) {
      errors.push(error);
    }
    errors.push(...this.runUnloaders());

    const childResults = await Promise.allSettled(this.children.map(child => child.unload()));
    for (const result of childResults) {
      if (result.status === "rejected") errors.push(result.reason);
    }

    this.loaded = false;
    if (errors.length === 1) throw errors[0];
    if (errors.length > 1) throw new AggregateError(errors, "Component cleanup failed.");
    return this;
  }

  private runUnloaders(): unknown[] {
    const errors: unknown[] = [];
    const unloaders = this.unloaders.splice(0);
    for (const unload of unloaders) {
      try {
        unload();
      } catch (error) {
        errors.push(error);
      }
    }
    return errors;
  }

  /**
   * Adds a child component to lifecycle management.
   *
   * If this component is already loaded, the child is loaded immediately.
   *
   * @param child - Child component to register.
   * @returns The current instance for fluent chaining.
   */
  async addChild(child: Component) {
    this.children.push(child);
    if (this.loaded) await child.load();
    return this;
  }

  /**
   * Removes a child component from lifecycle management.
   *
   * If this component is loaded, the child is unloaded before removal completes.
   *
   * @param child - Child component to remove.
   * @returns The current instance for fluent chaining.
   */
  async removeChild(child: Component) {
    const index = this.children.indexOf(child);
    if (index === -1) return this;
    this.children.splice(index, 1);
    if (this.loaded) await child.unload();
    return this;
  }

  hasChild(child: Component): boolean {
    return this.children.includes(child);
  }

  /**
   * Registers a callback to be executed during `unload()`.
   *
   * @param unloadFunc - Callback used to reverse work done during setup.
   * @returns The current instance for fluent chaining.
   */
  registerUnload(unloadFunc: () => void) {
    this.unloaders.push(unloadFunc);
    return this;
  }

  /**
   * Optional lifecycle hook executed during `load()`.
   *
   * Override in subclasses to perform setup work.
   */
  async onload() {}

  /**
   * Optional lifecycle hook executed during `unload()`.
   *
   * Override in subclasses to release resources.
   */
  async onunload() {}
}

/**
 * Static metadata that identifies and describes a plugin.
 */
export type PluginMetadata = {
  /** Stable plugin id used for registry keys and persisted settings scopes. */
  id: string;

  /** Human-readable plugin name. */
  name: string;

  /** Human-readable plugin description. */
  description: string;

  /** Semantic or display version for the plugin. */
  version: string;
};

/**
 * Base class for internal plugins registered with the application runtime.
 *
 * `Plugin` keeps plugin-specific lifecycle and registration concerns local,
 * while exposing grouped app capabilities through `app`, `palette`,
 * `commands`, `workspace`, and `files`.
 *
 * @remarks
 * Any command, view, palette, or verse action registered through this class is
 * automatically removed when the plugin unloads.
 */
export class ePlugin<AppType extends App = App> extends Component {
  /** Logger scoped to this plugin's display name. */
  console: BrowserConsole;

  /**
   * Creates a plugin instance bound to an app and manifest.
   *
   * @param app - Application instance that owns this plugin.
   * @param manifest - Plugin metadata used for identity and settings scope.
   */
  constructor(
    readonly app: AppType,
    public manifest: PluginMetadata,
  ) {
    super();
    this.console = new BrowserConsole(true, `[${manifest.name}]`);
  }

  registerStateChange<T>(target: StateTargetLike<T>, listener: (value: T, previous: T) => void): this {
    return this.registerUnload(target.onChange(listener));
  }

  /**
   * Registers a command palette loader for a category id.
   *
   * This helper also auto-registers an `open-palette-{id}` command that opens
   * the command palette with this category promoted to the top.
   *
   * @param id - Target command palette category id.
   * @param cfn - Synchronous factory for the category instance.
   *
   * Categories can populate data asynchronously with `CommandCategory.loadItemsLatest()` or
   * `runAsyncLatest()`. Async status is rendered outside the selectable command list; give
   * reorderable items stable `key` values so keyboard selection stays attached to the item.
   *
   * @example
   * ```ts
   * this.registerPalette("my-plugin-category", ({ state }) => new MyCategory(state));
   * ```
   */
  registerPalette<T>(
    id: string,
    cfn: (args: {
      id: string;
      state: stateMapping<CommandPaletteState>;
    }) => import("./CommandPalette").CommandCategory<T>,
    hidden = false,
  ): this {
    this.app.commandPalette.registerPalette<T>({ id, cfn, hidden });
    this.registerUnload(() => this.app.commandPalette.unregisterPalette(id));
    return this;
  }

  /**
   * Registers a command with automatic unload cleanup.
   *
   * @param command - The command to register.
   * @returns The current instance for method chaining.
   */
  registerCommand(command: Command): this {
    this.app.commandPalette.commands.add(command);
    this.registerUnload(() => this.app.commandPalette.commands.delete(command.id));
    /* this.app.commandPaletteV2.commands.addCommand(command);
    this.registerUnload(() => this.app.commandPaletteV2.commands.removeCommand(command.id)); */

    console.error(
      "registerCommand is deprecated. Use registerPalette to add commands to the CommandPaletteV2 instead.",
    );
    return this;
  }

  /**
   * Registers a workspace view factory with automatic unload cleanup.
   *
   * @param id - View id used by the workspace layout system.
   * @param view - Factory that creates a workspace view instance.
   */
  registerView(id: string, view: () => View) {
    this.app.workspace.layout.registerView(id, view);
    this.registerUnload(() => this.app.workspace.layout.unregisterView(id));
    return this;
  }

  /**
   * Loads plugin settings by merging saved values over provided defaults.
   *
   * @typeParam T - Plugin settings shape.
   * @param defaultSettings - Fallback settings used when values are not saved.
   * @returns Merged settings object for immediate use.
   *
   * @example
   * ```ts
   * type Settings = { enabled: boolean; maxItems: number };
   *
   * const settings = await this.loadSettings<Settings>({
   *   enabled: true,
   *   maxItems: 10,
   * });
   * ```
   */
  async loadSettings<T>(defaultSettings: T): Promise<T> {
    return { ...defaultSettings, ...(await this.app.files.loadConfigObject<T>(this.manifest.id)) };
  }

  /**
   * Persists plugin settings under this plugin's manifest id.
   *
   * @typeParam T - Plugin settings shape.
   * @param settings - Settings object to persist.
   *
   * @example
   * ```ts
   * await this.saveSettings({ enabled: true, maxItems: 25 });
   * ```
   */
  async saveSettings<T>(settings: T) {
    await this.app.files.saveConfigObject<T>(this.manifest.id, settings);
  }
}

/**
 * Public base class for app-owned plugins.
 *
 * `Plugin` exposes the shared `ePlugin` lifecycle and registration helpers under
 * the concise name used by framework consumers. Extend it to group a feature's
 * categories, views, commands, settings, and other app registrations into one
 * unloadable lifecycle unit.
 *
 * @typeParam AppType - Concrete application host type.
 * @remarks
 * Prefer `registerPalette`, `registerView`, and related helpers over direct
 * registry mutation so the inverse operation is recorded for unload.
 *
 * @example
 * ```ts
 * class SearchPlugin extends Plugin {
 *   async onload() {
 *     this.registerPalette("search", ({ state }) => new SearchCategory(state));
 *   }
 * }
 * ```
 *
 * @see Component
 * @see ePlugin
 */
export class Plugin<AppType extends App = App> extends ePlugin<AppType> {}

/**
 * Internal plugin registry and lifecycle coordinator.
 *
 * This manager tracks plugin instances by manifest id, prevents duplicates, and
 * wires plugin lifecycles into the shared `Component` parent lifecycle.
 *
 * @example
 * ```ts
 * manager.addPlugins(
 *   { pluginClass: NotesPlugin, manifest: notesManifest },
 *   { pluginClass: SearchPlugin, manifest: searchManifest },
 * );
 * ```
 */
export class eInternalPlugins<AppType extends App = App> extends Component {
  /** Registered plugins keyed by manifest id. */
  plugins: Map<string, ePlugin<AppType>> = new Map();
  private disabledPlugins: Set<string> = new Set();

  /**
   * Creates an internal plugin manager instance.
   *
   * @param app - Application instance used to construct plugin classes.
   */
  constructor(public app: AppType) {
    super();
  }

  async onload(): Promise<void> {
    const config = await this.app.files.loadConfigObject<{ disabledPlugins: string[] }>("disabled-plugins");
    if (config?.disabledPlugins) {
      this.disabledPlugins = new Set(config.disabledPlugins);
    }
    for (const pluginId of this.disabledPlugins) {
      const plugin = this.plugins.get(pluginId);
      if (plugin) await this.removeChild(plugin);
    }
  }

  /**
   * Adds a plugin by constructor and manifest, if its id is not already present.
   *
   * If a duplicate id is detected, a warning is logged and registration is
   * skipped.
   *
   * @param pluginClass - Constructor used to create a plugin instance.
   * @param manifest - Plugin metadata containing id and display information.
   * @returns This plugin manager instance for method chaining.
   */
  addPlugin(
    pluginClass: new (app: AppType, manifest: PluginMetadata) => ePlugin<AppType>,
    manifest: PluginMetadata,
  ) {
    if (this.plugins.has(manifest.id)) {
      this.app.console.warn(`Plugin with id ${manifest.id} already exists. Skipping.`);
      return this;
    }
    const pluginInstance = new pluginClass(this.app, manifest);
    this.plugins.set(manifest.id, pluginInstance);
    if (!this.disabledPlugins.has(manifest.id)) this.addChild(pluginInstance);
    return this;
  }

  /**
   * Adds multiple plugins in a single call.
   *
   * @param pluginClasses - Variadic plugin descriptors containing constructor
   * and manifest pairs.
   * @returns This plugin manager instance for method chaining.
   */
  addPlugins(
    ...pluginClasses: {
      pluginClass: new (app: AppType, manifest: PluginMetadata) => ePlugin<AppType>;
      manifest: PluginMetadata;
    }[]
  ) {
    pluginClasses.forEach(({ pluginClass, manifest }) => this.addPlugin(pluginClass, manifest));
    return this;
  }

  /**
   * Adds a pre-constructed plugin instance if its id is not already present.
   *
   * If a duplicate id is detected, a warning is logged and registration is
   * skipped.
   *
   * @param pluginInstance - Existing plugin instance to register.
   * @returns This plugin manager instance for method chaining.
   */
  addPluginInstance(pluginInstance: ePlugin<AppType>) {
    if (this.plugins.has(pluginInstance.manifest.id)) {
      this.app.console.warn(`Plugin with id ${pluginInstance.manifest.id} already exists. Skipping.`);
      return this;
    }
    this.plugins.set(pluginInstance.manifest.id, pluginInstance);
    if (!this.disabledPlugins.has(pluginInstance.manifest.id)) this.addChild(pluginInstance);
    return this;
  }

  /**
   * Adds multiple pre-constructed plugin instances.
   *
   * @param pluginInstances - Plugin instances to register.
   * @returns This plugin manager instance for method chaining.
   */
  addPluginInstances(...pluginInstances: ePlugin<AppType>[]) {
    pluginInstances.forEach(plugin => this.addPluginInstance(plugin));
    return this;
  }

  enable(pluginId: string) {
    const plugin = this.plugins.get(pluginId);
    if (!plugin || this.hasChild(plugin)) {
      this.app.console.warn(`Plugin with id ${pluginId} not found or already enabled.`);
      return this;
    }

    this.addChild(plugin);
    this.saveDisabledPlugins();
    return this;
  }

  disable(pluginId: string) {
    const plugin = this.plugins.get(pluginId);
    this.app.console.log(`Attempting to disable plugin with id ${pluginId}...`);
    if (!plugin || !this.hasChild(plugin) || pluginId === "settings") {
      this.app.console.warn(`Plugin with id ${pluginId} not found or already disabled.`);
      return this;
    }

    this.removeChild(plugin);
    this.saveDisabledPlugins();
    return this;
  }

  toggle(pluginId: string, value: boolean = !this.isEnabled(pluginId)) {
    if (value) {
      this.enable(pluginId);
    } else {
      this.disable(pluginId);
    }
    return this;
  }

  isEnabled(pluginId: string): boolean {
    const plugin = this.plugins.get(pluginId);
    return !!plugin && this.hasChild(plugin);
  }

  saveDisabledPlugins() {
    const disabledPluginIds = Array.from(this.plugins.keys()).filter(id => !this.isEnabled(id));
    this.app.files.saveConfigObject("disabled-plugins", { disabledPlugins: disabledPluginIds });
  }
}

/**
 * Public manager for the application's built-in plugin collection.
 *
 * This named subclass exposes `eInternalPlugins` as the framework API type used
 * by hosts. It registers plugin instances by manifest ID, applies saved disabled
 * state, and owns active plugins as child components so their lifecycles follow
 * the manager.
 *
 * @typeParam AppType - Concrete app host supplied to built-in plugin instances.
 * @see eInternalPlugins
 * @see Plugin
 */
export class InternalPlugins<AppType extends App = App> extends eInternalPlugins<AppType> {}

/**
 * Palette category for inspecting and toggling a plugin manager's plugins.
 *
 * The category derives its rows from the manager's registered instances and
 * renders each plugin with an enable/disable toggle. It is a UI adapter over the
 * lifecycle manager; it does not own plugin construction or persistence itself.
 *
 * @typeParam AppType - Concrete app host type used by the managed plugins.
 * @remarks
 * Construct this category with the command-palette state and the owning
 * `eInternalPlugins` manager. The manager remains the source of truth for active
 * lifecycle membership.
 *
 * @see eInternalPlugins
 * @see CommandCategory
 */
export class pluginOptions<AppType extends App = App> extends CommandCategory<ePlugin<AppType>> {
  allItems = van.state<ePlugin<AppType>[]>([]);
  criteria: Array<(item: ePlugin<AppType>) => string> = [
    plugin => plugin.manifest.name,
    plugin => plugin.manifest.description,
  ];
  enabled: Map<string, boolean> = new Map();
  constructor(
    state: stateMapping<CommandPaletteState>,
    public pluginManager: eInternalPlugins<AppType>,
  ) {
    super(state, "Plugin Options", "Enable, disable, and configure plugins");
  }

  getItems(): ePlugin<AppType>[] {
    this.allItems.val = Array.from(this.pluginManager.plugins.values());
    this.pluginManager.plugins.forEach((plugin, id) => {
      void plugin;
      this.enabled.set(id, this.pluginManager.isEnabled(id));
    });
    return super.getItems();
  }

  renderItem(command: ePlugin<AppType>): CommandItem {
    const isEnabled =
      this.enabled.get(command.manifest.id) ?? this.pluginManager.isEnabled(command.manifest.id);

    return {
      title: command.manifest.name,
      description: command.manifest.description,
      click: () => false,
      extras: toggle({
        checked: isEnabled,
        onclick: (e: MouseEvent, state) => {
          e.stopPropagation();
          this.enabled.set(command.manifest.id, state.val);
          this.pluginManager.toggle(command.manifest.id, state.val);
        },
      }),
    };
  }
}
