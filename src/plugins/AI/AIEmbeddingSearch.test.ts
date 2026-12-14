import type { CommandPaletteState, stateMapping } from "@touchgrass/framework";
import { VerseRef } from "src/models/VerseRef";
import van from "vanjs-core";
import { afterEach, describe, expect, test, vi } from "vitest";
import type AIPlugin from "./AI";
import { AIEmbeddingSearchCategory } from "./AIEmbeddingSearch";
import type { AIEmbeddingSearchDB } from "./AIEmbeddingSearchDB";

function makeState(): stateMapping<CommandPaletteState> {
  return {
    expanded: van.state(true),
    query: van.state(""),
    topCategory: van.state("ai-embedding-search"),
    maxItems: van.state(15),
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(res => {
    resolve = res;
  });
  return { promise, resolve };
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("AIEmbeddingSearchCategory async results", () => {
  test("hides stale hits and ignores an older search that finishes after a newer query", async () => {
    vi.useFakeTimers();
    const oldSearch =
      deferred<
        Array<{ document: { book: string; chapter: number; verse: number; text: string }; score: number }>
      >();
    const newSearch =
      deferred<
        Array<{ document: { book: string; chapter: number; verse: number; text: string }; score: number }>
      >();
    let searchCount = 0;
    const dbService = {
      initialize: vi.fn().mockResolvedValue(true),
      errorMessage: "",
      sourceProvider: "ollama",
      sourceModel: "nomic-embed-text",
      sourceDimensions: 1,
      searchByEmbedding: vi.fn(() => (searchCount++ === 0 ? oldSearch.promise : newSearch.promise)),
    } as unknown as AIEmbeddingSearchDB;
    const fetchSignals: AbortSignal[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        fetchSignals.push(init?.signal as AbortSignal);
        const body = JSON.parse(String(init?.body)) as { input: string };
        return {
          ok: true,
          json: async () => ({ embeddings: [[body.input === "old query" ? 1 : 2]] }),
        } as Response;
      }),
    );

    const plugin = {
      settings: {
        aiApiKey: van.state(""),
        aiEmbeddingSearchModel: van.state("auto"),
        aiEmbeddingSearchDimensions: van.state(256),
        aiEmbeddingSearchMaxResults: van.state(8),
        aiEmbeddingSearchMinMatchPercent: van.state(20),
      },
      chat: { endpoint: "http://localhost:1234/v1/chat/completions" },
      app: { verseState: { val: new VerseRef("GENESIS", 1, 1) } },
    } as unknown as AIPlugin;
    const category = new AIEmbeddingSearchCategory(makeState(), plugin, dbService);
    const state = category.state;

    state.query.val = "old query";
    await vi.advanceTimersByTimeAsync(250);
    await flushMicrotasks();
    expect(dbService.searchByEmbedding).toHaveBeenCalledTimes(1);
    expect(category.asyncStatus.val.state).toBe("loading");

    state.query.val = "new query";
    await flushMicrotasks();
    expect(category.allItems.val).toEqual([{ type: "query", query: "new query" }]);
    expect(fetchSignals[0].aborted).toBe(true);

    await vi.advanceTimersByTimeAsync(250);
    await flushMicrotasks();
    expect(dbService.searchByEmbedding).toHaveBeenCalledTimes(2);

    oldSearch.resolve([
      { document: { book: "GENESIS", chapter: 1, verse: 1, text: "stale verse" }, score: 0.9 },
    ]);
    await flushMicrotasks();
    expect(dbService.searchByEmbedding).toHaveBeenCalledTimes(2);
    expect(category.allItems.val).toEqual([{ type: "query", query: "new query" }]);

    newSearch.resolve([
      { document: { book: "GENESIS", chapter: 1, verse: 2, text: "current verse" }, score: 0.95 },
    ]);
    await flushMicrotasks();

    expect(category.allItems.val).toHaveLength(2);
    expect(category.allItems.val.some(item => item.type === "hit" && item.hit.text === "stale verse")).toBe(
      false,
    );
    expect(category.allItems.val.some(item => item.type === "hit" && item.hit.text === "current verse")).toBe(
      true,
    );
    expect(category.getItems().some(item => item.type === "hit" && item.hit.text === "current verse")).toBe(
      true,
    );
    expect(category.asyncStatus.val.state).toBe("success");
  });

  test("uses the configured model, dimensions, result count, and minimum match strength", async () => {
    vi.useFakeTimers();
    const embeddingRequests: Array<{ url: string; body: Record<string, unknown> }> = [];
    const dbService = {
      initialize: vi.fn().mockResolvedValue(true),
      errorMessage: "",
      sourceProvider: "ollama",
      sourceModel: "nomic-embed-text",
      sourceDimensions: 2,
      searchByEmbedding: vi.fn().mockResolvedValue([]),
    } as unknown as AIEmbeddingSearchDB;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        embeddingRequests.push({
          url: String(input),
          body: JSON.parse(String(init?.body)) as Record<string, unknown>,
        });
        return {
          ok: true,
          json: async () => ({ embeddings: [[0.3, 0.7]] }),
        } as Response;
      }),
    );
    const plugin = {
      settings: {
        aiApiKey: van.state(""),
        aiEmbeddingSearchModel: van.state("ollama:nomic-embed-text"),
        aiEmbeddingSearchDimensions: van.state(2),
        aiEmbeddingSearchMaxResults: van.state(12),
        aiEmbeddingSearchMinMatchPercent: van.state(35),
      },
      chat: { endpoint: "http://localhost:1234/v1/chat/completions" },
      app: { verseState: { val: new VerseRef("GENESIS", 1, 1) } },
    } as unknown as AIPlugin;
    const category = new AIEmbeddingSearchCategory(makeState(), plugin, dbService);

    category.state.query.val = "grace and mercy";
    await vi.advanceTimersByTimeAsync(250);
    await flushMicrotasks();

    expect(dbService.initialize).toHaveBeenCalledWith("", "ollama:nomic-embed-text", 2);
    expect(embeddingRequests).toEqual([
      {
        url: "http://localhost:11434/api/embed",
        body: { model: "nomic-embed-text", input: "grace and mercy", dimensions: 2 },
      },
    ]);
    expect(dbService.searchByEmbedding).toHaveBeenCalledWith(
      [0.3939192985791677, 0.9191450300180579],
      12,
      0.35,
      "",
      "ollama:nomic-embed-text",
      2,
    );
  });

  test("shows a readable match-strength percentage on passage results", () => {
    const plugin = {
      settings: {
        aiApiKey: van.state(""),
        aiEmbeddingSearchModel: van.state("auto"),
        aiEmbeddingSearchDimensions: van.state(256),
        aiEmbeddingSearchMaxResults: van.state(8),
        aiEmbeddingSearchMinMatchPercent: van.state(20),
      },
      app: {
        verseState: { val: new VerseRef("GENESIS", 1, 1) },
        settingsUI: { openPage: vi.fn() },
      },
    } as unknown as AIPlugin;
    const category = new AIEmbeddingSearchCategory(makeState(), plugin, {} as AIEmbeddingSearchDB);
    const item = category.renderItem({
      type: "hit",
      hit: { verse: new VerseRef("JOHN", 3, 16), text: "For God so loved the world", score: 0.82 },
    });

    expect(item.description).toBe("For God so loved the world; match strength 82%");
  });

  test.each([
    "Add your AI provider's API key to search passages",
    "Start Ollama on this computer to search for related passages",
  ])("shows setup guidance for passage search errors", async guidance => {
    vi.useFakeTimers();
    const dbService = {
      initialize: vi.fn().mockResolvedValue(false),
      errorMessage: guidance,
    } as unknown as AIEmbeddingSearchDB;
    const plugin = {
      settings: {
        aiApiKey: van.state(""),
        aiEmbeddingSearchModel: van.state("auto"),
        aiEmbeddingSearchDimensions: van.state(256),
        aiEmbeddingSearchMaxResults: van.state(8),
        aiEmbeddingSearchMinMatchPercent: van.state(20),
      },
      app: {
        verseState: { val: new VerseRef("GENESIS", 1, 1) },
        settingsUI: { openPage: vi.fn() },
      },
    } as unknown as AIPlugin;
    const category = new AIEmbeddingSearchCategory(makeState(), plugin, dbService);

    category.state.query.val = "related passages";
    await vi.advanceTimersByTimeAsync(250);
    await flushMicrotasks();

    expect(category.asyncStatus.val).toMatchObject({ state: "error", message: guidance });
  });

  test("explains the AI options needed to set up passage search", () => {
    const plugin = {
      settings: {
        aiApiKey: van.state(""),
        aiEmbeddingSearchModel: van.state("auto"),
        aiEmbeddingSearchDimensions: van.state(256),
        aiEmbeddingSearchMaxResults: van.state(8),
        aiEmbeddingSearchMinMatchPercent: van.state(20),
      },
      app: {
        verseState: { val: new VerseRef("GENESIS", 1, 1) },
        settingsUI: { openPage: vi.fn() },
      },
    } as unknown as AIPlugin;
    const category = new AIEmbeddingSearchCategory(makeState(), plugin, {} as AIEmbeddingSearchDB);
    const setupAction = category.extras.val.find(item => item.title === "Set Up Passage Search");

    expect(setupAction?.description).toContain("API key");
    expect(setupAction?.description).toContain("Ollama");
  });
});
