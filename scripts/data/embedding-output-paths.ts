export type EmbeddingAssetProvider = "openai" | "ollama";
export type EmbeddingAssetKind = "verse" | "chapter";

export function embeddingAssetBaseName(
  kind: EmbeddingAssetKind,
  provider: EmbeddingAssetProvider,
  model: string,
  dimensions: number,
): string {
  if (!Number.isInteger(dimensions) || dimensions < 0 || dimensions > 4096) {
    throw new Error("Embedding dimensions must be an integer from 0 to 4096");
  }

  const prefix = kind === "chapter" ? "bible-chapter-embeddings" : "bible-embeddings";
  const modelSlug = model
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const dimensionSlug = dimensions === 0 ? "native" : `${dimensions}d`;
  return `${prefix}.${provider}.${modelSlug}.${dimensionSlug}`;
}
