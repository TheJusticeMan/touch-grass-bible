# Reactive settings pages

This guide covers the framework settings API for internal plugins. A plugin registers a settings page, and each editable setting is backed by a VanJS `State`. The control writes changes to that state; `van.derive()` can then apply changes to the feature and persist them.

## Quick start

In an internal plugin, import VanJS and the project `Plugin` base class. Load the plugin's saved preferences before creating their states, then register a page in `onload()`:

```ts
import van from "vanjs-core";
import Plugin from "../core/Plugin";

type ReaderPreferences = {
  enabled: boolean;
  maxResults: number;
};

const defaults: ReaderPreferences = {
  enabled: true,
  maxResults: 10,
};

export default class ReaderToolsPlugin extends Plugin {
  async onload(): Promise<void> {
    const saved = await this.loadSettings<ReaderPreferences>(defaults);
    const initial: ReaderPreferences = {
      enabled: typeof saved.enabled === "boolean" ? saved.enabled : defaults.enabled,
      maxResults:
        typeof saved.maxResults === "number" && Number.isFinite(saved.maxResults)
          ? Math.max(1, Math.min(50, Math.round(saved.maxResults)))
          : defaults.maxResults,
    };

    const enabled = van.state(initial.enabled);
    const maxResults = van.state(initial.maxResults);

    this.registerSettingPage({
      id: "reader-tools",
      label: "Reader Tools",
      description: "Configure the reader helper",
      items: [
        {
          kind: "setting",
          label: "Enable helper",
          description: "Show the helper in the reader",
          type: "boolean",
          value: enabled,
        },
        {
          kind: "setting",
          label: "Maximum results",
          description: "Limit the number of suggestions",
          type: "range",
          value: maxResults,
          min: 1,
          max: 50,
        },
      ],
    });

    // Use current values immediately, then again whenever either setting changes.
    let lastSaved = JSON.stringify(initial);
    let saveQueue: Promise<void> = Promise.resolve();
    van.derive(() => {
      const current: ReaderPreferences = {
        enabled: enabled.val,
        maxResults: maxResults.val,
      };
      this.applyPreferences(current);

      const serialized = JSON.stringify(current);
      if (serialized === lastSaved) return;

      // Serialize writes so a slower earlier save cannot overwrite a newer value.
      saveQueue = saveQueue
        .then(async () => {
          if (serialized === lastSaved) return;
          await this.saveSettings(current);
          lastSaved = serialized;
        })
        .catch(error => this.console.error("Could not save Reader Tools settings:", error));
    });
  }

  private applyPreferences(preferences: ReaderPreferences): void {
    // Replace this with the feature's real updates; keep it safe to rerun.
    void preferences;
  }
}
```

Replace `applyPreferences()` with the feature-specific behavior. The derivation runs once immediately and then again when one of the `.val` values it reads changes. Keep its effects idempotent; if it writes to one of the same states, guard the write to avoid a reactive loop.

`loadSettings()` shallow-merges saved values over the defaults under the plugin's `manifest.id`. It does not validate old or malformed values, so normalize values before putting them into controls. `saveSettings()` writes the plugin-scoped settings object. This is separate from app-wide settings such as `DEFAULT_SETTINGS` and `app.settingsStore`.

## Supported setting controls

Every editable entry has `kind: "setting"`, a `label`, a `type`, and a matching reactive `value`:

| `type`    | Value state      | Control                                              |
| --------- | ---------------- | ---------------------------------------------------- |
| `string`  | `State<string>`  | Text input                                           |
| `number`  | `State<number>`  | Number input                                         |
| `boolean` | `State<boolean>` | Switch                                               |
| `range`   | `State<number>`  | Range slider; provide `min` and `max`                |
| `select`  | `State<string>`  | Native dropdown; provide `options: DropdownOption[]` |

A model dropdown setting looks like this:

```ts
const model = van.state("gpt-4.1-nano");
const modelOptions = [
  { label: "GPT-4.1 nano", value: "gpt-4.1-nano" },
  { label: "GPT-4.1 mini", value: "gpt-4.1-mini" },
];

const modelSetting = {
  kind: "setting",
  label: "Model",
  type: "select",
  value: model,
  options: modelOptions,
} as const;
```

`options` are `{ label, value }` pairs. The native select uses `value` as the submitted setting value and `label` as visible text. The selected value is reactive; the option list is supplied when the setting entry is rendered.

