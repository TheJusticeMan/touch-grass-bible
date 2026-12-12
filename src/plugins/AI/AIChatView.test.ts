// @vitest-environment jsdom
import van from "vanjs-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import type AIPlugin from "./AI";
import { AISettingsID } from "./AI";
import type { ChatRequestOptions, ChatResponse, StreamCallback } from "./AIChat";
import { AIChatView } from "./AIChatView";

if (typeof globalThis.ResizeObserver === "undefined") {
  class TestResizeObserver implements ResizeObserver {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }

  Object.defineProperty(globalThis, "ResizeObserver", {
    configurable: true,
    value: TestResizeObserver,
  });
}

if (typeof Range !== "undefined" && typeof Range.prototype.getClientRects !== "function") {
  Object.defineProperty(Range.prototype, "getClientRects", {
    configurable: true,
    value: () => [] as unknown as DOMRectList,
  });
}

function makeChatPlugin(
  request: (options: ChatRequestOptions, onDelta?: StreamCallback) => Promise<ChatResponse>,
) {
  const aiMaxTokens = van.state(2000);
  return {
    settings: {
      aiApiKey: van.state("test-key"),
      aiEndpoint: van.state("https://example.test/v1/chat/completions"),
      aiModel: van.state("test-model"),
      aiMaxTokens,
      aiTrustedTools: van.state([]),
    },
    getMaxCompletionTokens: () => (aiMaxTokens.val === 0 ? undefined : aiMaxTokens.val),
    chat: {
      apiKey: "",
      endpoint: "",
      request: vi.fn(request),
    },
    app: {
      commandPalette: { open: vi.fn() },
      settingsUI: { openPage: vi.fn() },
      translationState: { val: "KJV" },
      translationManager: { getVerseText: vi.fn(() => "For God so loved the world.") },
      console: { error: vi.fn() },
      verseState: {
        val: {
          toString: () => "JOHN 3:16",
          vTXT: "For God so loved the world.",
        },
      },
    },
  } as unknown as AIPlugin;
}

const mountedViews: AIChatView[] = [];

