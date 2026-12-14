// @vitest-environment jsdom
import {
  SettingPagePaletteCategory,
  van,
  type CommandItem,
  type CommandPaletteState,
  type RootSettingPage,
  type SettingsEntry,
  type stateMapping,
} from "@touchgrass/framework";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToolsAPI } from "../../core/ToolsAPI";
import type TouchGrassBibleApp from "../../main";
import { AICategoryID } from "../categoryIDs";
import AIPlugin, { AISettingsID } from "./AI";
import { AIChatViewID } from "./AIChatView";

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
  const toPlain = (value: unknown): unknown => {
    if (!value || typeof value !== "object") return value;
    if ("val" in (value as Record<string, unknown>)) {
      return toPlain((value as { val: unknown }).val);
    }
    if (Array.isArray(value)) return value.map(item => toPlain(item));
    const plain: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      plain[key] = toPlain(nested);
    }
    return plain;
  };
  const saveConfigObject = vi.fn().mockResolvedValue(undefined);
  const registerPalette = vi.fn((registration: AICommandPaletteRegistration) => registration.id);
  const confirm = vi.fn().mockResolvedValue(false);
  const rootSettingPages = van.state<RootSettingPage[]>([]);
  const settingsUI = {
    pages: rootSettingPages,
    registerPage: vi.fn((page: RootSettingPage) => {
      rootSettingPages.val = [...rootSettingPages.val, page];
      return page.id ?? "ai";
    }),
    unregisterPage: vi.fn((id: string) => {
      rootSettingPages.val = rootSettingPages.val.filter(page => page.id !== id);
      return true;
    }),
    openPage: vi.fn(),
  };
  const app = {
    files: {
      loadConfigObject: vi.fn().mockResolvedValue({}),
      saveConfigObject,
      reactiveThrottleSaveObject: vi.fn((name: string, source: Record<string, unknown>) => {
        van.derive(() => {
          void saveConfigObject(name, toPlain(source));
        });
      }),
    },
    commandPalette: {
      registerPalette,
      unregisterPalette: vi.fn(),
      confirm,
      prompt: vi.fn().mockResolvedValue(null),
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
    settingsUI,
    rootSettingPages,
    verseState: { val: null },
    translationState: { val: "KJV" },
  } as unknown as TouchGrassBibleApp;

  return { app, registerPalette, confirm, rootSettingPages, settingsUI };
}

function pageItems(page: RootSettingPage): SettingsEntry[] {
  return "val" in page.items ? page.items.val : page.items;
}

function setting(items: SettingsEntry[], label: string) {
  const entry = items.find(item => item.kind === "setting" && item.label === label);
  if (!entry || entry.kind !== "setting" || entry.type === "button") {
    throw new Error(`Missing editable setting: ${label}`);
  }
  return entry;
}

