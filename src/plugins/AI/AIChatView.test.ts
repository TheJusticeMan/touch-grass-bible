// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type AIPlugin from "./AI";
import type { ChatRequestOptions, ChatResponse, StreamCallback } from "./AIChat";
import { AIChatView } from "./AIChatView";

function makeChatPlugin(
  request: (options: ChatRequestOptions, onDelta?: StreamCallback) => Promise<ChatResponse>,
) {
  return {
    settings: {
      aiApiKey: "test-key",
      aiEndpoint: "https://example.test/v1/chat/completions",
      aiModel: "test-model",
      aiTrustedTools: [],
    },
    chat: {
      apiKey: "",
      endpoint: "",
      request: vi.fn(request),
    },
    app: {
      commandPalette: { open: vi.fn() },
      translationState: { val: "KJV" },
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

    const input = view.el.querySelector<HTMLTextAreaElement>(".ai-chat-input");
    const form = view.el.querySelector<HTMLFormElement>(".ai-chat-composer");
    expect(view.el.querySelector(".ai-chat-empty")).not.toBeNull();
    expect(input).not.toBeNull();
    expect(form).not.toBeNull();
    input!.value = "What does John 3:16 say in context?";
    input!.dispatchEvent(new Event("input", { bubbles: true }));
    form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

    await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(view.isSending.val).toBe(false));

    const options = request.mock.calls[0][0];
    expect(options.messages[0]).toMatchObject({ role: "system" });
    expect(options.messages.at(-1)).toEqual({ role: "user", content: "What does John 3:16 say in context?" });
    await vi.waitFor(() => expect(view.messages.val[1].content).toContain("Read John 3:16"));
    await vi.waitFor(() => expect(view.el.querySelector(".ai-chat-message.is-assistant")).not.toBeNull());
    expect(view.el.querySelector(".ai-chat-message.is-assistant")?.textContent).toContain(
      "Read John 3:16 in its context first.",
    );
    expect(view.status.val).toBe("Ready");
  });

  it("inserts the selected verse into the draft without sending it", async () => {
    const request = vi.fn(async () => ({ role: "assistant" as const, content: "unused" }));
    const view = new AIChatView(makeChatPlugin(request));
    mountedViews.push(view);
    document.body.append(view.el);

    const insertButton = Array.from(view.el.querySelectorAll("button")).find(button =>
      button.textContent?.includes("Insert selected verse"),
    );
    expect(insertButton).toBeDefined();
    insertButton!.click();

    expect(view.draft.val).toContain("JOHN 3:16 (KJV)");
    expect(view.draft.val).toContain("For God so loved the world.");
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
      expect(view.el.querySelector(".ai-chat-error")?.textContent).toContain("401 Unauthorized"),
    );
    expect(view.el.querySelector(".ai-chat-message.is-assistant")?.textContent).toContain("Invalid API key");
    expect(plugin.app.console.error).toHaveBeenCalled();
    expect(consoleSpy).toHaveBeenCalled();
  });

  it("suggests checking CSP for fetch network errors", async () => {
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
    await vi.waitFor(() => expect(view.error.val).toContain("Content Security Policy"));
    expect(view.error.val).toContain("Failed to fetch");
  });

  it("routes an unconfigured user to AI settings instead of sending", async () => {
    const request = vi.fn(async () => ({ role: "assistant" as const, content: "unused" }));
    const plugin = makeChatPlugin(request);
    plugin.settings.aiApiKey = "";
    const view = new AIChatView(plugin);
    mountedViews.push(view);
    document.body.append(view.el);

    view.draft.val = "Explain a passage";
    const form = view.el.querySelector<HTMLFormElement>(".ai-chat-composer")!;
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

    expect(plugin.app.commandPalette.open).toHaveBeenCalledOnce();
    expect(view.error.val).toMatch(/API key/i);
    expect(request).not.toHaveBeenCalled();
  });
});
