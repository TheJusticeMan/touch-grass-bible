# External plugins

External plugins are single-file JavaScript modules with full access to the Touch Grass Bible host and runtime. They are **trusted arbitrary code, not sandboxed**. Install only code you have reviewed and trust.

## Module contract

Export a manifest and a default class extending the host `Plugin` base:

```js
import { Plugin } from "@touch-grass-bible";

export const manifest = {
  id: "example-plugin",
  name: "Example Plugin",
  description: "A minimal external plugin.",
  version: "1.0.0",
};

export default class ExamplePlugin extends Plugin {
  async onload() {
    this.app.console.log(`${this.manifest.name} loaded`);
    this.registerUnload(() => {
      // Synchronous cleanup for listeners/registrations owned by this plugin.
    });
  }

  async onunload() {
    // Await asynchronous shutdown here (for example, stopping a service).
  }
}
```

Required manifest fields are string `id`, `name`, `description`, and `version`; `requiredPlatform` is optional. The host module ID is `@touch-grass-bible`. Its current API includes `Plugin`, `Component`, `VerseRef`, `BrowserConsole`, `View`, `DEFAULT_SETTINGS`, and `DEFAULT_CATEGORY_ORDER`, as verified in `src/core/ExternalHostApi.ts`. Treat the host API as versioned by the `HOST_API_VERSION` constant there.

Use plugin helpers such as `registerPalette`, `registerView`, and `addVerseAction` so the host unregisters them on unload. `registerUnload()` callbacks are synchronous; do asynchronous shutdown in `onunload()`. Make setup/cleanup safe across repeated lifecycle cycles and roll back partial startup if it fails.

The runtime also resolves the legacy module ID `src/core/Plugin` for compatibility. It rewrites static import/export specifiers only; put each static import/export statement on its own line so the host resolver can recognize it. Comments and string literals are not rewritten. Third-party bare imports are not bundled by the host; bundle required dependencies into the single plugin file rather than assuming packages are available at runtime.

## Enable and install

- External plugins are included only when `ENABLE_EXTERNAL_PLUGINS=true` at build time. `npm run build:bundle:electron` already sets this flag. For a Capacitor-targeted bundle use `ENABLE_EXTERNAL_PLUGINS=true npm run build:bundle:capacitor`.
- The target must support ES module Blob URLs and the required content-security policy. The Electron build is the intended host for the bundled MCP example.
- In the app, use **Settings -> Install plugin** and select a `.js` file. The installer saves it under an app-generated filename (`plugin-<timestamp>.js`); use **Manage plugins** to view installed files and uninstall them.
- Plugin source/index data is stored under `plugins/` in the app's file storage. Filenames are constrained; path separators and traversal are rejected. A failed plugin is reported without preventing other indexed plugins from loading, and failed startup should not leave an active registration.

## Platform restrictions

A plugin can declare an allowed target in a source marker and matching manifest field:

```js
// @touch-grass-bible-required-platform: electron
export const manifest = {
  id: "electron-only-example",
  name: "Electron-only Example",
  description: "Runs only in Electron.",
  version: "1.0.0",
  requiredPlatform: "electron",
};
```

The source validator and manifest validator reject an unsupported/mismatched target. Do not weaken checks during install or load.

## Local MCP server example

`external-plugins/touch-grass-bible-mcp.js` provides a read-only MCP Streamable HTTP server through the Electron bridge. Run `npm run build:electron`, then install that file through **Settings -> Install plugin** in Electron. The plugin refuses non-Electron targets.

The server exposes these read-only tools backed by bundled study data:

- `bible_list_translations`
- `bible_get_verse`
- `bible_get_chapter`
- `bible_get_passage`
- `bible_compare_translations`
- `bible_get_cross_references`
- `bible_search_topics`
- `bible_get_topic`
- `bible_search`

Use **Copy Touch Grass Bible MCP connection** to copy connection details. The server binds only to `127.0.0.1` (default port `39271`, route `/mcp`), requires a persistent random bearer token, restricts origins/host headers, bounds request sizes and sessions, and stops when the plugin unloads. Do not publish or log its token. Confirm a translation's license before forwarding verse text to a hosted model.

The in-app `ToolsAPI` is a separate registry from the MCP transport. Tool execution validates arguments; consult `src/core/ToolsAPI.ts` and AI/plugin tests before changing it.
