# Touch Grass Bible

[Try Touch Grass Bible](https://thejusticeman.github.io/touch-grass-bible/)

A local-first Bible reading and study app built around a searchable command palette and a panel-based workspace. It runs in a browser, Electron, and Capacitor-based mobile builds; core reading data is bundled with the app, with no account required.

## Features

- Search the bundled Bible text and navigate directly to a book, chapter, or verse.
- Read passages in multiple bundled translations.
- Tag verses with topics, browse OpenBible topics and Nave's Topical Bible, and follow TSK+ cross-references.
- Use the Journal, Knowledge Base, Reading Plans, Bible Map, verse sharing, appearance settings, and touch/gesture commands.
- Optional AI study and semantic search features; availability depends on their configured provider/data.
- Use the app offline for bundled/local data after installation. Optional AI and external services may need a network connection.

## Using the app

- Open the command palette from the floating navigation control or a contextual verse action. The Settings shortcut help currently mentions `Ctrl+Enter`, but the global binding in `src/main.ts` is commented out; do not rely on it until implemented.
- Use the palette's navigator/search field to choose categories, search commands, and move through results. In **Go to verse**, type a reference such as `John 3:16` or browse by book and chapter. Arrow keys move selection, Enter selects, Escape closes or clears the query, and Backspace goes back when the query is empty.
- Select a verse to expose its contextual actions. The default workspace includes Scripture, Journal, and Knowledge Base panels; tabs and panels can be rearranged.

## Development

### Requirements and install

- Node.js (current LTS recommended)
- npm

```bash
npm install
```

### Run locally

```bash
npm run dev
```

This starts the Capacitor-targeted watcher and serves `dist/`. The development/build flow runs `data:prepare`, which downloads upstream Bible/reference data and copies required assets; it may need network access and can update generated assets.

### Tests and lint

```bash
npm test
npx vitest run packages/framework/src/CommandPalette.async.test.ts
npm run lint
npx tsc --noEmit --pretty false
```

`npm run lint` also builds the CSS bundle and runs data preparation. The root TypeScript configuration includes `src/` and `scripts/`; framework changes should additionally run the focused tests and `npm run build:framework`.

## Build targets

```bash
npm run build                      # Capacitor-targeted web bundle
npm run build:framework            # Shared framework package
npm run build:app                  # App workspace
npm run build:bundle:capacitor     # Production browser/mobile web bundle
npm run build:bundle:electron      # Production Electron renderer bundle
npm run build:electron             # Full Electron build/staging
npm run build:capacitor            # Capacitor platform sync
npm run run:electron
npm run package:electron
npm run make:electron
```

These scripts are defined in the root `package.json`; inspect them before running because several prepare/download data or create platform artifacts. The static Pages workflow builds with `npm run build:bundle:capacitor`.

## Architecture and contribution docs

- [Documentation index](docs/README.md)
- [Framework overview](docs/src/external.md)
- [VanJS patterns](docs/vanJS.md)
- [Code and CSS rules](docs/rules.md)
- [Common contributor tasks](docs/How%20to%20do%20anything.md)
- [External plugin authoring and security](docs/external-plugins.md)

The reusable TypeScript/VanJS framework is in `packages/framework/` (`@touchgrass/framework`). App features and platform wiring are under `src/`. Keep the framework package independent of app aliases and platform adapters.

## External plugins

External plugins are trusted JavaScript with host-app access, not sandboxed extensions. Install only code you have reviewed. See the [plugin guide](docs/external-plugins.md) for the module contract, platform/build requirements, and local MCP server.

## License

MIT. See the project license file.

## Why "Touch Grass"?

Faith is as real as dirt under your fingernails. Put your screen down sometimes, but if you must pick it up, let's make it count.
