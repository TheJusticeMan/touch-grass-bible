# Source documentation

These pages are human-maintained architecture and source maps, not generated API documentation. They summarize the current ownership boundaries; verify exports and behavior in the referenced source and tests before relying on details.

- [`core.md`](core.md) - app bootstrap, settings, scripture models, reader, and persistence.
- [`external.md`](external.md) - reusable framework package under `packages/framework/src/` (the filename is retained for compatibility).
- [`plugins.md`](plugins.md) - built-in feature plugins under `src/plugins/`.
- [`platform-shells.md`](platform-shells.md) - runtime bridges, Electron shell, and build pipeline.
- [`Highlighter.md`](Highlighter.md) - `HighlightRule` and `highlight()` from the framework.

Tests sit beside implementation files in `src/` and `packages/framework/src/`; the root command `npm test` runs the Vitest suite. See the root `package.json` for current scripts.
