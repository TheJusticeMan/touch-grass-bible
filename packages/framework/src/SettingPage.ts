import { type IconNode } from "lucide";
import van, { State } from "vanjs-core";
import type { App } from "./App";
import { CommandCategory, CommandItem, CommandPaletteState } from "./CommandPalette";
import { Platform } from "./Platform";
import type { DropdownOption } from "./UIComponents";
import { dropdown, slider, toggle } from "./UIComponents";
import { stateMapping } from "./reactive";

/**
 * Maps settings kinds to the reactive values and options required by their controls.
 */
export type SettingSpecMap = {
  string: { value: State<string> };
  number: { value: State<number> };
  boolean: { value: State<boolean> };
  range: { value: State<number>; min: number; max: number; step?: number };
  select: { value: State<string>; options: DropdownOption[] };
  button: { null: null };
};

type SettingKind = keyof SettingSpecMap;

/**
 * Describes a setting entry rendered by a setting page.
 *
 * The kind-specific value fields are determined by `type`.
 *
 * @typeParam K - Setting control type selected by `type`.
 */
export type SettingDefinition = {
  [K in SettingKind]: {
    kind: "setting";
    label: string;
    description?: string;
    validate?: (value: SettingSpecMap[K]) => boolean;
    type: K;
  } & SettingSpecMap[K];
}[SettingKind];

/**
 * Describes an entry that invokes an application callback.
 */
export type SettingActionButton = {
  kind: "action";
  label: string;
  description?: string;
  click: () => void;
};

/**
 * Shared shape for top-level and nested setting pages.
 */
export type RootSettingPage = {
  /** Stable app-wide identifier; if omitted, SettingsUI derives one from owner and label. */
  id?: string;
  label: string;
  description?: string;
  icon?: IconNode;
  items: SettingsEntry[] | State<SettingsEntry[]>;
};

/** A root settings page after registration, with its stable navigation ID. */
export type RegisteredSettingPage = RootSettingPage & { id: string };

/**
 * A setting page that can contain nested settings entries.
 */
export type ChildSettingPage = RootSettingPage & {
  kind: "page";
};

/**
 * A labeled group of settings displayed together on a page.
 */
export type SettingGroup = {
  kind: "group";
  label: string;
  description?: string;
  items: SettingsEntry[];
};

/**
 * A navigation entry that returns to the previous setting page.
 */
type backButton = {
  kind: "back";
  label: string;
  description?: string;
};

/**
 * An entry that can appear in a setting page.
 */
export type SettingsEntry =
  SettingDefinition | ChildSettingPage | SettingGroup | backButton | SettingActionButton;

/** Initial page used before a settings category has been populated. */
const emptySettingPage: ChildSettingPage = {
  kind: "page",
  label: "Choose a Setting",
  items: [],
};

const { input } = van.tags;
type SettingRenderer<K extends SettingKind> = (
  setting: Extract<SettingDefinition, { type: K }>,
) => HTMLElement;
type SettingRenderers = { [K in SettingKind]: SettingRenderer<K> };

function validateSetting<K extends SettingKind>(
  validate: ((value: SettingSpecMap[K]) => boolean) | undefined,
  setting: SettingSpecMap[K],
): boolean {
  return validate ? validate(setting) : true;
}

/** Controls used to render each supported setting type. */
const settingRenderers = {
  string: setting =>
    input({
      type: "text",
      value: setting.value.val,
      onchange: event =>
        validateSetting<"string">(setting.validate, {
          value: van.state(event.currentTarget.value),
        }) && (setting.value.val = event.currentTarget.value),
    }),

  number: setting =>
    input({
      type: "number",
      value: setting.value.val,
      onchange: event => {
        const value = (event.currentTarget as HTMLInputElement).valueAsNumber;
        if (Number.isFinite(value)) setting.value.val = value;
      },
    }),

  boolean: setting =>
    toggle({
      checked: setting.value.val,
      onclick: (_event, state) => (setting.value.val = state.val),
    }),

  range: setting =>
    slider({
      value: setting.value,
      min: setting.min,
      max: setting.max,
      onchange: value => (setting.value.val = value),
    }),

  select: setting =>
    dropdown({
      value: setting.value,
      options: setting.options,
      ariaLabel: setting.label,
    }),

  button: () => input(),
} satisfies SettingRenderers;

