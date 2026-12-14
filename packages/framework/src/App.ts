import apocalypseThrottle from "apocalypse-throttle";
import type { State } from "vanjs-core";
import van from "vanjs-core";
import "./App.css";
import { CommandPalette } from "./CommandPalette.ts";
import { BrowserConsole } from "./MyBrowserConsole";
import type { PlatformBridge } from "./PlatformBridge.ts";
import { fromReactive, stateMapping } from "./reactive.ts";
import type { RootSettingPage } from "./SettingPage.ts";
import { SettingsUI } from "./SettingPage.ts";
import "./toTitleCase.ts";
import { Workspace } from "./Workspace";
import { PanelContainerSerialized } from "./Workspace/Types.ts";

export { App };

/**
 * Host shell shared by concrete applications built on the Touch Grass framework.
 *
 * `App` composes the application-facing services: the injected platform bridge and
 * file facade, a workspace/layout controller, and the singleton command palette.
 * It mounts the workspace into the document, initializes palette settings, and
 * constructs the app-wide settings registry/navigation service. Feature-specific
 * page contents, models, and plugin registration remain the responsibility of
 * the concrete app.
 *
 * @remarks
 * Construct this class only after the host has selected a `PlatformBridge` and a
 * serializable default layout. Implement `onload()` to initialize app data and
 * register views/plugins. Implement `onunload()` to decide whether host shutdown
 * is allowed. The framework does not own or infer app-specific data migrations.
 *
 * @example
 * ```ts
 * class ReaderApp extends App {
 *   async onload() { await this.initializeReader(); }
 *   onunload() { return true; }
 *   getDefaultWorkspaceLayout() { return createDefaultLayout(); }
 * }
 * ```
 *
 * @see Workspace
 * @see CommandPalette
 * @see SettingsUI
 * @see PlatformBridge
 */
abstract class App {
  title2: State<string> = van.state("");
  /** Console instance for app-level logs and diagnostics. */
  console: BrowserConsole;

  /** Root content element mounted in the document body. */
  contentEl: HTMLElement;

  /** Workspace manager responsible for view registration and layout lifecycle. */
  workspace: Workspace;

  /** Platform abstraction for storage, files, and environment services. */
  readonly platformBridge: PlatformBridge;

  /** Shared command palette instance used across the app shell. */
  commandPalette: CommandPalette;

  /** Framework-owned settings registry and direct page navigation API. */
  readonly settingsUI: SettingsUI;

  /** @deprecated Use `settingsUI.pages`. */
  get rootSettingPages(): State<RootSettingPage[]> {
    return this.settingsUI.pages as State<RootSettingPage[]>;
  }

  files: Files;

  /**
   * Creates an application shell and wires global listeners.
   *
   * @param doc - Document used for DOM access and title updates.
   * @param _title - Default application title.
   * @param platformBridge - Optional platform bridge implementation.
   */
  constructor(
    private _title: string,
    platformBridge: PlatformBridge,
    layout: PanelContainerSerialized,
  ) {
    this.platformBridge = platformBridge;
    this.console = new BrowserConsole(true, `${this._title || "App"}:`);
    this.console.header("color:#9df; font-size:40px; font-weight:bold;");
    this.contentEl = document.body; // Mount directly to body for full control over the app shell
    this.files = new Files(this.platformBridge);
    this.workspace = new Workspace(this.contentEl, layout, this);

    this.commandPalette = new CommandPalette(this);
    this.settingsUI = new SettingsUI(this);

    this.workspace.layout.registerView("command-palette", () => this.commandPalette);

    van.derive(() => (document.title = this.title2.val));

    this.title2.val = this._title;

    this.init();
    this.handlescrollmobile();

    // Handle page unload attempts
    window.addEventListener("beforeunload", () => this.unload());
  }

  /**
   * Initializes command-palette settings and loads the application.
   */
  async init() {
    await this.commandPalette.initializeSettings();
    await this.load();
  }

  /**
   * Handles mobile viewport scrolling adjustments for the app shell container.
   */
  handlescrollmobile() {
    const visual = window.visualViewport;
    const ctr = this.contentEl;
    if (visual && ctr) {
      visual?.addEventListener(
        "scroll",
        () => {
          const viewportOffsetY = visual.offsetTop;
          ctr.style.transform = `translateY(${viewportOffsetY}px)`;
        },
        { passive: false },
      );
    }
  }

