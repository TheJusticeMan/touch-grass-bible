# Platform improvement review prompts

Candidate work for a future platform/security review. These notes do not assert a vulnerability or current defect; inspect the current implementation, OS-specific behavior, and tests before changing contracts.

## Shared bridge and filesystem

- `packages/framework/src/PlatformBridge.ts` and `src/platform/`: Are storage/file capabilities consistent across Electron and Capacitor, and are cancellation, not-found, permission, and parse failures distinguishable enough for callers?
- `src/platform/capacitor.ts`: Review path normalization, app-data versus exported-file locations, and safe writes against current Capacitor APIs.
- `src/platform/electron.ts`, `src/electron/preload.js`, and `src/electron/electron.js`: Keep renderer access narrow, validate IPC arguments and path boundaries, and test missing bridge and failure cases.
- `src/platform/current.ts` and `esbuild.config.mjs`: Build targets currently accept `capacitor` and `electron`; the browser bundle uses the Capacitor target. Keep target selection and docs aligned.

## Shell, CSP, and release flow

- `esbuild.config.mjs` and `src/electron/index.html`: Verify effective CSP after staging, especially when enabling external plugins, Blob modules, workers, or networked providers.
- `scripts/electron/` and `src/electron/forge.config.js`: Add artifact smoke checks when changing packaging, signing, platform makers, or generated icon paths.
- `.github/workflows/static.yml`, `release-electron.yml`, `release-android.yml`, and `release-ios.yml`: Confirm workflow commands and artifact paths against root scripts before editing.
- Bundle scripts and `npm run lint` can invoke `data:prepare`; account for network access and generated data changes during verification.

## Local MCP service

For `src/electron/mcp-server.js`, preserve loopback-only binding, bearer authorization, request/session bounds, allowed-origin checks, read-only tool behavior, token-file permissions, and shutdown. Add focused security/runtime tests for any changed request validation.
