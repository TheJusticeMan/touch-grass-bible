import { van, type PluginMetadata } from "@touchgrass/framework";
import { describe, expect, it, vi } from "vitest";
import { ToolsAPI } from "../../core/ToolsAPI";
import type TouchGrassBibleApp from "../../main";
import { VerseRef } from "../../models/VerseRef";
import { AIEmbeddingSearchCategoryID } from "../categoryIDs";
import AIPlugin from "./AI";
import { RequestHandler } from "./AIChat";
import { AIChatView, AIChatViewID } from "./AIChatView";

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
  const pages = { val: [] as { id?: string; label: string; items: unknown }[] };
  const settingsUI = {
    pages,
    registerPage: vi.fn((page: { id?: string }) => page.id ?? "ai"),
    unregisterPage: vi.fn(() => true),
    openPage: vi.fn(),
  };
  return {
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
      registerPalette: vi.fn(),
      unregisterPalette: vi.fn(),
    },
    settingsUI,
    rootSettingPages: pages,
    addVerseAction: vi.fn(),
    removeVerseAction: vi.fn(),
    workspace: {
      layout: {
        findOrCreateViewById: vi.fn(),
        registerView: vi.fn(),
        unregisterView: vi.fn(),
      },
    },
    console: {
      log: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
    },
    plugins: {
      plugins: new Map(),
    },
    toolsAPI: new ToolsAPI(),
    verseState: { val: new VerseRef("GENESIS", 1, 1) },
    translationState: { val: "KJV" },
  } as unknown as TouchGrassBibleApp;
}

const aiManifest: PluginMetadata = {
  id: "ai",
  name: "AI",
  description: "AI study plugin",
  version: "1.0",
};

