import type { PlatformTarget } from "@touchgrass/framework";
import { eExternalPlugins } from "@touchgrass/framework";
import TouchGrassBibleApp from "../main";
import { HOST_MODULE_ID, createExternalHostApi } from "./ExternalHostApi";
import Plugin, { type PluginMetadata } from "./Plugin";

const PLATFORM_TARGETS: PlatformTarget[] = ["web", "electron", "capacitor"];
const REQUIRED_PLATFORM_MARKER = /^\s*\/\/\s*@touch-grass-bible-required-platform:\s*(\S+)\s*$/im;

function requiredPlatformFromSource(source: string): PlatformTarget | undefined {
  const marker = source.match(REQUIRED_PLATFORM_MARKER);
  if (!marker) return undefined;

  const platform = marker[1].toLowerCase();
  if (!PLATFORM_TARGETS.includes(platform as PlatformTarget)) {
    throw new Error(`Unsupported required platform in plugin source: ${marker[1]}`);
  }
  return platform as PlatformTarget;
}

/**
 * External plugin registry and lifecycle coordinator.
 *
 * `ExternalPlugins` manages user-installed third-party plugins stored as
 * plain JavaScript files on the device. It handles installation, persistence,
 * loading from disk, and dynamic evaluation of trusted plugin source.
 *
 * @remarks
 * This class is only instantiated when `__ENABLE_EXTERNAL_PLUGINS__` is
 * `true` at build time. Plugins are loaded using an ES module
 * contract: `export const manifest` and `export default` plugin class.
 *
 * @example
 * ```ts
 * const ext = new ExternalPlugins(app);
 * await ext.load();
 * await ext.loadAll();
 * ```
 */
export class ExternalPlugins extends eExternalPlugins<TouchGrassBibleApp, PluginMetadata, Plugin> {
  constructor(host: TouchGrassBibleApp) {
    super({
      host,
      pluginBaseClass: Plugin,
      isManifest: value => ExternalPlugins.isPluginMetadata(value, host.platformBridge?.target),
      validatePluginSource: (source, filename) => {
        const requiredPlatform = requiredPlatformFromSource(source);
        const currentPlatform = host.platformBridge?.target;
        if (requiredPlatform && currentPlatform !== requiredPlatform) {
          const supportedName = requiredPlatform === "electron" ? "Electron" : requiredPlatform;
          throw new Error(
            `Plugin "${filename}" can only be installed on ${supportedName}; current target is ${currentPlatform ?? "unknown"}.`,
          );
        }
      },
      additionalModules: [
        {
          id: HOST_MODULE_ID,
          exports: (currentHost: TouchGrassBibleApp) => createExternalHostApi(currentHost),
        },
      ],
    });
  }

  private static isPluginMetadata(value: unknown, currentPlatform?: PlatformTarget): value is PluginMetadata {
    if (!value || typeof value !== "object") {
      return false;
    }

    const candidate = value as Partial<PluginMetadata>;
    const requiredPlatform = candidate.requiredPlatform;
    if (
      requiredPlatform !== undefined &&
      (!PLATFORM_TARGETS.includes(requiredPlatform) || currentPlatform !== requiredPlatform)
    ) {
      return false;
    }

    return (
      typeof candidate.id === "string" &&
      typeof candidate.name === "string" &&
      typeof candidate.description === "string" &&
      typeof candidate.version === "string"
    );
  }
}