  private load = async () => {
    try {
      await this.onload();
    } finally {
      requestAnimationFrame(() => {
        document.getElementById("loadingScreen")?.remove();
        document.body.classList.remove("appstart");
        document.body.classList.add("ready");
      });
    }
  };

  private unload = (): boolean => {
    const shouldUnload = this.onunload();
    return shouldUnload;
  };

  /**
   * Pushes a new history entry
   */
  historyPush() {
    history.pushState({ time: new Date() }, "", "");
  }

  /**
   * Called after workspace initialization and DOM readiness.
   */
  abstract onload(): void | Promise<void>;

  /**
   * Called before app unload.
   *
   * Return `true` to allow unload and workspace shutdown.
   */
  abstract onunload(): boolean;

  /**
   * Supplies the fallback workspace layout for invalid or absent saved layouts.
   */
  abstract getDefaultWorkspaceLayout(): PanelContainerSerialized;

  /**
   * Called when persisted workspace layout JSON cannot be parsed or validated.
   *
   * @param error - Underlying parse/validation error.
   */
  onWorkspaceLayoutInvalid(error: unknown) {
    this.console.warn("Invalid workspace config JSON. Falling back to default layout.", error);
  }

  /** Called when persisted workspace layout is explicitly rejected. */
  onWorkspaceLayoutRejected() {
    this.console.warn("Workspace layout rejected. Falling back to default layout.");
  }
}

/**
 * Convenience facade for framework configuration, assets, and user files.
 *
 * `Files` delegates storage and file operations to the `PlatformBridge` supplied
 * to its owning `App`. It provides typed JSON helpers and upload/download
 * workflows without making callers depend directly on Capacitor, Electron IPC,
 * or browser file APIs.
 *
 * @remarks
 * Configuration values are namespaced with `setting-`; file paths and their
 * security rules are ultimately enforced by the active platform adapter. Import
 * methods report parse/read failures through the optional callbacks rather than
 * throwing them to the caller.
 *
 * @example
 * ```ts
 * const settings = await app.files.loadConfigObject<MySettings>("reader");
 * await app.files.saveConfigObject("reader", { ...settings, fontSize: 18 });
 * ```
 *
 * @see App
 * @see PlatformBridge
 */
export class Files {
  console = new BrowserConsole(true, `Files:`);

  constructor(public platformBridge: PlatformBridge) {}

  /**
   * Saves raw config content under a named key.
   *
   * @param name - Config namespace key.
   * @param content - Raw serialized config content.
   */
  async saveConfig(name: string, content: string) {
    await this.platformBridge.storage.setItem(`setting-${name}`, content);
  }

  /**
   * Loads raw config content by key.
   *
   * @param name - Config namespace key.
   * @returns Serialized config string, or `{}` when no value exists.
   */
  async loadConfig(name: string): Promise<string> {
    return (await this.platformBridge.storage.getItem(`setting-${name}`)) || "{}";
  }

  /**
   * Loads and parses a typed config object by key.
   *
   * @typeParam T - Config shape.
   * @param name - Config namespace key.
   * @returns Parsed config object or empty object cast to `T` when missing.
   *
   * @example
   * ```ts
   * type Settings = { enabled: boolean };
   * const settings = await app.loadConfigObject<Settings>("my-plugin");
   * ```
   */
  async loadConfigObject<T>(name: string): Promise<T> {
    const configStr = await this.platformBridge.storage.getItem(`setting-${name}`);
    return configStr ? JSON.parse(configStr) : ({} as T);
  }

  /**
   * Saves a typed config object under a namespaced key.
   *
   * @typeParam T - Config shape.
   * @param name - Config namespace key.
   * @param content - Config object to serialize and persist.
   */
  async saveConfigObject<T>(name: string, content: T) {
    await this.platformBridge.storage.setItem(`setting-${name}`, JSON.stringify(content));
  }

