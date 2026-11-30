# AGENTS.md

Instructions for coding agents working in Touch Grass Bible. Keep commands and conventions aligned with the current source tree and `package.json`; when documentation disagrees with implementation, verify the source and tests before changing code.

## Repository structure

- `packages/framework/src/` - reusable TypeScript/VanJS framework, published in the workspace as `@touchgrass/framework`.
- `src/` - application bootstrap, models, UI, built-in plugins, and app-level platform wiring.
- `src/platform/` - Electron and Capacitor platform adapters plus browser file helpers; browser output currently uses the Capacitor build target.
- `src/electron/` - Electron main/preload process, renderer shell, and packaging configuration.
- `scripts/` and `esbuild.config.mjs` - data preparation, platform operations, and build pipeline.
- `docs/` - project guidance; the [documentation index](docs/README.md) links architecture, workflows, and review notes. Some generated source summaries may lag the implementation. Prefer current code, tests, and package scripts when details conflict.

### Framework boundary

`packages/framework/src/**` must remain self-contained. Do not import app modules or aliases such as `@platform`, `src/*`, or app-host modules, and do not escape the package through upward-relative imports. Put platform selection, app-specific behavior, and host integrations in the app/bootstrap layers. Expose intentional public APIs through `packages/framework/src/index.ts`.

## Commands

Run commands from the repository root unless a command explicitly targets a workspace. Confirm scripts in `package.json` before using unfamiliar names.

### Development and builds

- `npm install` - install root and workspace dependencies.
- `npm run dev` - Capacitor-targeted development build and local server; runs `data:prepare` first.
- `npm run dev:app` - run the app workspace dev script.
- `npm run build` - production Capacitor web bundle; runs `data:prepare` first.
- `npm run build:framework` - build `@touchgrass/framework` with its workspace esbuild script.
- `npm run build:app` - build `@touchgrass/app`.
- `npm run build:bundle:capacitor` - production Capacitor-targeted browser bundle; runs `data:prepare`.
- `npm run build:bundle:electron` - production Electron-targeted bundle with external plugins enabled; runs `data:prepare`.
- `npm run build:electron` - full Electron staging/build flow.
- `npm run run:electron` - build and launch Electron.
- `npm run package:electron` / `npm run make:electron` - package the Electron app / create installer artifacts.
- `npm run build:capacitor` - run the configured Capacitor platform sync flow.
- `npm run platform:android` / `npm run platform:ios` - use the platform runner for Android / iOS.
- `npm run clean` - remove `dist/`.

Build scripts that call `data:prepare` download upstream data and copy assets. Avoid running them unnecessarily; they can require network access and update generated files.

### Tests, lint, and type checks

- `npm test` - run the root Vitest suite.
- `npx vitest run <path>` - run a focused test, for example `npx vitest run packages/framework/src/CommandPalette.async.test.ts`.
- `npm run test:watch` - interactive Vitest.
- `npm run test:coverage` - Vitest with coverage.
- `npm run test:all` - run workspace tests where configured.
- `npm run lint` - runs CSS lint/build first, then ESLint on `src/**/*.ts` and `packages/framework/src/**/*.ts`. Its CSS step invokes the Capacitor bundle and `data:prepare`; account for that network/build side effect.
- `npm run lint:fix` - apply ESLint autofixes to app and framework TypeScript; inspect the resulting diff.
- `npx tsc --noEmit --pretty false` - check the root TypeScript project. `tsconfig.json` includes `src` and `scripts`; it does not include `packages/framework`, so use the framework build and its tests as additional checks for framework changes.
- `npm run build:framework` - bundle the framework package after framework API/type changes; this is an esbuild build, not a standalone type-check.

Do not run `npm run format` casually: it formats broad root and nested globs. Prefer formatting only the files being changed.

### Data and supporting scripts

- `npm run data:prepare` - download the OpenBible data and copy required assets.
- `npm run data:download:bible -- <CODE>` - download a translation, for example `npm run data:download:bible -- YLT`.
- `npm run data:download:english` - refresh downloadable English translations.
- `npm run data:embed`, `npm run data:topics`, `npm run data:map`, and `npm run data:all` - generate the corresponding data; inspect scripts and expected inputs before running.

## Framework design

- The shared framework uses TypeScript and VanJS (`vanjs-core`); follow the local direct-DOM/reactive patterns rather than introducing a second UI/state architecture.
- `App` owns bootstrap, `Files`, the platform bridge, workspace, and command palette. `LayoutController` owns registered views and the panel/tab/floating layout. `View` owns view state and mount/unmount behavior. `Component` and `Plugin` own lifecycle composition and cleanup.
- Use `commandPalette.useState(...)` or a view state controller for values that should participate in the framework's state snapshots; use `van.state(...)` for local transient UI. Use `van.derive(...)` for derived/synchronized state and guard writes against equality loops.
- Build dynamic VanJS DOM with reactive function children/props. Reassign arrays/objects to `.val` rather than relying on in-place mutation for reactivity.
- Return explicit booleans from command-palette item callbacks: `true` closes the palette; `false` keeps it open.
- Use stable keys for reorderable/asynchronously updated palette items. Keep loading/error status outside selectable command arrays; invalidate/abort obsolete requests and ignore stale completions.
- Reuse existing framework controls and semantic HTML. Preserve keyboard/focus behavior, accessible names/status, and mobile/touch interaction.
- Use CSS custom properties for colors, sizing, and spacing, following `docs/rules.md` and nearby styles.

## Lifecycle and security

- Pair each registration, listener, timer, observer, and async resource with cleanup in its owning component/view. Prefer plugin registration helpers that unregister automatically on unload.
- Preserve idempotent load/unload, startup rollback, and awaited lifecycle ordering. Add regression coverage for failures and repeated lifecycle transitions.
- External plugins are trusted arbitrary JavaScript with host access, not sandboxed. Preserve filename/path validation, manifest validation, platform restrictions, startup failure cleanup, and plugin-ID uniqueness. Do not weaken the Electron preload/contextBridge boundary or local MCP server security controls.
- Do not log credentials, tokens, or other secrets. Validate persisted and externally supplied data before use.

## Testing and change workflow

1. Check `git status --short`, current branch, and nearby implementation/tests before editing.
2. For behavior changes, add or update a focused regression test; verify observable behavior, not only private implementation details.
3. Run the narrowest relevant test first, then the broader suite and checks appropriate to the changed layer. Report commands that were actually run and any environmental blockers.
4. Review the final diff for unrelated changes, generated output, secrets, missing cleanup, and compatibility with saved workspace/settings data.
5. Do not commit unless asked. Never commit on `v4` or `main` without asking first.

## Style

- Follow surrounding code and configured ESLint/Prettier behavior; do not impose inferred conventions that conflict with nearby source.
- Use TypeScript types for public contracts, prefer `unknown` or narrow unions over `any`, and preserve strict null handling.
- Keep callbacks concise where clear; use fluent mutators for builders/registrars/lifecycle helpers where that matches existing APIs.
- Use two-space indentation, double quotes, and trailing commas in multiline constructs where consistent with the touched file.
- Keep comments useful and current. Update this file when repository commands or framework contracts change.
