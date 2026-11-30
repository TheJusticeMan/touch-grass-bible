# Platform adapters and app shells

The browser-facing application bundle is built through the Capacitor target; the current esbuild configuration accepts `capacitor` and `electron` targets. Although the shared type includes `web`, there is no separate root `build:web` script or browser adapter selection path in the current build configuration.

## Framework contract and app adapters

- `packages/framework/src/PlatformBridge.ts` defines shared storage, file, optional window-control, and optional MCP control capabilities.
- `src/platform/types.ts` re-exports the framework bridge and target types.
- `src/platform/current.ts` chooses the Electron adapter for an Electron bundle and otherwise selects the Capacitor adapter (its fallback is Capacitor).
- `src/platform/capacitor.ts` adapts Capacitor filesystem/storage operations.
- `src/platform/electron.ts` adapts the renderer-facing Electron bridge and browser file-selection helpers.
- `src/platform/browserFileIO.ts` contains browser DOM file picker/download helpers.

Keep platform-specific imports out of shared framework code. Test contract behavior and each affected adapter, including cancellation and missing/error cases.

## Electron security boundary

- `src/electron/electron.js` owns the main process, IPC validation, user-data paths, window controls, and MCP server controller.
- `src/electron/preload.js` exposes a narrow `contextBridge` API; renderer code should not gain direct Node/Electron access.
- `src/electron/mcp-server.js` owns the loopback Streamable HTTP MCP transport.
- `src/electron/index.html` is the static renderer shell. The Electron build stages this shell, so inspect the final staged HTML/CSP rather than only the generated Capacitor bundle.
- `src/electron/forge.config.js` and its package manifest configure Electron packaging.

Validate/sanitize paths and payloads at the main-process boundary. Preserve loopback binding, authorization, and target restrictions for local services.

## Build pipeline and workflows

- `esbuild.config.mjs` bundles `src/main.ts`, selects the platform module, writes HTML/CSP, and generates icons.
- Root scripts are authoritative in `package.json`; common targets are `build:bundle:capacitor`, `build:bundle:electron`, `build:electron`, `build:capacitor`, and `make:electron`.
- Bundle flows run `data:prepare`, which downloads upstream data and copies runtime assets.
- `.github/workflows/static.yml` builds the Capacitor-targeted bundle for Pages. Electron and mobile release workflows live in `.github/workflows/`.

When changing fetch/network behavior, validate development and production CSP and the final staged shell for each target. For generated icons, follow `touch-grass-bible-build` guidance: `assets/logo.svg` is canonical and its broad glow is intentional.
