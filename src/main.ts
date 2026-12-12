/** Application process start time used for startup diagnostics. */
export const processstart = new Date().getTime();
import info from "@build-info";
import { createPlatformBridge } from "@platform";
import {
  App,
  mergeReactive,
  reactive,
  State,
  van,
  type Panel,
  type PanelContainerSerialized,
  type PlatformBridge,
} from "@touchgrass/framework";
import { DEFAULT_SETTINGS, TGAppSettings } from "./config/TGAppSettings";
import { ExternalPlugins } from "./core/ExternalPlugins";
import { InternalPlugins, type IconActionItem } from "./core/Plugin";
import { ToolsAPI } from "./core/ToolsAPI";
import { TranslationManager } from "./core/TranslationManager";
import { createDefaultWorkspaceLayout } from "./defaultWorkspaceLayout";
import "./main.css";
import { VerseRef, type translation } from "./models/VerseRef";
import {
  AIPlugin,
  BibleMapPlugin,
  BibleSearchPlugin,
  GesturePlugin,
  JournalPlugin,
  KnowledgeBasePlugin,
  NavesTopicalBiblePlugin,
  ReadingPlansPlugin,
  SettingsPlugin,
  SharePlugin,
  StrongDefinitionsPlugin,
  TopicalBiblePlugin,
  TranslationsPlugin,
  TSKPlugin,
} from "./plugins";
import { AISettingsID } from "./plugins/AI/AI";
import { VerseScreen } from "./ui/VerseScreen";

/**
 * Main application class for the Touch Grass Bible app.
 *
 * Handles initialization, settings management, command palette integration,
 * and loading of core Bible data (KJV, cross-references, topics).
 *
 * @extends App
 *
 * @property {TGAppSettings} settings - Application settings.
 * @property {TGCommandPalette} commandPalette - The command palette instance for user commands.
 *
 * @constructor
 * @param {Document} doc - The document object for the app context.
 *
 * @method onload - Initializes the app, loads settings and data, sets up palettes and event listeners.
 * @method onunload - Handles cleanup when the app is unloaded.
 * @method loadsettings - Loads and merges user settings with defaults.
 * @method saveSettings - Persists the current settings.
 */
export default class TouchGrassBibleApp extends App {
  settings = reactive(DEFAULT_SETTINGS);
  plugins = new InternalPlugins(this);
  externalPlugins: ExternalPlugins | null = null;
  toolsAPI = new ToolsAPI();
  private _verseActions: Map<string, IconActionItem> = new Map();
  private verseActions: State<IconActionItem[]> = van.state([]);
  firstLoad = true;
  readonly translationManager: TranslationManager;
  readonly verseState = this.commandPalette.useState(new VerseRef("GENESIS", 1, 1));
  readonly translationState = this.commandPalette.useState<translation>("KJV");
  private readonly verseStateListeners: Set<(value: VerseRef, previous: VerseRef) => void> = new Set();
  lastOpenedVerseScreen: VerseScreen | null = null;

  constructor(platformBridge: PlatformBridge) {
    super("Touch Grass Bible", platformBridge, createDefaultWorkspaceLayout());
    this.translationManager = new TranslationManager(this);
    this.initializeVanVerseStateBridge();
  }