const aiManifest = {
  id: "ai",
  name: "AI",
  description: "AI study plugin",
  version: "1.0",
};

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue({ data: [] }),
    } as unknown as Response),
  );
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe("AI settings page", () => {
  it("registers reactive controls and persists provider and tool settings", async () => {
    const { app, rootSettingPages, confirm } = makeAIApp();
    const plugin = new AIPlugin(app, aiManifest);
    await plugin.onload();

    const page = rootSettingPages.val.find(candidate => candidate.label === "Assistant");
    expect(page).toBeDefined();
    const items = pageItems(page!);
    const apiKey = setting(items, "Assistant Access Key");
    const endpoint = setting(items, "Service Address");
    const model = setting(items, "Assistant Model");
    const maxTokens = setting(items, "Response Length Limit");
    const maxToolRounds = setting(items, "Response Cycles");
    const trustAll = setting(items, "Allow Actions Without Asking");
    expect(apiKey.type).toBe("string");
    expect(endpoint.type).toBe("string");
    expect(endpoint.description).toContain("complete web link");
    expect(endpoint.description).toContain("part after the site name");
    expect(model.type).toBe("select");
    expect(maxTokens.type).toBe("number");
    expect(maxToolRounds.type).toBe("number");
    expect(maxToolRounds.description).toContain("batches of requested actions");
    expect(model.type === "select" && model.options.some(option => option.value === "gpt-6-luna")).toBe(true);
    expect(trustAll.type).toBe("boolean");
    expect(trustAll.description).toContain("every built-in");
    expect(trustAll.description).toContain("add-on option");
    expect(items.some(item => item.kind === "action" && item.label === "Choose Allowed Actions")).toBe(true);

    const settingsCategory = new SettingPagePaletteCategory(makeState(), van.state(page!));
    const renderControl = (entry: SettingsEntry) =>
      settingsCategory.renderItem(entry).extras as HTMLInputElement;
    const apiKeyControl = renderControl(apiKey);
    const endpointControl = renderControl(endpoint);
    const modelControl = settingsCategory.renderItem(model).extras as HTMLSelectElement;
    const maxTokensControl = renderControl(maxTokens);
    const maxToolRoundsControl = renderControl(maxToolRounds);
    const trustAllControl = renderControl(trustAll);
    apiKeyControl.value = "fixture-api-key";
    apiKeyControl.dispatchEvent(new Event("change", { bubbles: true }));
    endpointControl.value = "http://localhost:1234/v1/chat/completions";
    endpointControl.dispatchEvent(new Event("change", { bubbles: true }));
    modelControl.value = "gpt-6-luna";
    modelControl.dispatchEvent(new Event("change", { bubbles: true }));
    maxTokensControl.value = "4096";
    maxTokensControl.dispatchEvent(new Event("change", { bubbles: true }));
    maxToolRoundsControl.value = "8";
    maxToolRoundsControl.dispatchEvent(new Event("change", { bubbles: true }));
    trustAllControl.click();

    await vi.waitFor(() => {
      expect(app.files.saveConfigObject).toHaveBeenCalledWith(
        "ai",
        expect.objectContaining({
          aiApiKey: "fixture-api-key",
          aiEndpoint: "http://localhost:1234/v1/chat/completions",
          aiModel: "gpt-6-luna",
          aiMaxTokens: 4096,
          aiMaxToolRounds: 8,
          aiTrustAllTools: true,
        }),
      );
    });
    expect(plugin.settings.aiModel.val).toBe("gpt-6-luna");
    expect(plugin.settings.aiMaxTokens.val).toBe(4096);
    expect(plugin.settings.aiMaxToolRounds.val).toBe(8);
    expect(plugin.chat.maxToolRounds).toBe(8);
    expect(plugin.chat.apiKey).toBe("fixture-api-key");
    expect(plugin.chat.endpoint).toBe("http://localhost:1234/v1/chat/completions");
    maxTokensControl.value = "0";
    maxTokensControl.dispatchEvent(new Event("change", { bubbles: true }));
    maxToolRoundsControl.value = "0";
    maxToolRoundsControl.dispatchEvent(new Event("change", { bubbles: true }));
    await vi.waitFor(() => {
      expect(plugin.getMaxCompletionTokens()).toBeUndefined();
      expect(plugin.chat.maxToolRounds).toBe(Number.POSITIVE_INFINITY);
    });
    await vi.waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    expect(vi.mocked(globalThis.fetch).mock.calls[0][0]).toBe("http://localhost:1234/v1/messages/models");

    const actionSummary = 'Selecting passages for "What does the text say?" from 3 options';
    const authorizeToolCall = (
      plugin as unknown as {
        authorizeToolCall: (name: string, displayName: string, activityText: string) => Promise<boolean>;
      }
    ).authorizeToolCall.bind(plugin);
    await expect(
      authorizeToolCall("ai:sift_verses_with_llm", "Select Relevant Passages", actionSummary),
    ).resolves.toBe(true);
    expect(confirm).not.toHaveBeenCalled();

    trustAllControl.click();
    await vi.waitFor(() => expect(plugin.settings.aiTrustAllTools.val).toBe(false));
    await expect(
      authorizeToolCall("ai:sift_verses_with_llm", "Select Relevant Passages", actionSummary),
    ).resolves.toBe(false);
    expect(confirm).toHaveBeenCalledOnce();
    expect(confirm.mock.calls[0][0]).toContain("Select Relevant Passages");
    expect(confirm.mock.calls[0][0]).toContain(actionSummary);

    vi.mocked(app.commandPalette.prompt).mockResolvedValueOnce("1");
    const manageTrustedTools = items.find(
      item => item.kind === "action" && item.label === "Choose Allowed Actions",
    );
    if (manageTrustedTools?.kind === "action") manageTrustedTools.click();
    await vi.waitFor(() => expect(plugin.settings.aiTrustedTools.val).toEqual(["ai:sift_verses_with_llm"]));
    expect(app.commandPalette.prompt).toHaveBeenCalledWith(
      expect.stringContaining("Select Relevant Passages"),
    );
    expect(app.commandPalette.prompt).toHaveBeenCalledWith(
      expect.not.stringContaining("sift_verses_with_llm"),
    );
    await expect(
      authorizeToolCall("ai:sift_verses_with_llm", "Select Relevant Passages", actionSummary),
    ).resolves.toBe(true);
    expect(confirm).toHaveBeenCalledOnce();

    vi.mocked(app.commandPalette.prompt).mockResolvedValueOnce(null);
    if (manageTrustedTools?.kind === "action") manageTrustedTools.click();
    await vi.waitFor(() => expect(app.commandPalette.prompt).toHaveBeenCalledTimes(2));
    expect(vi.mocked(app.commandPalette.prompt).mock.calls[1][0]).toContain(
      "Select Relevant Passages (Currently Allowed)",
    );
  });

  it("keeps an existing custom model selectable and accepts a new custom model", async () => {
    const { app, rootSettingPages } = makeAIApp();
    vi.mocked(app.files.loadConfigObject).mockResolvedValueOnce({ aiModel: "local-instruct-model" });
    vi.mocked(app.commandPalette.prompt).mockResolvedValueOnce("provider-specific-model");
    const plugin = new AIPlugin(app, aiManifest);
    await plugin.onload();

    const page = rootSettingPages.val.find(candidate => candidate.label === "Assistant");
    expect(page).toBeDefined();
    const items = pageItems(page!);
    const model = setting(items, "Assistant Model");
    expect(model.type).toBe("select");
    expect(
      model.type === "select" && model.options.some(option => option.value === "local-instruct-model"),
    ).toBe(true);

    const customModelAction = items.find(
      item => item.kind === "action" && item.label === "Enter Another Model",
    );
    if (customModelAction?.kind === "action") customModelAction.click();
    await vi.waitFor(() => expect(plugin.settings.aiModel.val).toBe("provider-specific-model"));
    const updatedModel = setting(pageItems(page!), "Assistant Model");
    expect(
      updatedModel.type === "select" &&
        updatedModel.options.some(option => option.value === "provider-specific-model"),
    ).toBe(true);
  });

  it("loads available model options from the configured messages/models endpoint", async () => {
    const { app, rootSettingPages } = makeAIApp();
    vi.mocked(app.files.loadConfigObject).mockResolvedValueOnce({
      aiApiKey: "test-api-key",
      aiEndpoint: "https://models.example/base/v1/chat/completions",
      aiModel: "existing-custom-model",
    });
    const fetchMock = vi.mocked(globalThis.fetch);
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue({
        data: [{ id: "provider-model", name: "Provider Model" }],
      }),
    } as unknown as Response);

    const plugin = new AIPlugin(app, aiManifest);
    await plugin.onload();
    const page = rootSettingPages.val.find(candidate => candidate.label === "Assistant");
    expect(page).toBeDefined();

    await vi.waitFor(() => {
      const model = setting(pageItems(page!), "Assistant Model");
      expect(model.type === "select" && model.options.some(option => option.value === "provider-model")).toBe(
        true,
      );
    });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0][0]).toBe("https://models.example/base/v1/messages/models");
    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: "Bearer test-api-key",
      },
    });
    const model = setting(pageItems(page!), "Assistant Model");
    expect(
      model.type === "select" && model.options.some(option => option.value === "existing-custom-model"),
    ).toBe(true);
  });

  it("uses OpenAI's documented model-list route for api.openai.com", async () => {
    const { app } = makeAIApp();
    vi.mocked(app.files.loadConfigObject).mockResolvedValueOnce({ aiApiKey: "test-api-key" });
    const plugin = new AIPlugin(app, aiManifest);

    await plugin.onload();
    await vi.waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());

    expect(vi.mocked(globalThis.fetch).mock.calls[0][0]).toBe("https://api.openai.com/v1/models");
  });

  it("surfaces model-list HTTP errors without exposing the API key", async () => {
    const { app, rootSettingPages } = makeAIApp();
    const apiKey = "test-secret-key";
    vi.mocked(app.files.loadConfigObject).mockResolvedValueOnce({ aiApiKey: apiKey });
    vi.mocked(globalThis.fetch).mockResolvedValueOnce({
      ok: false,
      status: 403,
      json: vi.fn(),
    } as unknown as Response);

    const plugin = new AIPlugin(app, aiManifest);
    await plugin.onload();
    const page = rootSettingPages.val.find(candidate => candidate.label === "Assistant");
    expect(page).toBeDefined();

    await vi.waitFor(() => {
      const refresh = pageItems(page!).find(
        item => item.kind === "action" && item.label === "Refresh Available Models",
      );
      expect(refresh?.description).toContain("Could not load choices");
      expect(refresh?.description).not.toContain(apiKey);
    });
  });

  it("reports an invalid endpoint and leaves the last valid configuration intact", async () => {
    const { app, rootSettingPages } = makeAIApp();
    const plugin = new AIPlugin(app, aiManifest);
    await plugin.onload();

    const page = rootSettingPages.val.find(candidate => candidate.label === "Assistant");
    expect(page).toBeDefined();
    const items = pageItems(page!);
    setting(items, "Service Address").value.val = "javascript:alert(1)";

    await vi.waitFor(() => {
      expect(
        pageItems(page!).some(
          item => item.kind === "action" && item.label === "Assistant Settings Need Attention",
        ),
      ).toBe(true);
    });
    expect(plugin.settings.aiEndpoint.val).toBe("https://api.openai.com/v1/chat/completions");
    expect(app.files.saveConfigObject).toHaveBeenLastCalledWith(
      "ai",
      expect.objectContaining({ aiEndpoint: "https://api.openai.com/v1/chat/completions" }),
    );
  });

  it("provides an AI palette shortcut to the registered settings page", async () => {
    const { app, registerPalette } = makeAIApp();
    const plugin = new AIPlugin(app, aiManifest);
    await plugin.onload();

    const registration = registerPalette.mock.calls
      .map(([value]) => value)
      .find(value => value.id === AICategoryID);
    expect(registration).toBeDefined();
    const state = makeState();
    const palette = registration!.cfn({ id: AICategoryID, state });
    const openSettings = palette.extras.val.find(item => item.title === "Assistant Settings");
    expect(openSettings).toBeDefined();
    openSettings?.click?.();
    expect(app.settingsUI.openPage).toHaveBeenCalledWith(AISettingsID);
    expect(palette.extras.val.some(item => item.title === "Set AI model")).toBe(false);
  });

  it("adds persisted, bounded controls for embedding search", async () => {
    const { app, rootSettingPages } = makeAIApp();
    vi.mocked(app.files.loadConfigObject).mockResolvedValueOnce({
      aiEmbeddingSearchDimensions: 5000,
      aiEmbeddingSearchMaxResults: 60,
      aiEmbeddingSearchMinMatchPercent: -10,
    });
    vi.mocked(globalThis.fetch).mockResolvedValueOnce({
      ok: true,
      json: vi.fn().mockResolvedValue({
        databases: [
          {
            provider: "openai",
            model: "text-embedding-3-small",
            metaUrl: "/assets/openai.meta.json",
            binUrl: "/assets/openai.bin",
          },
        ],
      }),
    } as unknown as Response);
    const plugin = new AIPlugin(app, aiManifest);
    await plugin.onload();

    const rootPage = rootSettingPages.val.find(candidate => candidate.label === "Assistant");
    expect(rootPage).toBeDefined();
    const embeddingPage = pageItems(rootPage!).find(
      item => item.kind === "page" && item.label === "Embedding Search",
    );
    expect(embeddingPage?.kind).toBe("page");
    if (!embeddingPage || embeddingPage.kind !== "page") throw new Error("Missing embedding search settings");

    const embeddingItems = pageItems(embeddingPage);
    const embeddingModel = setting(embeddingItems, "Embedding Model");
    const dimensions = setting(embeddingItems, "Embedding Dimensions");
    const maxResults = setting(embeddingItems, "Maximum Passages");
    const minMatch = setting(embeddingItems, "Minimum Match Strength");
    expect(embeddingModel.type).toBe("select");
    expect(dimensions.type).toBe("number");
    expect(
      embeddingModel.type === "select" && embeddingModel.options.some(option => option.value === "auto"),
    ).toBe(true);
    expect(maxResults.type).toBe("number");
    expect(minMatch.type).toBe("range");
    expect(minMatch.type === "range" && [minMatch.min, minMatch.max]).toEqual([0, 100]);
    expect(plugin.settings.aiEmbeddingSearchDimensions.val).toBe(4096);
    expect(plugin.settings.aiEmbeddingSearchMaxResults.val).toBe(50);
    expect(plugin.settings.aiEmbeddingSearchMinMatchPercent.val).toBe(0);

    const settingsCategory = new SettingPagePaletteCategory(makeState(), van.state(rootPage!));
    const refreshModels = embeddingItems.find(
      item => item.kind === "action" && item.label === "Refresh Indexed Embedding Models",
    );
    if (refreshModels?.kind === "action") refreshModels.click();
    await vi.waitFor(() => {
      const updatedModel = setting(pageItems(embeddingPage), "Embedding Model");
      expect(
        updatedModel.type === "select" &&
          updatedModel.options.some(option => option.value === "openai:text-embedding-3-small"),
      ).toBe(true);
    });

    settingsCategory.renderItem(embeddingPage).click?.();
    const updatedEmbeddingModel = setting(pageItems(embeddingPage), "Embedding Model");
    const embeddingModelControl = settingsCategory.renderItem(updatedEmbeddingModel)
      .extras as HTMLSelectElement;
    const dimensionsControl = settingsCategory.renderItem(dimensions).extras as HTMLInputElement;
    const maxResultsControl = settingsCategory.renderItem(maxResults).extras as HTMLInputElement;
    const minMatchControl = settingsCategory.renderItem(minMatch).extras as HTMLInputElement;
    embeddingModelControl.value = "openai:text-embedding-3-small";
    embeddingModelControl.dispatchEvent(new Event("change", { bubbles: true }));
    dimensionsControl.value = "384";
    dimensionsControl.dispatchEvent(new Event("change", { bubbles: true }));
    maxResultsControl.value = "16";
    maxResultsControl.dispatchEvent(new Event("change", { bubbles: true }));
    minMatchControl.value = "35";
    minMatchControl.dispatchEvent(new Event("change", { bubbles: true }));

    await vi.waitFor(() => {
      expect(plugin.settings.aiEmbeddingSearchDimensions.val).toBe(384);
      expect(plugin.settings.aiEmbeddingSearchMaxResults.val).toBe(16);
      expect(plugin.settings.aiEmbeddingSearchMinMatchPercent.val).toBe(35);
      expect(plugin.settings.aiEmbeddingSearchModel.val).toBe("openai:text-embedding-3-small");
      expect(app.files.saveConfigObject).toHaveBeenCalledWith(
        "ai",
        expect.objectContaining({
          aiEmbeddingSearchMaxResults: 16,
          aiEmbeddingSearchMinMatchPercent: 35,
          aiEmbeddingSearchModel: "openai:text-embedding-3-small",
          aiEmbeddingSearchDimensions: 384,
        }),
      );
    });
  });

  it("does not register or expose the retired AI study view", async () => {
    const { app, registerPalette } = makeAIApp();
    const plugin = new AIPlugin(app, aiManifest);
    await plugin.onload();

    const registeredViews = vi.mocked(app.workspace.layout.registerView);
    expect(registeredViews.mock.calls.map(([id]) => id)).toEqual([AIChatViewID]);

    const registration = registerPalette.mock.calls
      .map(([value]) => value)
      .find(value => value.id === AICategoryID);
    expect(registration).toBeDefined();
    const palette = registration!.cfn({ id: AICategoryID, state: makeState() });
    expect(palette.extras.val.some(item => item.title === "Create Study Notes")).toBe(false);
    expect(palette.extras.val.some(item => item.title === "Open Study Chat")).toBe(true);
  });
});