/** Command-palette category ID for an individual setting page. */
export const SettingsPageCategoryID = "settings";

/**
 * Command category that renders a setting page and navigates nested pages.
 */
export class SettingPagePaletteCategory extends CommandCategory<SettingsEntry> {
  /** Reactive currently displayed setting page. */
  page = van.state<ChildSettingPage | RootSettingPage>(emptySettingPage);

  /** Nested pages visited by the current navigation path. */
  path: ChildSettingPage[] = [];
  /** Reactive entries currently displayed by the category. */
  allItems: State<SettingsEntry[]> = van.state<SettingsEntry[]>([]);
  criteria = [(item: SettingsEntry) => item.label, (item: SettingsEntry) => item.description ?? ""];
  siblings = [];
  parentCategoryId = SettingsCategoryID;

  /**
   * Creates a setting-page category.
   *
   * @param state - Command-palette state mapping owned by the palette.
   * @param rootpage - Reactive root page and source of nested page content.
   */
  constructor(
    state: stateMapping<CommandPaletteState>,
    public rootpage: State<RootSettingPage>,
  ) {
    super(state, emptySettingPage.label, emptySettingPage.description);
    van.derive(() => ((this.page.val = this.rootpage.val), (this.path = []))); // update page when the root changes
    van.derive(() => {
      const page = this.page.val;
      const root = this.rootpage.val;
      if (root === page) {
        this.title.val = page.label;
        this.description.val = page.description ?? "";
      } else {
        this.title.val = `${root.label} - ${page.label}`;
        this.description.val = `${root.description ?? ""} - ${page.description ?? ""}`;
      }
      this.allItems.val = [
        {
          kind: "back",
          label: "Back",
          description: this.page.val === this.rootpage.val ? "Return to the main menu" : "",
        },
        ...(page.items && "val" in page.items ? page.items.val : page.items),
      ];
    });
  }

  /**
   * Creates the control DOM for a setting entry.
   *
   * @param setting - Setting definition to render.
   * @returns The setting control element.
   */
  private renderSetting(setting: SettingDefinition): HTMLElement {
    return (settingRenderers[setting.type] as SettingRenderer<typeof setting.type>)(setting);
  }

  /**
   * Converts a setting entry into a command-palette item.
   *
   * @param item - Setting entry to render and attach navigation or action behavior to.
   * @returns The command-palette representation of the entry.
   */
  renderItem(item: SettingsEntry): CommandItem {
    const click = () => {
      switch (item.kind) {
        case "action":
          item.click();
          break;
        case "page":
          this.page.val = item;
          this.path.push(item);
          break;
        case "back":
          if (this.page.val === this.rootpage.val) {
            this.state.topCategory.val = "";
          } else {
            this.path.pop();
            this.page.val = this.path.at(-1) ?? this.rootpage.val;
          }
          break;
        case "setting":
          break;
      }
      return false;
    };
    return {
      title: item.label,
      description: item.description ?? "",
      extras: item.kind === "setting" ? this.renderSetting(item) : undefined,
      context: item.kind === "page" ? () => (click(), {}) : undefined, // make it show the > arrow for the subpage
      click,
    };
  }
}

/** Command-palette category ID for the list of root settings pages. */
export const SettingsCategoryID = "settings-root-page-list";

/**
 * Command category that lists the available top-level settings pages.
 */
export class SettingRootPageList extends CommandCategory<RootSettingPage> {
  criteria = [(item: RootSettingPage) => item.label, (item: RootSettingPage) => item.description ?? ""];

  siblings = [];

