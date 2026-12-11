# Built-in feature plugins

App features live under `src/plugins/` and are registered by `TouchGrassBibleApp` in `src/main.ts`. Internal plugins extend the app-specific `src/core/Plugin.ts`, which extends the shared framework plugin base. Prefer its helpers so unload removes registrations.

## Feature groups

- **Scripture navigation and study:** `Search.ts` (full-text search and go-to-verse), `TSK.ts` (Treasury of Scripture Knowledge cross-references), `TopicalBible.ts` (OpenBible topics), `NavesTopicalBible/` (Nave topical index), `Translations.ts`, and `StrongDefinitions/` (offline Strong's Hebrew and Greek lexicon).
- **Personal study/workspace:** `KnowledgeBase/` (topic/verse organization and views), `Journal/` (journal view and verse actions), and `ReadingPlans.ts`.
- **Reading interaction:** `Share.ts`, `GestureCommands/`, `Appearance.ts`, and `BibleMap/`.
- **Optional AI:** `AI/` contains assistant/chat views and semantic search. Provider configuration and generated embedding assets affect availability.
- **Settings and registries:** `Settings.ts` exposes settings and internal plugin options in the palette; `categoryIDs.ts` centralizes stable category IDs; `index.ts` exports built-in plugin classes.

The current tree does not contain the older standalone `Bookmarks.ts` or `Notes/` plugin directories named in previous generated summaries. Verse/topic data uses `BibleTopics` and current Knowledge Base/settings paths; verify the active plugin before following older screenshots or audit notes.

## Add or change a plugin

- Register categories with `this.registerPalette(...)`, views with `this.registerView(...)`, verse actions with `this.addVerseAction(...)`, and tools with `this.addAPIcommand(...)`.
- Keep plugin IDs and category/view IDs stable because settings and serialized workspace layouts may refer to them.
- Pair manual listeners, timers, observers, and writes with lifecycle cleanup.
- Use `CommandCategory` async helpers and stable keys for dynamic results; test stale completion and unload.
- Put feature tests beside the implementation or in the existing feature test suite. Root `npm test` runs Vitest.

## Tool APIs

`src/core/ToolsAPI.ts` is distinct from the command-palette `Commands` registry. It validates tool arguments against the registered schema before executing the owning tool. Plugin tools are registered with an owner ID and should be unregistered on unload. For AI tool execution policy, inspect the AI plugin and tests in addition to this registry.