  /**
   * Sets up a reactive save mechanism for a config object.  Based on reactive.ts
   *
   * @typeParam T - Config object shape.
   * @param name - Config namespace key.
   * @param source - Reactive source to watch and persist.
   */
  reactiveThrottleSaveObject<T extends Record<string, unknown>>(name: string, source: stateMapping<T>) {
    const savethrottle = apocalypseThrottle((source: T) => this.saveConfigObject(name, source), 1000);
    van.derive(() => savethrottle(fromReactive(source)));
  }

  /**
   * Reads a text file through the active platform bridge.
   *
   * @param path - File path to read.
   * @returns File contents as text.
   */
  async readTextFile(path: string): Promise<string> {
    return this.platformBridge.files.readTextFile(path);
  }

  /**
   * Writes text content through the active platform bridge.
   *
   * @param path - Destination file path.
   * @param content - Text content to write.
   */
  async writeTextFile(path: string, content: string): Promise<void> {
    await this.platformBridge.files.writeTextFile(path, content);
  }

  /**
   * Reads binary content through the active platform bridge.
   *
   * @param path - File path to read.
   * @returns File contents as bytes.
   */
  async readBinaryFile(path: string): Promise<Uint8Array> {
    return this.platformBridge.files.readBinaryFile(path);
  }

  /**
   * Writes binary content through the active platform bridge.
   *
   * @param path - Destination file path.
   * @param content - Binary data to write.
   */
  async writeBinaryFile(path: string, content: Uint8Array): Promise<void> {
    await this.platformBridge.files.writeBinaryFile(path, content);
  }

  /**
   * Reads and parses JSON from a file path.
   *
   * @typeParam T - Expected JSON object shape.
   * @param path - File path to read.
   * @returns Parsed JSON value.
   */
  async readJson<T>(path: string): Promise<T> {
    return this.platformBridge.files.readJsonFile<T>(path);
  }

  /**
   * Serializes and writes JSON to a file path.
   *
   * @param path - Destination file path.
   * @param data - JSON-serializable value to write.
   */
  async writeJson(path: string, data: unknown): Promise<void> {
    await this.platformBridge.files.writeJsonFile(path, data);
  }

  /**
   * Loads JSON data from a given URL
   * @param url - The URL to fetch JSON data from
   * @returns A promise that resolves to the parsed JSON data
   */
  async loadJSON<T>(url: string): Promise<T> {
    return this.platformBridge.files.loadAssetJson<T>(url);
  }

  /**
   * Prompts the user to upload a file and processes its content
   * @param accept - The file types to accept (e.g., ".json")
   * @param onFileContent - Callback function to handle the file content
   * @param onError - Optional callback for error handling
   * @param onWarn - Optional callback for warnings
   */
  async uploadFile(
    accept: string,
    onFileContent: (content: unknown) => void,
    onError?: (error: unknown) => void,
    onWarn?: (message: string) => void,
  ): Promise<void> {
    try {
      const fileContent = await this.platformBridge.files.pickFileText(accept);
      if (fileContent === null) {
        if (onWarn) onWarn("No file selected for upload.");
        return;
      }
      onFileContent(JSON.parse(fileContent));
    } catch (error) {
      if (onError) onError(error);
    }
  }

  /**
   * Uploads a text file and returns its raw content without JSON parsing
   * @param accept - File type filter (e.g., ".js", ".txt")
   * @param onFileContent - Callback with the raw file content
   * @param onError - Optional callback for error handling
   * @param onWarn - Optional callback for warnings
   */
  async uploadTextFile(
    accept: string,
    onFileContent: (content: string) => void,
    onError?: (error: unknown) => void,
    onWarn?: (message: string) => void,
  ): Promise<void> {
    try {
      const fileContent = await this.platformBridge.files.pickFileText(accept);
      if (fileContent === null) {
        if (onWarn) onWarn("No file selected for upload.");
        return;
      }
      onFileContent(fileContent);
    } catch (error) {
      if (onError) onError(error);
    }
  }

  /**
   * Downloads a JSON file with the given filename and data
   * @param filename - The name of the file to download
   * @param data - The data to include in the file
   */
  downloadFile(filename: string, data: unknown): void {
    void this.platformBridge.files
      .saveFile(filename, JSON.stringify(data, null, 2), "application/json;charset=utf-8")
      .catch((error: unknown) => this.console.error(`Failed to save ${filename}.`, error));
  }
}
