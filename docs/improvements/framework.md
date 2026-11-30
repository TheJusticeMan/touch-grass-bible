# Framework improvement review prompts

These are review questions for the current shared framework package, not confirmed bugs or an ordered backlog. Validate each against current source and tests before implementation.

## App and workspace lifecycle

- `packages/framework/src/App.ts`: Should global listeners and mobile viewport hooks have explicit teardown? Does the current `beforeunload`/app `onunload` contract behave as intended in all hosts?
- `packages/framework/src/Workspace/index.ts` and `Workspace/State.ts`: Are layout persistence errors surfaced, invalid serialized layouts recovered predictably, and save operations safely ordered?
- `Workspace/Interactions.ts`: Are pointer cancellation, tab reordering, split zones, resize bounds, and cleanup covered across realistic nested layouts?
- `Workspace/Renderer.ts`: Do tabs, close/add controls, window controls, and resize affordances provide semantic keyboard-accessible interaction?

## Palette and reactive state

- `CommandPalette.ts`: Do dialog semantics, focus management, query clearing/back behavior, and keyboard navigation remain clear and accessible?
- Keep regression tests for stable-key selection, async stale-result rejection, non-selectable status, category disposal, and prompt restoration (`CommandPalette.async.test.ts` and related suites).
- `SettingsStore.ts` and `PaletteSettingsController.ts`: Are defaults, legacy category-ID migration, delayed writes, and disposal behavior adequate for persisted data?
- `highlighter.ts`: Are overlapping/equal-position matches, zero-length matches, nested rules, and capture-group semantics documented and tested?

## Shared UI primitives

- `UIComponents.ts` / component CSS: Review semantics, focus/disabled states, viewport-aware menus, focus side effects, and touch sizing when changing the shared controls.
- `Event.ts` currently contains `touchDragger`; do not add or preserve proposals for a legacy `ETarget`/`emit()` system unless that API is intentionally reintroduced.
- Keep the framework import-boundary test passing; do not move app/platform responsibilities into `packages/framework/src/`.