  private initializeVanVerseStateBridge(): void {
    // Cross-derive the app-level Van verse state and the active verse screen's verse state to keep them in sync, while also exposing onChange-style listeners for consumers that haven't migrated to Van state yet.

    van.derive(() => {
      const activeView = this.workspace.layout.activeView.val || this.lastOpenedVerseScreen;
      if (
        activeView instanceof VerseScreen &&
        (activeView !== this.lastOpenedVerseScreen ||
          activeView.state.verse.val !== activeView.state.verse.oldVal)
      ) {
        this.verseState.val = activeView.state.verse.val;
        this.lastOpenedVerseScreen = activeView;
      }
      if (this.lastOpenedVerseScreen) {
        if (
          this.verseState.val !== this.verseState.oldVal &&
          !this.lastOpenedVerseScreen.state.verse.val.isSame(this.verseState.val)
        )
          this.lastOpenedVerseScreen.state.verse.val = this.verseState.val;

        if (
          this.translationState.val !== this.translationState.oldVal &&
          this.lastOpenedVerseScreen.state.translation.val !== this.translationState.val
        )
          this.lastOpenedVerseScreen.state.translation.val = this.translationState.val;
      }
    });

    // Keep the app-level Van verse state updated for active VerseScreen2 instances.
    van.derive(() => {
      const activeView = this.workspace.layout.activeView.val || this.lastOpenedVerseScreen;
      if (!(activeView instanceof VerseScreen)) return;

      const viewVerse = activeView.state.verse.val;
      if (!this.verseState.val.isSame(viewVerse)) {
        this.verseState.val = viewVerse;
      }
    });

    // Expose onChange-style callbacks for consumers while the app migrates to Van state.
    van.derive(() => {
      if (this.verseState.val.isSame(this.verseState.oldVal)) return;
      this.verseStateListeners.forEach(listener => listener(this.verseState.val, this.verseState.oldVal));
    });
  }

  onVerseStateChange(listener: (value: VerseRef, previous: VerseRef) => void): () => void {
    this.verseStateListeners.add(listener);
    return () => this.verseStateListeners.delete(listener);
  }

  async onload() {
    mergeReactive(this.settings, {
      ...DEFAULT_SETTINGS,
      ...(await this.files.loadConfigObject<Partial<TGAppSettings>>("app-data")),
    });
    this.files.reactiveThrottleSaveObject("app-data", this.settings);

    van.derive(() =>
      document.documentElement.style.setProperty("--font-size-base", `${this.settings.fontSize.val}px`),
    );

    this.ensureMainScreenTab();

    await this.translationManager.loadAvailableTranslations();
    const defaultTranslation: translation = this.translationManager.availableTranslations.includes("KJV")
      ? "KJV"
      : this.translationManager.availableTranslations[0];
    await this.translationManager.loadTranslation(defaultTranslation);
    this.translationState.val = defaultTranslation;
    this.registerWorkspaceViews();

    van.derive(() => (this.console.enabled = this.settings.enableLogging.val));

    this.console.log(info.name, info.version, "loaded");
    //this.workspace.on("Ctrl+EnterKeyDown", () => !this.commandPalette.isOpen && this.commandPalette.open());

    this.console.log(new Date().getTime() - processstart, "ms startup time");
    this.console.log("Touch Grass Bible is ready!");
    this.plugins.addPlugins(
      {
        pluginClass: TSKPlugin,
        manifest: {
          id: "tsk",
          name: "Related Passages",
          description: "Cross-references from the Treasury of Scripture Knowledge (TSK+)",
          version: "1.0.0",
        },
      },
      {
        pluginClass: BibleSearchPlugin,
        manifest: {
          id: "bible-search",
          name: "Keyword Search",
          description: "Find words or phrases across Scripture",
          version: "1.0.0",
        },
      },
      {
        pluginClass: TopicalBiblePlugin,
        manifest: {
          id: "topical-bible",
          name: "Popular Topics",
          description: "Browse subject headings from the OpenBible.info topic index",
          version: "1.0.0",
        },
      },
      {
        pluginClass: NavesTopicalBiblePlugin,
        manifest: {
          id: "naves-topical-bible",
          name: "Nave's Topical Bible",
          description: "Explore nearly 20,000 subjects and subtopics",
          version: "1.0.0",
        },
      },
      {
        pluginClass: KnowledgeBasePlugin,
        manifest: {
          id: "knowledge-base",
          name: "Study Notes",
          description: "Save questions, answers, and passages for later",
          version: "1.0.0",
        },
      },
      {
        pluginClass: JournalPlugin,
        manifest: {
          id: "journal",
          name: "Journal",
          description: "Keep reflections and passages together over time",
          version: "1.0.0",
        },
      },
      {
        pluginClass: TranslationsPlugin,
        manifest: {
          id: "translations",
          name: "Translations",
          description: "Choose the version shown throughout the app",
          version: "1.0.0",
        },
      },
      {
        pluginClass: SettingsPlugin,
        manifest: {
          id: "settings",
          name: "Settings",
          description: "Choose how the app works",
          version: "1.0.0",
        },
      },
      {
        pluginClass: AIPlugin,
        manifest: {
          id: AISettingsID,
          name: "Study Assistant",
          description: "Ask questions and explore Scripture with relevant context",
          version: "1.0.0",
        },
      },
      {
        pluginClass: SharePlugin,
        manifest: {
          id: "share",
          name: "Share",
          description: "Create a link to send a passage to someone",
          version: "1.0.0",
        },
      },
      {
        pluginClass: StrongDefinitionsPlugin,
        manifest: {
          id: "strongs-definitions",
          name: "Strong's Definitions",
          description: "Select a numbered tag to explore original Hebrew or Greek words and their grammar",
          version: "1.0.0",
        },
      },
      {
        pluginClass: GesturePlugin,
        manifest: {
          id: "gesture-commands",
          name: "Gestures",
          description: "Draw a motion to open app features",
          version: "1.0.0",
        },
      },
      {
        pluginClass: BibleMapPlugin,
        manifest: {
          id: "bible-map",
          name: "Bible Map",
          description: "Explore places and journeys throughout Scripture",
          version: "1.0.0",
        },
      },
      {
        pluginClass: ReadingPlansPlugin,
        manifest: {
          id: "reading-plans",
          name: "Reading Plans",
          description: "Follow a daily schedule through selected passages",
          version: "1.0.0",
        },
      },
    );
    await this.plugins.load();

    if (__ENABLE_EXTERNAL_PLUGINS__) {
      this.externalPlugins = new ExternalPlugins(this);
      await this.externalPlugins.load();
      await this.externalPlugins.loadAll();
    }

    document.getElementById("loadingScreen")?.remove();
  }