describe("RequestHandler", () => {
  it("executes tool calls and submits their results in the next completion", async () => {
    const tools = new ToolsAPI();
    tools.registerTool({
      displayName: "Read a Verse",
      definition: {
        function: {
          name: "lookup_verse",
          parameters: { type: "object" },
        },
      },
      getActivityText: args => `Looking up ${args.reference}`,
      execute: ({ reference }) => ({ reference, text: "For God so loved the world" }),
    });

    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: "assistant",
                  tool_calls: [
                    {
                      id: "call_verse",
                      type: "function",
                      function: { name: "lookup_verse", arguments: '{"reference":"John 3:16"}' },
                    },
                  ],
                },
              },
            ],
          }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ choices: [{ message: { role: "assistant", content: "John 3:16" } }] })),
      );
    const authorizeToolCall = vi.fn().mockResolvedValue(true);
    const handler = new RequestHandler(tools, {
      apiKey: "test-key",
      fetch: fetcher,
      authorizeToolCall,
    });
    const onToolActivity = vi.fn();

    await expect(
      handler.request({
        model: "gpt-test",
        messages: [{ role: "user", content: "Show John 3:16" }],
        onToolActivity,
      }),
    ).resolves.toEqual({ role: "assistant", content: "John 3:16" });

    const secondRequest = JSON.parse(String(fetcher.mock.calls[1][1]?.body)) as { messages: unknown[] };
    expect(secondRequest.messages).toEqual([
      { role: "user", content: "Show John 3:16" },
      {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "call_verse",
            type: "function",
            function: { name: "lookup_verse", arguments: '{"reference":"John 3:16"}' },
          },
        ],
      },
      {
        role: "tool",
        tool_call_id: "call_verse",
        name: "lookup_verse",
        content: '{"result":{"reference":"John 3:16","text":"For God so loved the world"}}',
      },
    ]);
    expect(authorizeToolCall).toHaveBeenCalledWith(expect.anything(), { reference: "John 3:16" });
    expect(onToolActivity).toHaveBeenCalledWith("Looking up John 3:16", "lookup_verse", "Read a Verse");
  });

  it("supports more than eight sequential tool rounds by default", async () => {
    const tools = new ToolsAPI();
    tools.registerTool({
      definition: {
        function: {
          name: "repeat_lookup",
          parameters: { type: "object", properties: {}, additionalProperties: false },
        },
      },
      getActivityText: () => "Running a lookup",
      execute: () => "ok",
    });

    let requestCount = 0;
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => {
      requestCount += 1;
      const message =
        requestCount <= 9
          ? {
              role: "assistant",
              tool_calls: [
                {
                  id: `call_${requestCount}`,
                  type: "function",
                  function: { name: "repeat_lookup", arguments: "{}" },
                },
              ],
            }
          : { role: "assistant", content: "Completed after nine tool rounds." };
      return new Response(JSON.stringify({ choices: [{ message }] }));
    });
    const handler = new RequestHandler(tools, {
      apiKey: "test-key",
      fetch: fetcher,
      authorizeToolCall: () => true,
    });

    await expect(
      handler.request({ model: "gpt-test", messages: [{ role: "user", content: "Continue" }] }),
    ).resolves.toEqual({ role: "assistant", content: "Completed after nine tool rounds." });
    expect(fetcher).toHaveBeenCalledTimes(10);
  });

  it("treats zero tool rounds as unlimited", async () => {
    const tools = new ToolsAPI();
    tools.registerTool({
      definition: {
        function: {
          name: "repeat_lookup",
          parameters: { type: "object", properties: {}, additionalProperties: false },
        },
      },
      getActivityText: () => "Running a lookup",
      execute: () => "ok",
    });

    let requestCount = 0;
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => {
      requestCount += 1;
      const message =
        requestCount <= 20
          ? {
              role: "assistant",
              tool_calls: [
                {
                  id: `call_${requestCount}`,
                  type: "function",
                  function: { name: "repeat_lookup", arguments: "{}" },
                },
              ],
            }
          : { role: "assistant", content: "Completed after twenty tool rounds." };
      return new Response(JSON.stringify({ choices: [{ message }] }));
    });
    const handler = new RequestHandler(tools, {
      apiKey: "test-key",
      fetch: fetcher,
      maxToolRounds: 0,
      authorizeToolCall: () => true,
    });

    await expect(
      handler.request({ model: "gpt-test", messages: [{ role: "user", content: "Continue" }] }),
    ).resolves.toEqual({ role: "assistant", content: "Completed after twenty tool rounds." });
    expect(fetcher).toHaveBeenCalledTimes(21);
  });

  it("includes provider error details and redacts key-like values", async () => {
    const response = new Response(
      JSON.stringify({ error: { message: "Invalid API key local-test-key: sk-test-secret1234567890" } }),
      {
        status: 401,
        statusText: "Unauthorized",
        headers: { "Content-Type": "application/json" },
      },
    );
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response);
    const handler = new RequestHandler(new ToolsAPI(), { apiKey: "local-test-key", fetch: fetcher });
    let requestError: unknown;

    try {
      await handler.sendChatRequest({ model: "test", messages: [{ role: "user", content: "Hi" }] });
    } catch (error) {
      requestError = error;
    }

    expect(requestError).toBeInstanceOf(Error);
    expect((requestError as Error).message).toContain("401 Unauthorized");
    expect((requestError as Error).message).toContain("Invalid API key");
    expect((requestError as Error).message).toContain("[redacted secret]");
    expect((requestError as Error).message).not.toContain("sk-test-secret1234567890");
    expect((requestError as Error).message).not.toContain("local-test-key");
  });

  it("surfaces redacted errors from streaming providers", async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode('data: {"error":{"message":"Invalid key local-test-key"}}\n\n'),
        );
        controller.close();
      },
    });
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(body, { headers: { "Content-Type": "text/event-stream" } }));
    const handler = new RequestHandler(new ToolsAPI(), { apiKey: "local-test-key", fetch: fetcher });

    await expect(
      handler.sendChatRequest(
        { model: "test", messages: [{ role: "user", content: "Hi" }], stream: true },
        () => true,
      ),
    ).rejects.toThrow("Chat completion stream failed: Invalid key [redacted secret]");
  });

  it("invokes the default browser fetch with its required global receiver", async () => {
    const fetcher = vi.fn(function (this: unknown): Promise<Response> {
      if (this !== globalThis) return Promise.reject(new TypeError("Illegal invocation"));
      return Promise.resolve(
        new Response(JSON.stringify({ choices: [{ message: { role: "assistant", content: "Connected" } }] })),
      );
    });
    vi.stubGlobal("fetch", fetcher);
    try {
      const handler = new RequestHandler(new ToolsAPI(), { apiKey: "test-key" });
      await expect(
        handler.sendChatRequest({ model: "test", messages: [{ role: "user", content: "Hi" }] }),
      ).resolves.toMatchObject({ role: "assistant", content: "Connected" });
      expect(fetcher).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("sends max_completion_tokens instead of the deprecated max_tokens field", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(JSON.stringify({ choices: [{ message: { role: "assistant", content: "Ready" } }] })),
      );
    const handler = new RequestHandler(new ToolsAPI(), { apiKey: "test-key", fetch: fetcher });
    const options = {
      model: "gpt-test",
      messages: [{ role: "user" as const, content: "Hi" }],
      max_completion_tokens: 512,
    } as Parameters<RequestHandler["sendChatRequest"]>[0];

    await handler.sendChatRequest(options);

    const payload = JSON.parse(String(fetcher.mock.calls[0][1]?.body)) as Record<string, unknown>;
    expect(payload.max_completion_tokens).toBe(512);
    expect(payload).not.toHaveProperty("max_tokens");
  });

  it("omits the completion-token field when the configured limit is unlimited", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(JSON.stringify({ choices: [{ message: { role: "assistant", content: "Ready" } }] })),
      );
    const handler = new RequestHandler(new ToolsAPI(), { apiKey: "test-key", fetch: fetcher });

    await handler.sendChatRequest({
      model: "gpt-test",
      messages: [{ role: "user", content: "Hi" }],
      max_completion_tokens: undefined,
    });

    const payload = JSON.parse(String(fetcher.mock.calls[0][1]?.body)) as Record<string, unknown>;
    expect(payload).not.toHaveProperty("max_completion_tokens");
  });

  it("retries reasoning-model tool requests with reasoning_effort none when required", async () => {
    const tools = new ToolsAPI();
    tools.registerTool({
      definition: { function: { name: "lookup_verse", parameters: { type: "object" } } },
      getActivityText: () => "Looking up a verse",
      execute: () => "John 3:16",
    });
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: {
              message:
                "Function tools with reasoning_effort are not supported for gpt-test in /v1/chat/completions. Set reasoning_effort to 'none'.",
            },
          }),
          { status: 400, statusText: "Bad Request" },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ choices: [{ message: { role: "assistant", content: "Ready" } }] })),
      );
    const handler = new RequestHandler(tools, { apiKey: "test-key", fetch: fetcher });

    await expect(
      handler.sendChatRequest({
        model: "gpt-test",
        messages: [{ role: "user", content: "Hi" }],
        max_completion_tokens: 512,
      }),
    ).resolves.toMatchObject({ role: "assistant", content: "Ready" });

    const first = JSON.parse(String(fetcher.mock.calls[0][1]?.body)) as Record<string, unknown>;
    const retry = JSON.parse(String(fetcher.mock.calls[1][1]?.body)) as Record<string, unknown>;
    expect(first).not.toHaveProperty("reasoning_effort");
    expect(retry.reasoning_effort).toBe("none");
    expect(retry.tools).toHaveLength(1);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("does not execute a tool when no authorization callback is configured", async () => {
    const tools = new ToolsAPI();
    const execute = vi.fn(() => "unsafe side effect");
    tools.registerTool({
      definition: { function: { name: "dangerous_action", parameters: { type: "object" } } },
      getActivityText: () => "Running a dangerous action",
      execute,
    });
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: "assistant",
                  tool_calls: [
                    {
                      id: "call_dangerous",
                      type: "function",
                      function: { name: "dangerous_action", arguments: "{}" },
                    },
                  ],
                },
              },
            ],
          }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ choices: [{ message: { role: "assistant", content: "Stopped." } }] })),
      );
    const handler = new RequestHandler(tools, { apiKey: "test-key", fetch: fetcher });

    await expect(
      handler.request({ model: "gpt-test", messages: [{ role: "user", content: "Do it" }] }),
    ).resolves.toEqual({ role: "assistant", content: "Stopped." });
    expect(execute).not.toHaveBeenCalled();
    const secondRequest = JSON.parse(String(fetcher.mock.calls[1][1]?.body)) as {
      messages: Array<{ role: string; content?: string }>;
    };
    expect(secondRequest.messages[2].content).toMatch(/authorization.*configured/i);
  });

  it("filters the advertised tools and blocks calls outside a request allowlist", async () => {
    const tools = new ToolsAPI();
    const execute = vi.fn(() => "should not execute");
    tools.registerTool({
      definition: { function: { name: "allowed", parameters: { type: "object" } } },
      getActivityText: () => "Running allowed tool",
      execute,
    });
    tools.registerTool({
      definition: { function: { name: "blocked", parameters: { type: "object" } } },
      getActivityText: () => "Running blocked tool",
      execute,
    });
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: "assistant",
                  tool_calls: [
                    {
                      id: "call_blocked",
                      type: "function",
                      function: { name: "blocked", arguments: "{}" },
                    },
                  ],
                },
              },
            ],
          }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ choices: [{ message: { role: "assistant", content: "Denied." } }] })),
      );
    const authorizeToolCall = vi.fn().mockResolvedValue(true);
    const handler = new RequestHandler(tools, { apiKey: "test-key", fetch: fetcher, authorizeToolCall });

    await handler.request({
      model: "gpt-test",
      messages: [{ role: "user", content: "Try a tool" }],
      allowedToolNames: ["allowed"],
    });

    const firstRequest = JSON.parse(String(fetcher.mock.calls[0][1]?.body)) as {
      tools: Array<{ function: { name: string } }>;
    };
    expect(firstRequest.tools.map(tool => tool.function.name)).toEqual(["allowed"]);
    expect(execute).not.toHaveBeenCalled();
    expect(authorizeToolCall).not.toHaveBeenCalled();
  });

  it("persists a configurable model and HTTP(S) chat endpoint", async () => {
    const app = makeAIApp();
    const plugin = new AIPlugin(app, aiManifest);
    await plugin.onload();

    await plugin.setChatEndpoint("http://localhost:1234/v1/chat/completions");
    await plugin.setModel("local-instruct-model");

    expect(plugin.chat.endpoint).toBe("http://localhost:1234/v1/chat/completions");
    expect(plugin.settings.aiModel.val).toBe("local-instruct-model");
    await expect(plugin.setChatEndpoint("javascript:alert(1)")).rejects.toThrow(/HTTP or HTTPS/i);
    expect(plugin.chat.endpoint).toBe("http://localhost:1234/v1/chat/completions");
    expect(app.files.saveConfigObject).toHaveBeenCalledWith(
      "ai",
      expect.objectContaining({
        aiEndpoint: "http://localhost:1234/v1/chat/completions",
        aiModel: "local-instruct-model",
      }),
    );
  });

  it("combines streamed text and function arguments", async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode(
            'data: {"choices":[{"delta":{"content":"Hello ","tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"lookup_verse","arguments":"{\\"reference\\":\\""}}]}}]}\n' +
              'data: {"choices":[{"delta":{"content":"world","tool_calls":[{"index":0,"function":{"arguments":"John 3:16\\"}"}}]}}]}\n' +
              "data: [DONE]\n",
          ),
        );
        controller.close();
      },
    });

    const response = await RequestHandler.handleStreamingResponse(new Response(body), () => true);

    expect(response).toEqual({
      role: "assistant",
      content: "Hello world",
      tool_calls: [
        {
          id: "call_1",
          type: "function",
          function: { name: "lookup_verse", arguments: '{"reference":"John 3:16"}' },
        },
      ],
    });
  });

  it("registers the AI verse-sifting tool", async () => {
    const app = makeAIApp();
    const plugin = new AIPlugin(app, aiManifest);
    const pluginAny = plugin as unknown as {
      embeddingSearchDB: { initialize: ReturnType<typeof vi.fn> };
    };
    pluginAny.embeddingSearchDB = { initialize: vi.fn().mockResolvedValue(undefined) };
    const pluginMethods = plugin as unknown as {
      siftVersesWithLLM: (
        question: string,
        scoredMatches: unknown[],
        maxVerses: number,
      ) => Promise<VerseRef[]>;
    };
    vi.spyOn(pluginMethods, "siftVersesWithLLM").mockResolvedValue([VerseRef.fromOSIS("John.3.16")]);

    await plugin.onload();

    expect(pluginAny.embeddingSearchDB.initialize).not.toHaveBeenCalled();
    expect(app.commandPalette.registerPalette).toHaveBeenCalledWith(
      expect.objectContaining({ id: AIEmbeddingSearchCategoryID }),
    );

    const tool = app.toolsAPI
      .getTools()
      .find(
        (entry: { definition: { function: { name: string } } }) =>
          entry.definition.function.name === "sift_verses_with_llm",
      );

    expect(tool).toBeDefined();
    await expect(
      tool?.execute({
        question: "Who is Jesus?",
        candidates: [{ osis: "John.3.16", ref: "John 3:16", score: 2, text: "For God so loved the world." }],
        maxVerses: 1,
      }),
    ).resolves.toEqual({ primaryVerses: ["John.3.16"] });
  });

  it("registers AI Chat as a singleton workspace view", async () => {
    const app = makeAIApp();
    const plugin = new AIPlugin(app, aiManifest);
    await plugin.load();

    const registrations = (app.workspace.layout.registerView as ReturnType<typeof vi.fn>).mock.calls;
    const chatRegistration = registrations.find(([viewTypeId]) => viewTypeId === AIChatViewID);
    expect(chatRegistration).toBeDefined();
    const view = chatRegistration?.[1]() as AIChatView;
    expect(view.viewTypeId).toBe(AIChatViewID);
    expect(view.isSingleton).toBe(true);

    await plugin.unload();
  });
});
