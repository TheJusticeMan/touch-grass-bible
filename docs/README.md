# Documentation index

Use this index to find current project guidance. Source summaries describe the repository layout; check source/tests when implementation has changed since a summary was reviewed. Candidate improvement notes are not a committed roadmap.

## Getting started and project rules

- [`../README.md`](../README.md) - overview, install, development, tests, and builds.
- [`rules.md`](rules.md) - TypeScript, VanJS, and CSS conventions.
- [`How to do anything.md`](How%20to%20do%20anything.md) - recipes for common contributor changes.
- [`vanJS.md`](vanJS.md) - project-specific reactive UI patterns.
- [`vanJS-official.md`](vanJS-official.md) - live official VanJS links (not an offline mirror).

## Source and architecture

- [`src/README.md`](src/README.md) - source-documentation map.
- [`src/core.md`](src/core.md) - app bootstrap, configuration, models, reader, and persistence.
- [`src/external.md`](src/external.md) - shared framework package, palette, workspace, views, and lifecycle.
- Framework API reference: generate with `npm run docs:api`; output is gitignored under `dist/docs/api/framework/` and is attached to app releases as `touch-grass-bible-framework-api-docs.zip`.
- [`src/plugins.md`](src/plugins.md) - built-in feature plugins and shared registries.
- [`src/platform-shells.md`](src/platform-shells.md) - platform contracts/adapters, Electron shell, and build outputs.
- [`src/Highlighter.md`](src/Highlighter.md) - framework text-highlighting API and behavior.

## Extensions, style, and review notes

- [`external-plugins.md`](external-plugins.md) - trusted external plugin contract, installation, platform gates, and MCP server.
- [`reactive-settings.md`](reactive-settings.md) - register plugin settings pages, bind controls to VanJS state, and persist reactive preferences.
- [`CSS-FIX-TEMP.md`](CSS-FIX-TEMP.md) - current CSS ownership and contribution guide (legacy filename).
- [`improvements/README.md`](improvements/README.md) - index to candidate review questions.
- [`ux-audit-2026-09-12.md`](ux-audit-2026-09-12.md) - historical UX snapshot from the stated audit date; verify current behavior before acting on it.