  /**
   * Adds a verse action to the collection.
   * @param action - The icon action item to add.
   * @returns The current instance for method chaining.
   *
   * type IconActionItem = {
   *   id: string;
   *   name: string;
   *   description?: string;
   *   icon: IconNode;
   *   isAvailable?: (verseInfo: { verse: VerseRef }) => boolean;
   *   onTrigger: (verseInfo: { verse: VerseRef; event: Event; element: HTMLElement }) => void;
   * };
   */
  addVerseAction(action: IconActionItem): this {
    this._verseActions.set(action.id, action);
    this.verseActions.val = Array.from(this._verseActions.values());
    return this;
  }

  removeVerseAction(actionId: string): this {
    this._verseActions.delete(actionId);
    this.verseActions.val = Array.from(this._verseActions.values());
    return this;
  }

  onunload(): boolean {
    this.verseStateListeners.clear();
    return true;
  }

  private registerWorkspaceViews() {
    this.workspace.layout.registerView("verse-screen", () => new VerseScreen(this, this.verseActions));
  }

  private ensureMainScreenTab() {
    if (this.hasViewType(this.workspace.layout.rootPanel.val, "verse-screen")) {
      return;
    }
    this.workspace.layout.addViewToPanel("verse-screen");
  }

  private hasViewType(panel: Panel, viewTypeId: string): boolean {
    if (panel.type === "view") {
      return panel.children.val.some(view => view.val.viewTypeId === viewTypeId);
    }
    return panel.children.val.some(child => this.hasViewType(child, viewTypeId));
  }

  getDefaultWorkspaceLayout(): PanelContainerSerialized {
    return createDefaultWorkspaceLayout();
  }
}

new TouchGrassBibleApp(createPlatformBridge());
