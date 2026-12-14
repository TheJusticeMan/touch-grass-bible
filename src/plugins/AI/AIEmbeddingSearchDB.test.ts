import { afterEach, describe, expect, it, vi } from "vitest";
import { AIEmbeddingSearchDB } from "./AIEmbeddingSearchDB";

const indexedModels = [
  {
    provider: "openai" as const,
    model: "text-embedding-3-small",
    dimensions: 4,
    metaUrl: "/assets/openai-small-4d.meta.json",
    binUrl: "/assets/openai-small-4d.bin",
  },
  {
    provider: "openai" as const,
    model: "text-embedding-3-small",
    dimensions: 2,
    metaUrl: "/assets/openai-small-2d.meta.json",
    binUrl: "/assets/openai-small-2d.bin",
  },
];

afterEach(() => vi.unstubAllGlobals());

describe("AIEmbeddingSearchDB model selection", () => {
  it("lists each model once and selects an index variant for the requested dimensions", async () => {
    const requestedUrls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        requestedUrls.push(url);
        if (url === "/assets/bible-embeddings-manifest.json") {
          return {
            ok: true,
            json: async () => ({ databases: indexedModels }),
          } as Response;
        }
        if (url === "/assets/openai-small-2d.meta.json") {
          return {
            ok: true,
            json: async () => ({
              provider: "openai",
              model: "text-embedding-3-small",
              dimensions: 2,
              count: 1,
              verses: [{ book: "GENESIS", chapter: 1, verse: 1, text: "In the beginning" }],
            }),
          } as Response;
        }
        if (url === "/assets/openai-small-2d.bin") {
          return {
            ok: true,
            arrayBuffer: async () => new Int16Array([10000, 0]).buffer,
          } as Response;
        }
        if (url === "/assets/openai-small-4d.meta.json") {
          return {
            ok: true,
            json: async () => ({
              provider: "openai",
              model: "text-embedding-3-small",
              dimensions: 4,
              count: 1,
              verses: [{ book: "GENESIS", chapter: 1, verse: 1, text: "In the beginning" }],
            }),
          } as Response;
        }
        if (url === "/assets/openai-small-4d.bin") {
          return {
            ok: true,
            arrayBuffer: async () => new Int16Array([10000, 5000, 3000, 4000]).buffer,
          } as Response;
        }
        return { ok: false } as Response;
      }),
    );

    const database = new AIEmbeddingSearchDB();
    await expect(database.getAvailableModels()).resolves.toEqual([
      { label: "text-embedding-3-small (openai)", value: "openai:text-embedding-3-small" },
    ]);

    await expect(database.initialize("test-key", "openai:text-embedding-3-small", 2)).resolves.toBe(true);
    expect(database.sourceProvider).toBe("openai");
    expect(database.sourceModel).toBe("text-embedding-3-small");
    expect(database.sourceDimensions).toBe(2);
    expect(requestedUrls).toContain("/assets/openai-small-2d.meta.json");
    await expect(
      database.searchByEmbedding([1, 0], 1, 0, "test-key", "openai:text-embedding-3-small", 2),
    ).resolves.toMatchObject([{ document: { book: "GENESIS", chapter: 1, verse: 1 } }]);

    await expect(database.initialize("test-key", "openai:text-embedding-3-small", 4)).resolves.toBe(true);
    expect(database.sourceDimensions).toBe(4);
    expect(requestedUrls).toContain("/assets/openai-small-4d.meta.json");
  });
});
