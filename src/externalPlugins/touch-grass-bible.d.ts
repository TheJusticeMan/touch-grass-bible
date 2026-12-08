declare module "@touch-grass-bible" {
  export {
    BrowserConsole,
    CommandPaletteViewState as CommandPaletteState,
    DEFAULT_CATEGORY_ORDER,
    View,
  } from "@touchgrass/framework";
  export { DEFAULT_SETTINGS } from "src/config/TGAppSettings";
  export { HOST_API_VERSION, HOST_MODULE_ID, type ExternalHostApi } from "src/core/ExternalHostApi";
  export { Component, default as Plugin, default } from "src/core/Plugin";
  export type { IconActionItem, PluginMetadata } from "src/core/Plugin";
  export { VerseRef } from "src/models/VerseRef";
}