When a user changes the control, the new value is assigned to `value.val`. Read that state inside a `van.derive()` to react to edits. Assign new values rather than mutating objects or arrays in place.

Actions are separate from editable controls. Use `kind: "action"` for an operation such as reset, import, or export:

```ts
{
  kind: "action",
  label: "Reset helper settings",
  description: "Restore the defaults",
  click: () => {
    enabled.val = defaults.enabled;
    maxResults.val = defaults.maxResults;
  },
}
```

## Registering pages and nested pages

`registerSettingPage()` adds a page to the framework-owned `app.settingsUI.pages` registry. The framework registers the settings-list and settings-page palette categories once when `App` is constructed. Give each page a stable `id` so any feature can open it with `app.settingsUI.openPage(id)`. If omitted, the framework derives an ID from the plugin manifest ID and page label. `app.rootSettingPages` remains as a deprecated compatibility alias; do not mutate either list directly—use `registerSettingPage()` so plugin unload removes the page.

A page can contain a nested page:

```ts
this.registerSettingPage({
  id: "reader-tools",
  label: "Reader Tools",
  items: [
    {
      kind: "page",
      label: "Advanced",
      description: "Less common options",
      items: [
        {
          kind: "setting",
          label: "Maximum results",
          type: "number",
          value: maxResults,
        },
      ],
    },
  ],
});
```

The Settings palette lists the registered root pages; selecting one opens its settings. Nested pages add a navigation step, with a Back entry supplied by the framework. Any app feature can open the whole list with `app.settingsUI.openPage()` or one page directly with `app.settingsUI.openPage("reader-tools")`; inspect registered records via `app.settingsUI.pages.val`.

## Reactive lists of settings

A page's `items` may be either a normal array or `State<SettingsEntry[]>`. Use a derived state when the list itself depends on other state. The example assumes `van` is imported and `maxResults` is the state from the quick start. Return a fresh array each time:

```ts
import type { SettingsEntry } from "@touchgrass/framework";

const showAdvanced = van.state(false);
const items = van.derive((): SettingsEntry[] => [
  {
    kind: "setting",
    label: "Show advanced options",
    type: "boolean",
    value: showAdvanced,
  },
  ...(showAdvanced.val
    ? [
        {
          kind: "setting" as const,
          label: "Maximum results",
          type: "number" as const,
          value: maxResults,
        },
      ]
    : []),
]);

this.registerSettingPage({ label: "Reader Tools", items });
```

`showAdvanced.val` is read inside the derivation, so the entries are rebuilt when it changes. For dynamic data, replace arrays immutably, such as `items.val = [...items.val, nextEntry]`; mutating `items.val` in place does not notify VanJS.

## Behavior and current limitations

- Setting controls use `change` events, not per-keystroke input events. Use a separate custom control if a feature needs live text updates while typing.
- String, number, boolean, and range controls are initialized from the setting state's current value and write user changes back to that state; mounted controls are not guaranteed to reflect later programmatic state changes. The new native `select` control is backed by the `State<string>` itself and does reflect programmatic selection changes. For dynamic choices, rebuild the page entry/options list when the choices change.
- `kind: "action"` is the supported way to add a button-like operation. The `button` setting type is not a functional action control in the current renderer.
- `SettingGroup` is part of the exported type model, but the current setting-page renderer does not render group entries yet. Use nested pages and individual settings until group rendering is implemented.
- Although the range setting type currently declares an optional `step`, the setting-page renderer only forwards `min` and `max` to the slider. Do not rely on `step` being applied yet.
- The top-level plugin enable/disable controls are managed separately from plugin-defined settings pages.

## Framework API

The public framework package exports `SettingsUI`, `SettingsUI.pages`, `SettingsUI.registerPage()`, `SettingsUI.openPage()`, `DropdownOption`, `dropdown()`, `RootSettingPage`, `ChildSettingPage`, `SettingsEntry`, `SettingDefinition`, `SettingPagePaletteCategory`, and `SettingRootPageList` from `@touchgrass/framework`. Internal plugins typically use the project's `src/core/Plugin` subclass, which inherits `registerSettingPage()`, `loadSettings()`, and `saveSettings()`. The AI plugin populates its model select from the configured provider. For `api.openai.com` it uses `/v1/models`; for other endpoints it resolves `/v1/messages/models` from the configured chat URL. It fetches on startup when a key is configured, refreshes after endpoint/key changes, and exposes a manual refresh action. The current custom model remains selectable if absent from the remote list.
