# Common contributor tasks

Use these recipes as entry points, then copy the nearest current implementation and test. See the [framework overview](src/external.md), [VanJS guide](vanJS.md), and [coding rules](rules.md) for shared conventions.

## Add a command-palette category

1. Create a category that extends `CommandCategory<T>` and implements `allItems`, `criteria`, and `renderItem`.
2. Register it from the owning plugin with `this.registerPalette(stableId, ({ state }) => new YourCategory(state, this))` so unload removes it.
3. Give reorderable items stable `key` values. For async loads, use the category's latest-wins helper and keep status outside the selectable rows.
4. Add focused tests for filtering, selection, async ordering, and disposal.

See `packages/framework/src/CommandPalette.ts` and existing categories such as `src/plugins/ReadingPlans.ts`.

## Add a workspace view

1. Extend `View<T>`, define a stable `viewTypeId`, implement `create()`, and add serialization hooks if the view has persisted state.
2. Register the view factory with `this.registerView(id, () => new YourView(...))` in its plugin.
3. Implement cleanup in `onUnmount`, `onCleanup`, or the owning lifecycle as appropriate. Mark a view singleton only if one instance should be moved/reused rather than duplicated.
4. Test restoration, missing factories, movement/splitting, and cleanup.

See `packages/framework/src/Workspace/State.ts`, `Workspace/Renderer.ts`, and the Knowledge Base/Bible Map plugins.

## Add a built-in plugin

1. Implement a plugin extending the app's `src/core/Plugin.ts` class.
2. Register palette categories, views, verse actions, and tools through plugin helpers; register inverse cleanup for any direct side effects.
3. Add the plugin and manifest to `src/main.ts` and export it from `src/plugins/index.ts` when appropriate.
4. Add tests for behavior plus startup/unload failure paths.

See `src/plugins/KnowledgeBase/` or `src/plugins/Journal/` for current examples.

## Add a platform capability

1. Define the contract in `packages/framework/src/PlatformBridge.ts` if the shared framework needs it.
2. Implement the app-facing adapter under `src/platform/` and wire it through app bootstrap; keep platform-specific imports out of the framework package.
3. For Electron, expose the narrow method through `src/electron/preload.js` and validate/sanitize IPC arguments in the main process.
4. Test adapters with mocked capabilities and missing/error cases; build every affected target.

See [`platform-shells.md`](src/platform-shells.md) and [`external-plugins.md`](external-plugins.md).

## Verify a change

- Run the focused suite: `npx vitest run <test-file>`.
- Run `npm test` for the full Vitest suite.
- Run `npm run lint` for project linting; note that it builds CSS and prepares/downloads data.
- For framework changes run `npm run build:framework`. The root TypeScript check does not include `packages/framework`; consult `AGENTS.md` for exact scopes and scripts.
