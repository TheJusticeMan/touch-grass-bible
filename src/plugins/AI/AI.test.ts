// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { van, type CommandItem, type CommandPaletteState, type stateMapping } from "@touchgrass/framework";
import { ToolsAPI } from "../../core/ToolsAPI";
import type TouchGrassBibleApp from "../../main";
import { AICategoryID } from "../categoryIDs";
import AIPlugin from "./AI";

type AICommandPaletteRegistration = {
  id: string;
  cfn: (args: { id: string; state: stateMapping<CommandPaletteState> }) => {
    extras: { val: CommandItem[] };
  };
};

function makeState(): stateMapping<CommandPaletteState> {
  return {
    expanded: van.state(true),
    query: van.state(""),
    topCategory: van.state(AICategoryID),
    maxItems: van.state(15),
  };
}

function makeAIApp() {
  const registerPalette = vi.fn((registration: AICommandPaletteRegistration) => registration.id);
  const confirm = vi.fn().mockResolvedValue(false);
  const app = {
    files: {
      loadConfigObject: vi.fn().mockResolvedValue({}),
      saveConfigObject: vi.fn().mockResolvedValue(undefined),
    },
    commandPalette: {
      registerPalette,
      unregisterPalette: vi.fn(),
      confirm,
      prompt: vi.fn(),
    },
    addVerseAction: vi.fn(),
    removeVerseAction: vi.fn(),
    workspace: {
      layout: {
        findOrCreateViewById: vi.fn(),
        registerView: vi.fn(),
        unregisterView: vi.fn(),
      },
    },
    console: { log: vi.fn(), warn: vi.fn(), error: vi.fn() },
    plugins: { plugins: new Map() },
    toolsAPI: new ToolsAPI(),
    verseState: { val: null },
    translationState: { val: "KJV" },
  } as unknown as TouchGrassBibleApp;

  return { app, registerPalette, confirm };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("AI tool trust toggle", () => {
  it("toggles automatic approval for every registered tool from the AI palette", async () => {
    const { app, registerPalette, confirm } = makeAIApp();
    const plugin = new AIPlugin(app, {
      id: "ai",
      name: "AI",
      description: "AI study plugin",
      version: "1.0",
    });
    await plugin.onload();

    const registration = registerPalette.mock.calls
      .map(([value]) => value)
      .find(value => value.id === AICategoryID);
    expect(registration).toBeDefined();
    const palette = registration!.cfn({ id: AICategoryID, state: makeState() });
    const findToggle = () => {
      const item = palette.extras.val.find(candidate => candidate.title === "Trust all registered AI tools");
      expect(item).toBeDefined();
      expect(item!.description).toContain("approval");
      return item!.extras as HTMLInputElement;
    };

    const toggle = findToggle();
    expect(toggle.type).toBe("checkbox");
    expect(toggle.getAttribute("role")).toBe("switch");
    expect(toggle.getAttribute("aria-label")).toBe("Trust all registered AI tools");
    expect(toggle.checked).toBe(false);

    toggle.click();
    await vi.waitFor(() => expect(plugin.settings.aiTrustAllTools).toBe(true));
    expect(app.files.saveConfigObject).toHaveBeenCalledWith(
      "ai",
      expect.objectContaining({ aiTrustAllTools: true }),
    );
    expect(
      palette.extras.val.find(candidate => candidate.title === "Trust all registered AI tools")?.description,
    ).toContain("without per-call approval");

    const authorizeToolCall = (
      plugin as unknown as {
        authorizeToolCall: (name: string, args: Record<string, unknown>) => Promise<boolean>;
      }
    ).authorizeToolCall.bind(plugin);
    await expect(authorizeToolCall("some_registered_tool", {})).resolves.toBe(true);
    expect(confirm).not.toHaveBeenCalled();

    findToggle().click();
    await vi.waitFor(() => expect(plugin.settings.aiTrustAllTools).toBe(false));
    expect(
      palette.extras.val.find(candidate => candidate.title === "Trust all registered AI tools")?.description,
    ).toContain("need individual approval");
    await expect(authorizeToolCall("some_registered_tool", {})).resolves.toBe(false);
    expect(confirm).toHaveBeenCalledOnce();
  });
});