afterEach(() => {
  mountedViews.splice(0).forEach(view => {
    view.detach();
    view.el.remove();
  });
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("AIChatView", () => {
  it("streams a multi-turn answer into a VanJS message view", async () => {
    const request = vi.fn(async (_options: ChatRequestOptions, onDelta?: StreamCallback) => {
      onDelta?.({ content: "Read John 3:16 in its context first." });
      return { role: "assistant" as const, content: "Read John 3:16 in its context first." };
    });
    const plugin = makeChatPlugin(request);
    const view = new AIChatView(plugin);
    mountedViews.push(view);
    document.body.append(view.el);

    const input = view.el.querySelector<HTMLElement>(".ai-chat-input .cm-content");
    const form = view.el.querySelector<HTMLFormElement>(".ai-chat-composer");
    expect(view.el.querySelector(".ai-chat-empty")).not.toBeNull();
    expect(input).not.toBeNull();
    expect(form).not.toBeNull();
    view.draft.val = "What does John 3:16 say in context?";
    await vi.waitFor(() => expect(input!.textContent).toContain("What does John 3:16 say in context?"));

    input!.focus();
    const enter = new KeyboardEvent("keydown", {
      key: "Enter",
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    input!.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);

    await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(view.isSending.val).toBe(false));

    const options = request.mock.calls[0][0];
    expect(options.max_completion_tokens).toBe(2000);
    expect(options.messages[0]).toMatchObject({ role: "system" });
    expect(options.messages.at(-1)).toEqual({ role: "user", content: "What does John 3:16 say in context?" });
    await vi.waitFor(() => expect(view.messages.val[1].content).toContain("Read John 3:16"));
    await vi.waitFor(() => expect(view.el.querySelector(".ai-chat-message.is-assistant")).not.toBeNull());
    expect(view.el.querySelector(".ai-chat-message.is-assistant")?.textContent).toContain(
      "Read John 3:16 in its context first.",
    );
    expect(view.el.querySelectorAll(".ai-chat-message-content .cm-markdown-editor")).toHaveLength(2);
    expect(
      view.el.querySelectorAll(".ai-chat-message-content .cm-content[contenteditable='false']"),
    ).toHaveLength(2);
    expect(view.status.val).toBe("Ready");
  });

  it("opens useful actions from user messages, including copy, select, and reuse", async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    const request = vi
      .fn<(options: ChatRequestOptions) => Promise<ChatResponse>>()
      .mockResolvedValue({ role: "assistant", content: "A repeated answer." });
    const view = new AIChatView(makeChatPlugin(request));
    mountedViews.push(view);
    document.body.append(view.el);
    view.messages.val = [
      { role: "user", content: "Explain **grace**." },
      { role: "assistant", content: "Grace is a gift." },
    ];
    await vi.waitFor(() => expect(view.el.querySelector(".ai-chat-message.is-user")).not.toBeNull());

    const bubble = view.el.querySelector<HTMLElement>(".ai-chat-message.is-user")!;
    bubble.click();
    const menuLabels = () =>
      Array.from(document.body.querySelectorAll<HTMLElement>(".context-menu .menu-item .menu-title")).map(
        item => item.textContent,
      );
    expect(menuLabels()).toEqual([
      "Copy Message Text",
      "Copy Original Text",
      "Select Message",
      "Use as Your Question",
      "Resend Message",
    ]);
    document.body.querySelector<HTMLElement>(".context-menu .menu-item")!.click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith("Explain grace."));

    bubble.click();
    Array.from(document.body.querySelectorAll<HTMLElement>(".context-menu .menu-item"))
      .find(item => item.querySelector(".menu-title")?.textContent === "Copy Original Text")!
      .click();
    await vi.waitFor(() => expect(writeText).toHaveBeenLastCalledWith("Explain **grace**."));

    bubble.click();
    Array.from(document.body.querySelectorAll<HTMLElement>(".context-menu .menu-item"))
      .find(item => item.querySelector(".menu-title")?.textContent === "Select Message")!
      .click();
    expect(window.getSelection()?.toString()).toBe("Explain grace.");

    bubble.click();
    Array.from(document.body.querySelectorAll<HTMLElement>(".context-menu .menu-item"))
      .find(item => item.querySelector(".menu-title")?.textContent === "Use as Your Question")!
      .click();
    expect(view.draft.val).toBe("Explain **grace**.");

    bubble.click();
    Array.from(document.body.querySelectorAll<HTMLElement>(".context-menu .menu-item"))
      .find(item => item.querySelector(".menu-title")?.textContent === "Resend Message")!
      .click();
    await vi.waitFor(() => expect(view.isSending.val).toBe(false));
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0][0].messages.at(-1)).toEqual({
      role: "user",
      content: "Explain **grace**.",
    });
  });

  it("offers regeneration on the latest assistant message", async () => {
    const request = vi
      .fn<(options: ChatRequestOptions) => Promise<ChatResponse>>()
      .mockResolvedValue({ role: "assistant", content: "A clearer answer." });
    const view = new AIChatView(makeChatPlugin(request));
    mountedViews.push(view);
    document.body.append(view.el);
    view.messages.val = [
      { role: "user", content: "What does grace mean?" },
      { role: "assistant", content: "An earlier answer." },
    ];
    await vi.waitFor(() => expect(view.el.querySelector(".ai-chat-message.is-assistant")).not.toBeNull());

    view.el.querySelector<HTMLElement>(".ai-chat-message.is-assistant")!.click();
    const regenerate = Array.from(
      document.body.querySelectorAll<HTMLElement>(".context-menu .menu-item"),
    ).find(item => item.querySelector(".menu-title")?.textContent === "Try Again");
    expect(regenerate).toBeDefined();
    regenerate!.click();

    await vi.waitFor(() => expect(view.isSending.val).toBe(false));
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0][0].messages.at(-1)).toEqual({
      role: "user",
      content: "What does grace mean?",
    });
    expect(view.messages.val.map(message => message.role)).toEqual(["user", "assistant"]);
    expect(view.messages.val.at(-1)?.content).toBe("A clearer answer.");
  });

  it("omits the token limit when configured as zero", async () => {
    const request = vi
      .fn<(options: ChatRequestOptions) => Promise<ChatResponse>>()
      .mockResolvedValue({ role: "assistant", content: "Unlimited" });
    const plugin = makeChatPlugin(request);
    plugin.settings.aiMaxTokens.val = 0;
    const view = new AIChatView(plugin);
    mountedViews.push(view);
    document.body.append(view.el);

    view.draft.val = "Explain a passage";
    view.el
      .querySelector<HTMLFormElement>(".ai-chat-composer")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

    await vi.waitFor(() => expect(view.isSending.val).toBe(false));
    expect(request.mock.calls[0][0].max_completion_tokens).toBeUndefined();
  });

  it("inserts a newline on Enter without sending", async () => {
    const request = vi.fn(async () => ({ role: "assistant" as const, content: "unused" }));
    const view = new AIChatView(makeChatPlugin(request));
    mountedViews.push(view);
    document.body.append(view.el);

    view.draft.val = "First line";
    const input = view.el.querySelector<HTMLElement>(".ai-chat-input .cm-content")!;
    await vi.waitFor(() => expect(input.textContent).toContain("First line"));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));

    await vi.waitFor(() => expect(view.draft.val).toContain("\n"));
    expect(request).not.toHaveBeenCalled();
  });

  it("shows a tool activity label while the model is waiting for a tool", async () => {
    let requestNumber = 0;
    const resolveRequests: ((response: ChatResponse) => void)[] = [];
    const request = vi.fn((options: ChatRequestOptions) => {
      requestNumber += 1;
      if (requestNumber === 1) {
        options.onToolActivity?.("Searching the Bible for love", "bible_search", "Search Scripture");
        options.onToolActivity?.("Reading John 3:16", "bible_get_verse", "Read a Verse");
      } else {
        options.onToolActivity?.(
          "Finding subjects related to love",
          "bible_search_topics",
          "Find Related Subjects",
        );
      }
      return new Promise<ChatResponse>(resolve => {
        resolveRequests.push(resolve);
      });
    });
    const view = new AIChatView(makeChatPlugin(request));
    mountedViews.push(view);
    document.body.append(view.el);

    view.draft.val = "What does Scripture say about love?";
    view.el
      .querySelector<HTMLFormElement>(".ai-chat-composer")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

    await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
    expect(view.status.val).toBe("Working on your answer");
    const getAssistantToolDetails = (): HTMLDetailsElement[] =>
      Array.from(
        view.el.querySelectorAll<HTMLDetailsElement>(".ai-chat-message.is-assistant .ai-chat-tool-details"),
      );
    const toolDetails = getAssistantToolDetails()[0];
    expect(toolDetails.closest(".ai-chat-thread")).not.toBeNull();
    expect(toolDetails.closest(".ai-chat-message.is-assistant")).not.toBeNull();
    expect(toolDetails.hidden).toBe(false);
    expect(toolDetails.open).toBe(false);
    expect(toolDetails.querySelector("summary")?.textContent).toBe("Reading John 3:16");
    expect(view.el.querySelector(".ai-chat-tool-count")?.textContent).toBe("2 actions");
    expect(
      Array.from(toolDetails.querySelectorAll(".ai-chat-tool-entry")).map(entry => entry.textContent),
    ).toEqual(["Search Scripture:Searching the Bible for love", "Read a Verse:Reading John 3:16"]);

    toolDetails.querySelector("summary")!.click();
    await vi.waitFor(() => expect(getAssistantToolDetails()[0]?.open).toBe(true));
    resolveRequests[0]({ role: "assistant", content: "Love is central to the passage." });
    await vi.waitFor(() => expect(view.isSending.val).toBe(false));
    expect(getAssistantToolDetails()[0]?.open).toBe(true);

    view.draft.val = "Find topics about love";
    view.el
      .querySelector<HTMLFormElement>(".ai-chat-composer")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(getAssistantToolDetails()).toHaveLength(2));
    expect(getAssistantToolDetails()[0].querySelector("summary")?.textContent).toBe("Reading John 3:16");
    expect(getAssistantToolDetails()[1].querySelector("summary")?.textContent).toBe(
      "Finding subjects related to love",
    );
    expect(view.el.querySelectorAll(".ai-chat-tool-count")[1]?.textContent).toBe("1 action");
    expect(JSON.stringify(request.mock.calls[1][0].messages)).not.toContain("toolActivities");
    resolveRequests[1]({ role: "assistant", content: "Here are relevant topics." });
    await vi.waitFor(() => expect(view.isSending.val).toBe(false));

    Array.from(view.el.querySelectorAll("button"))
      .find(button => button.textContent?.includes("Clear Chat"))!
      .click();
    await vi.waitFor(() => expect(getAssistantToolDetails()).toHaveLength(0));
  });

  it("inserts the selected verse into the draft without sending it", async () => {
    const request = vi.fn(async () => ({ role: "assistant" as const, content: "unused" }));
    const view = new AIChatView(makeChatPlugin(request));
    mountedViews.push(view);
    document.body.append(view.el);

    const menuButton = view.el.querySelector<HTMLButtonElement>(".ai-chat-composer-actions > button")!;
    menuButton.click();

    const insertMenuItem = Array.from(
      document.body.querySelectorAll<HTMLElement>(".context-menu .menu-item"),
    ).find(item => item.textContent?.includes("Append "));
    expect(insertMenuItem).toBeDefined();
    expect(insertMenuItem?.querySelector(".menu-title")?.textContent).toBe("Append JOHN 3:16 (KJV)");
    expect(view.el.querySelector(".ai-chat-model-name")?.textContent).toBe("test-model");
    insertMenuItem!.click();

    expect(view.draft.val).toContain("JOHN 3:16 (KJV)");
    expect(view.draft.val).toContain("For God so loved the world.");
    await vi.waitFor(() =>
      expect(view.el.querySelector(".ai-chat-input .cm-content")?.textContent).toContain("JOHN 3:16"),
    );
    expect(request).not.toHaveBeenCalled();
  });

  it("shows and logs useful request errors", async () => {
    const request = vi.fn(async () => {
      throw new Error("Chat completion failed (401 Unauthorized): Invalid API key");
    });
    const plugin = makeChatPlugin(request);
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const view = new AIChatView(plugin);
    mountedViews.push(view);
    document.body.append(view.el);

    view.draft.val = "Explain a passage";
    view.el
      .querySelector<HTMLFormElement>(".ai-chat-composer")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

    await vi.waitFor(() => expect(view.isSending.val).toBe(false));
    await vi.waitFor(() =>
      expect(view.el.querySelector(".ai-chat-error")?.textContent).toContain(
        "Check your assistant access key",
      ),
    );
    expect(view.el.querySelector(".ai-chat-message.is-assistant")?.textContent).not.toContain(
      "Invalid API key",
    );
    expect(plugin.app.console.error).toHaveBeenCalled();
    expect(consoleSpy).toHaveBeenCalled();
  });

  it.each([
    ["429 Too Many Requests: rate limit reached", "Wait a moment and try again"],
    ["404 Not Found: selected model is unavailable", "Check the service address and selected model"],
  ])("maps provider errors to useful next steps", async (providerError, guidance) => {
    const request = vi.fn(async () => {
      throw new Error(providerError);
    });
    const view = new AIChatView(makeChatPlugin(request));
    mountedViews.push(view);
    document.body.append(view.el);

    view.draft.val = "Explain a passage";
    view.el
      .querySelector<HTMLFormElement>(".ai-chat-composer")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

    await vi.waitFor(() => expect(view.isSending.val).toBe(false));
    expect(view.error.val).toContain(guidance);
    expect(view.error.val).not.toContain(providerError);
  });

  it("suggests checking the connection for fetch errors", async () => {
    const request = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    const view = new AIChatView(makeChatPlugin(request));
    mountedViews.push(view);
    document.body.append(view.el);

    view.draft.val = "Explain a passage";
    view.el
      .querySelector<HTMLFormElement>(".ai-chat-composer")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

    await vi.waitFor(() => expect(view.isSending.val).toBe(false));
    await vi.waitFor(() => expect(view.error.val).toContain("Check your connection"));
    expect(view.error.val).not.toContain("Content Security Policy");
    expect(view.error.val).not.toContain("Failed to fetch");
  });

  it("routes an unconfigured user to AI settings instead of sending", async () => {
    const request = vi.fn(async () => ({ role: "assistant" as const, content: "unused" }));
    const plugin = makeChatPlugin(request);
    plugin.settings.aiApiKey.val = "";
    const view = new AIChatView(plugin);
    mountedViews.push(view);
    document.body.append(view.el);

    view.draft.val = "Explain a passage";
    const form = view.el.querySelector<HTMLFormElement>(".ai-chat-composer")!;
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

    expect(plugin.app.settingsUI.openPage).toHaveBeenCalledOnce();
    expect(plugin.app.settingsUI.openPage).toHaveBeenCalledWith(AISettingsID);
    expect(view.error.val).toMatch(/access key/i);
    expect(request).not.toHaveBeenCalled();
  });
});
