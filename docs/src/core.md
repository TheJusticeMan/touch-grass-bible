# Core application sources

This page maps the application layer. It is a source guide, not a generated API inventory; check current exports and adjacent tests when an implementation changes.

## App startup and configuration

- `src/main.ts` - `TouchGrassBibleApp`, app startup, default verse/translation states, settings and translation services, internal plugin registration, external-plugin gate, and verse-action registry.
- `src/defaultWorkspaceLayout.ts` - initial persistent Journal, Scripture, and Knowledge Base panels.
- `src/config/TGAppSettings.ts` - root settings contract and defaults (`schemaVersion`, logging/help, and style values).
- `src/core/TranslationManager.ts` - available translation metadata and translation data loading.
- `src/core/Plugin.ts` - app-specific plugin subclass, verse-action/tool registration, and internal plugin manager. Shared lifecycle primitives are in the framework package.
- `src/core/ToolsAPI.ts` - in-app tool registry, schema validation, owner IDs, and execution API.
- `src/core/ExternalHostApi.ts` and `src/core/ExternalPlugins.ts` - external-plugin host API and app-specific validation/configuration.

`SettingsStore` in `packages/framework/src/SettingsStore.ts` handles delayed persistence; it is distinct from the app settings shape. Treat imported and stored settings as data that may be missing or from an older version.

## Scripture and topic models

- `src/models/VerseRef.ts` - verse identity, OSIS conversion, text access, translation data, navigation, formatting, and distance helpers.
- `src/models/booksOfTheBible.ts` and `src/models/DataTypes.ts` - canonical book metadata and bundled translation types.
- `src/models/BibleTopics.ts` - topic-to-OSIS-reference data, topic/verse lookups, mutation, history tagging, and JSON conversion.

Tests are colocated, including `VerseRef.test.ts`, `VerseRef.extended.test.ts`, `BibleTopics.test.ts`, and settings/startup suites.

## Reader UI

- `src/ui/VerseScreen.ts` and `VerseScreen.css` - Scripture workspace view, passage rendering, verse actions, and reader interaction.
- `src/ui/pinchZoom.ts` - font-size/zoom bounds and touch zoom behavior; `pinchZoom.test.ts` covers the logic.

The reader's state is coordinated with app-level verse/translation state. Use `van.derive` guards for equality when changing synchronization; see the current implementation in `src/main.ts`.

## Tests and build metadata

- `src/test-setup.ts` - shared Vitest setup.
- `src/build-info.d.ts` and `@build-info` - typed metadata injected by the build configuration.
- `npm test` runs the root Vitest suite. The root `tsconfig.json` includes `src/` and `scripts/`; verify its scope before treating it as a whole-repository type-check.
