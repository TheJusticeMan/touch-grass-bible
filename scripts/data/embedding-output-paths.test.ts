import { describe, expect, it } from "vitest";
import { embeddingAssetBaseName } from "./embedding-output-paths";

describe("embedding asset filenames", () => {
  it("keeps vector files for different requested dimensions distinct", () => {
    const names = [128, 256, 512, 0].map(dimensions =>
      embeddingAssetBaseName("verse", "ollama", "nomic-embed-text", dimensions),
    );

    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual([
      "bible-embeddings.ollama.nomic-embed-text.128d",
      "bible-embeddings.ollama.nomic-embed-text.256d",
      "bible-embeddings.ollama.nomic-embed-text.512d",
      "bible-embeddings.ollama.nomic-embed-text.native",
    ]);
  });

  it("keeps chapter and verse indexes separate", () => {
    expect(embeddingAssetBaseName("chapter", "ollama", "qwen3-embedding:0.6b", 256)).toBe(
      "bible-chapter-embeddings.ollama.qwen3-embedding-0-6b.256d",
    );
  });
});
