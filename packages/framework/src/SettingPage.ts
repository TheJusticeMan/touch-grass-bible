import { type IconNode } from "lucide";
import van, { State } from "vanjs-core";
import { CommandCategory, CommandItem, CommandPaletteState } from "./CommandPalette";
import { slider, toggle } from "./UIComponents";
import { stateMapping } from "./Workspace";

/**
 * Maps settings kinds to the reactive values and options required by their controls.
 */
export type SettingSpecMap = {
  string: { value: State<string> };
  number: { value: State<number> };
  boolean: { value: State<boolean> };
  range: { value: State<number>; min: number; max: number; step?: number };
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
  label: string;
  description?: string;
  icon?: IconNode;
  items: SettingsEntry[] | State<SettingsEntry[]>;
};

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
  label: "Hello",
  items: [],
};

const { input } = van.tags;
type SettingRenderer<K extends SettingKind> = (
  setting: Extract<SettingDefinition, { type: K }>,
) => HTMLElement;
type SettingRenderers = { [K in SettingKind]: SettingRenderer<K> };

/** Controls used to render each supported setting type. */
const settingRenderers = {
  string: setting =>
    input({
      type: "text",
      value: setting.value.val,
      onchange: event => (setting.value.val = (event.currentTarget as HTMLInputElement).value),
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
      value: setting.value.val,
      min: setting.min,
      max: setting.max,
      onchange: value => (setting.value.val = value),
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
        this.allItems.val = page.items && "val" in page.items ? page.items.val : page.items;
      } else {
        this.title.val = `${root.label} - ${page.label}`;
        this.description.val = `${root.description ?? ""} - ${page.description ?? ""}`;
        this.allItems.val = [
          { kind: "back", label: "Back" },
          ...(page.items && "val" in page.items ? page.items.val : page.items),
        ];
      }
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
          this.path.pop();
          this.page.val = this.path.at(-1) ?? this.rootpage.val;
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
  ) {
    super(state, "Settings", "Configure Touch Grass Bible settings");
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
      click: () => (this.cb(item), this.updateViewState({ topCategory: SettingsPageCategoryID }), false),
      context: () => (this.cb(item), { topCategory: SettingsPageCategoryID }),
    };
  }
}
