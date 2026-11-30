# VanJS in Touch Grass Bible

This is the repository's VanJS usage guide, not a general tutorial. The framework package and app use `vanjs-core` for DOM composition and reactive state.

## Imports and DOM composition

```ts
import van, { type State } from "vanjs-core";

const { button, div, input, span } = van.tags;
const selected: State<boolean> = van.state(false);

const element = div(
  { class: () => (selected.val ? "item selected" : "item") },
  () => (selected.val ? "Selected" : "Not selected"),
  button({ onclick: () => (selected.val = !selected.val) }, "Toggle"),
);
```

Use function children or function-valued props for content/class/style that should update from state. Prefer semantic native controls for actions and preserve keyboard/focus behavior.

## Choose the state owner

### Palette/view history state

`CommandPalette` inherits the framework view state controller. Use `commandPalette.useState(value)` for atoms that should be captured with palette navigation snapshots and undo. Views can use their inherited state controller in the same way.

```ts
readonly verseState = this.commandPalette.useState(new VerseRef("GENESIS", 1, 1));
readonly translationState = this.commandPalette.useState<translation>("KJV");
```

This returns VanJS state (`.val`), not an older `.get()` / `.set()` wrapper. It is not named `useVanState` in the current source.

### Local transient state

Use `van.state(...)` for state local to a component/view and not intended to participate in palette history.

```ts
const isAddingTag = van.state(false);
const newTag = van.state("");
```

### Derived state

Use `van.derive(...)` for genuinely derived values and state synchronization. It runs immediately to initialize and re-runs asynchronously when dependencies change (per the installed VanJS behavior). Guard assignments with equality or domain-specific comparisons to prevent reactive loops.

```ts
van.derive(() => {
  const activeView = this.workspace.layout.activeView.val;
  if (!(activeView instanceof VerseScreen)) return;

  const viewVerse = activeView.state.verse.val;
  if (!this.verseState.val.isSame(viewVerse)) this.verseState.val = viewVerse;
});
```

## Mounting and updating

- Return a root element from a view's `create()` method, or use `van.add(target, child)` for intentionally injected contextual UI.
- Replace arrays/objects when updating state: `items.val = [...items.val, nextItem]`. Do not rely on mutating a reactive collection in place.
- Event handlers commonly update local state inline; use `oninput` for text input and read the value from the event target.
- Follow the owner lifecycle for listeners, timers, observers, and other resources. Views distinguish `detach()` (reusable instance) from `destroy()` (final cleanup); components can register unload callbacks.
- For async list results, preserve stable item identity, keep status outside the selectable list, and ignore obsolete completions. See `packages/framework/src/CommandPalette.ts` and `CommandPalette.async.test.ts`.

## Useful examples

- `src/main.ts` - app-level verse state synchronization.
- `src/ui/VerseScreen.ts` - reactive reader state and view lifecycle.
- `src/plugins/KnowledgeBase/KnowledgeBase.ts` - palette categories and workspace views.
- `packages/framework/src/CommandPalette.ts` - palette API, history, and latest-wins async category helpers.
- `packages/framework/src/Workspace/State.ts` - view state controller and layout tree.

For the official VanJS API reference, use the links in [`vanJS-official.md`](vanJS-official.md).