  /**
   * Creates the root settings-page list category.
   *
   * @param state - Command-palette state mapping owned by the palette.
   * @param allItems - Reactive list of top-level settings pages.
   * @param cb - Callback invoked when a settings page is selected.
   */
  constructor(
    state: stateMapping<CommandPaletteState>,
    public allItems: State<RootSettingPage[]>,
    private cb: (item: RootSettingPage) => void,
    private readonly activePage?: State<RootSettingPage>,
  ) {
    super(state, "Settings", "Customize appearance, extensions, and app preferences");
    van.derive(
      () =>
        this.state.topCategory.val === SettingsCategoryID &&
        Platform.isWideScreen.val &&
        setTimeout(() => (this.state.topCategory.val = SettingsPageCategoryID), 0),
    );
  }

  /**
   * Converts a root settings page into a selectable palette item.
   *
   * @param item - Root settings page to render.
   * @returns The command-palette representation of the page.
   */
  renderItem(item: RootSettingPage): CommandItem {
    return {
      title: item.label,
      description: item.description ?? "",
      className: () => (this.activePage?.val === item ? "active-category" : ""),
      click: () => (this.cb(item), this.updateViewState({ topCategory: SettingsPageCategoryID }), false),
      context: () => (this.cb(item), { topCategory: SettingsPageCategoryID }),
    };
  }
}

/**
 * App-wide registry and navigation API for root settings pages.
 *
 * `App` owns one instance, so settings-page and page-content categories are
 * registered once by the framework. Plugins can register a page, inspect
 * `app.settingsUI.pages`, and open a registered page by its stable ID.
 */
export class SettingsUI {
  /** Reactive root settings-page registry. Every registered page has a stable ID. */
  readonly pages = van.state<RegisteredSettingPage[]>([]);
  /** The page currently shown by the settings-page category. */
  readonly currentPage: State<RootSettingPage>;

  constructor(private readonly app: App) {
    this.currentPage = app.commandPalette.useState(emptySettingPage);
    app.commandPalette.registerPalette({
      id: SettingsCategoryID,
      cfn: ({ state }) =>
        new SettingRootPageList(state, this.pages, page => (this.currentPage.val = page), this.currentPage),
    });
    app.commandPalette.registerPalette({
      id: SettingsPageCategoryID,
      cfn: ({ state }) => new SettingPagePaletteCategory(state, this.currentPage),
      hidden: true,
    });
  }

  /** Registers a settings page and returns its stable ID for navigation. */
  registerPage(page: RootSettingPage, ownerId = "app"): string {
    const slug = page.label
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const id = page.id?.trim() || `${ownerId.trim() || "app"}:${slug || "page"}`;
    if (this.pages.val.some(registeredPage => registeredPage.id === id)) {
      throw new Error(`A settings page with ID "${id}" is already registered.`);
    }

    const registeredPage = { ...page, id };
    this.pages.val = [...this.pages.val, registeredPage];
    if (this.pages.val.length === 1) this.currentPage.val = registeredPage;
    return id;
  }

  /** Removes a registered settings page by its ID. */
  unregisterPage(id: string): boolean {
    const page = this.pages.val.find(candidate => candidate.id === id);
    if (!page) return false;

    this.pages.val = this.pages.val.filter(candidate => candidate !== page);
    if (this.currentPage.val === page) this.currentPage.val = this.pages.val[0] ?? emptySettingPage;
    return true;
  }

  /** Opens the settings list, or opens one registered page directly by ID. */
  openPage(id?: string): boolean {
    if (!id) {
      this.app.commandPalette.open({ topCategory: SettingsCategoryID });
      return true;
    }

    const page = this.pages.val.find(candidate => candidate.id === id);
    if (!page) {
      this.app.commandPalette.open({ topCategory: SettingsCategoryID });
      return false;
    }

    this.currentPage.val = page;
    this.app.commandPalette.open({ topCategory: SettingsPageCategoryID });
    return true;
  }
}
