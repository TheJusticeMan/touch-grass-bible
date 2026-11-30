# Shared framework package

The reusable framework is the npm workspace package `@touchgrass/framework` in `packages/framework/`. Its public barrel is `packages/framework/src/index.ts`. Keep this package independent of app aliases (`@platform`, `src/*`, `@touch-grass-bible`) and platform implementations; app integration belongs in `src/`. Generate its public API pages with `npm run docs:api`; output goes to the gitignored `dist/docs/api/framework/` and is released alongside the app as `touch-grass-bible-framework-api-docs.zip`. Do not hand-edit generated pages.

## Core ownership

- `App.ts` - abstract app shell, shared `Workspace`, command palette, `Files` facade, injected `PlatformBridge`, and app load/unload hooks.
- `Workspace/State.ts`, `Types.ts`, `Renderer.ts`, and `Interactions.ts` - `View` state/lifecycle, `LayoutController`, serialized panel/view tree, DOM rendering, pointer drag/drop/resize, and mobile navigation. `Workspace/index.ts` exports the workspace API and CSS.
- `Plugin.ts` - `Component` lifecycle composition, `Plugin` registration helpers, internal plugin manager, and plugin options category.
- `CommandPalette.ts` - `CommandPalette`, `CommandCategory<T>`, `CommandItem`, prompt/confirm flow, command registry, filtering, keyboard interaction, selected-item identity, and latest-wins async helpers.
- `PaletteSettingsController.ts` and `CommandPaletteSettings.ts` - persisted category order and disabled-category settings.
- `SettingsStore.ts` and `deepMerge.ts` - persistence/default merge helpers.
- `PlatformBridge.ts` - platform capability contracts consumed by the framework; app adapters live under `src/platform/`.
- `ExternalPluginRuntime.ts` - generic trusted external-module loader. App-specific manifest/platform validation is under `src/core/ExternalPlugins.ts`.

## UI and interaction primitives

- `UIComponents.ts` / `UIComponents.css` - VanJS controls and shared menu/item helpers (`Item`, `MenuVan`, `toggle`, `slider`). Verify exact exports before reusing older names from generated docs.
- `Event.ts` - currently provides `touchDragger`; it is not the older general-purpose `ETarget`/`Openable` event system described in previous summaries.
- `GestureHandler.ts`, `Offset.ts`, and `Platform.ts` - gesture/geometry helpers and platform-screen state.
- `highlighter.ts` - recursive `HighlightRule` and `highlight()` behavior; see [`Highlighter.md`](Highlighter.md).
- `MarkdownEditor/` - reusable CodeMirror-based Markdown editor and extensions.
- `Icons.ts`, `MyBrowserConsole.ts`, `escapeRegExp.ts`, and `toTitleCase.ts` - shared support utilities.

## Palette and async-list contracts

Implement categories with reactive `allItems`, `criteria`, and `renderItem`. Return explicit booleans from item callbacks (`true` closes, `false` keeps the palette open). Use stable keys for items that can reorder, and keep async status outside the selectable array. `loadItemsLatest`/`runAsyncLatest` abort prior work and reject stale completions; category `dispose()` invalidates pending work. See `CommandPalette.async.test.ts`.

## View and lifecycle contracts

A view supplies `viewTypeId`, `create()`, state, and optional mount/focus/keyboard hooks. Singleton views are moved/reused. `detach()` is reusable; `destroy()` performs final cleanup. Components own children and unload callbacks; pair registrations and resources with teardown. See `Plugin.ts`, `Workspace/State.test.ts`, and focused palette tests.

## Verification

- Focused framework test: `npx vitest run packages/framework/src/<file>.test.ts`.
- Root suite: `npm test`.
- Framework bundle: `npm run build:framework` (esbuild bundle, not a standalone TypeScript check).
- Root `npm run lint` includes framework TypeScript but builds CSS and prepares data first.
- The root TypeScript project includes `src/` and `scripts/`, not `packages/framework/`; check package-specific tests/build in addition.
