import type { PluginMetadata } from "@touchgrass/framework";
import { describe, expect, it, vi } from "vitest";
import type TouchGrassBibleApp from "../main";
import Plugin, { InternalPlugins } from "./Plugin";

function makeApp() {
  return {
    files: {
      loadConfigObject: vi.fn().mockResolvedValue({}),
      saveConfigObject: vi.fn().mockResolvedValue(undefined),
    },
    console: {
      error: vi.fn(),
      log: vi.fn(),
      warn: vi.fn(),
    },
  } as unknown as TouchGrassBibleApp;
}

const manifest = (id: string): PluginMetadata => ({
  id,
  name: id,
  description: "",
  version: "1.0.0",
});

describe("InternalPlugins startup isolation", () => {
  it("keeps healthy plugins loaded when one sibling fails to start", async () => {
    const app = makeApp();
    const startupFailure = new Error("intermittent plugin startup failure");
    let healthyStartupCount = 0;

    class FailingPlugin extends Plugin {
      async onload(): Promise<void> {
        throw startupFailure;
      }
    }

    class HealthyPlugin extends Plugin {
      async onload(): Promise<void> {
        healthyStartupCount += 1;
      }
    }

    const manager = new InternalPlugins(app);
    manager.addPlugins(
      { pluginClass: FailingPlugin, manifest: manifest("failing") },
      { pluginClass: HealthyPlugin, manifest: manifest("healthy") },
    );

    await expect(manager.load()).resolves.toBe(manager);
    expect(manager.loaded.val).toBe(true);
    expect(manager.isEnabled("healthy")).toBe(true);
    expect(manager.isEnabled("failing")).toBe(false);
    expect(manager.plugins.get("healthy")?.loaded.val).toBe(true);
    expect(manager.plugins.get("failing")?.loaded.val).toBe(false);
    expect(healthyStartupCount).toBe(1);
    expect(app.console.error).toHaveBeenCalledWith(
      expect.stringContaining('Internal plugin "failing" (failing) failed to load'),
      startupFailure,
    );

    await manager.load();
    expect(healthyStartupCount).toBe(1);
  });
});
