import { create, insertMultiple, search } from "@orama/orama";
import type { BibleRuntime } from "../../models/BibleRuntime";
import { canonicalizeBookId } from "../../models/Scripture";

type EmbeddingVerseRecord = {
  book: string;
  chapter: number;
  verse: number;
  text: string;
  embedding: string | number[];
};

type BinaryEmbeddingMeta = {
  provider?: "openai" | "ollama";
  model?: string;
  dimensions: number;
  count?: number;
  quantScale?: number;
  translation?: string;
  verses?: Array<
    | {
        book: string;
        chapter: number;
        verse: number;
        text?: string;
      }
    | [string, number, number]
  >;
};

type EmbeddingsJson =
  | EmbeddingVerseRecord[]
  | {
      provider?: "openai" | "ollama";
      model?: string;
      dimensions?: number;
      embeddingEncoding?: string;
      verses: EmbeddingVerseRecord[];
    };

type SearchHitDoc = {
  book: string;
  chapter: number;
  verse: number;
  text: string;
};

type ManifestEntry = {
  provider: "openai" | "ollama";
  model: string;
  dimensions?: number;
  metaUrl: string;
  binUrl: string;
};

export type EmbeddingModelOption = {
  label: string;
  value: string;
};

export const AUTO_EMBEDDING_MODEL = "auto";
export const DEFAULT_EMBEDDING_DIMENSIONS = 256;

export function embeddingModelValue(provider: ManifestEntry["provider"], model: string): string {
  return `${provider}:${model.trim()}`;
}

export function fitEmbeddingDimensions(embedding: number[], dimensions: number): number[] {
  if (!Number.isInteger(dimensions) || dimensions < 1) {
    throw new Error("Embedding dimensions must be a positive integer");
  }
  if (embedding.length < dimensions) {
    throw new Error(
      `The embedding model returned ${embedding.length} dimensions; ${dimensions} are required`,
    );
  }

  const output = embedding.slice(0, dimensions);
  let norm = 0;
  for (const value of output) {
    if (!Number.isFinite(value)) throw new Error("The embedding contains a non-finite value");
    norm += value * value;
  }
  norm = Math.sqrt(norm);
  if (norm > 0) {
    for (let index = 0; index < output.length; index += 1) output[index] /= norm;
  }
  return output;
}

const MANIFEST_URLS = [
  "/assets/bible-embeddings-manifest.json",
  "/data/bible-embeddings-manifest.json",
  "/bible-embeddings-manifest.json",
];
const EMBEDDING_JSON_URLS = [
  "/assets/bible-embeddings.json",
  "/data/bible-embeddings.json",
  "/bible-embeddings.json",
];
const EMBEDDING_BINARY_ASSETS = [
  {
    metaUrl: "/assets/bible-embeddings.meta.json",
    binUrl: "/assets/bible-embeddings.bin",
  },
  {
    metaUrl: "/data/bible-embeddings.meta.json",
    binUrl: "/data/bible-embeddings.bin",
  },
  {
    metaUrl: "/bible-embeddings.meta.json",
    binUrl: "/bible-embeddings.bin",
  },
];

function resolveAssetUrl(path: string): string {
  const normalized = path.replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "");

  if (normalized.startsWith("http://") || normalized.startsWith("https://")) {
    return normalized;
  }

  if (normalized.startsWith("assets/")) {
    return `/${normalized}`;
  }

  if (normalized.startsWith("data/")) {
    return `/${normalized.replace(/^data\//, "assets/")}`;
  }

  return `/assets/${normalized}`;
}

function parseEmbedding(embedding: string | number[]): number[] {
  if (Array.isArray(embedding)) return embedding;

  return embedding
    .trim()
    .split(/\s+/)
    .map(value => Number(value))
    .filter(value => Number.isFinite(value));
}

function dequantizeEmbedding(values: Int16Array, start: number, dimensions: number, scale: number): number[] {
  const out = new Array<number>(dimensions);
  for (let i = 0; i < dimensions; i++) {
    out[i] = values[start + i] / scale;
  }
  return out;
}

function flattenBibleLayout(
  bible: BibleRuntime,
): Array<{ book: string; chapter: number; verse: number; text: string }> {
  return bible.getAllVerses().map(({ reference, text }) => ({
    book: reference.book,
    chapter: reference.chapter,
    verse: reference.verse,
    text,
  }));
}

function verseTextFromBible(
  bible: BibleRuntime | null,
  book: string,
  chapter: number,
  verse: number,
  fallback = "",
): string {
  const bookId = canonicalizeBookId(book);
  return (bookId ? bible?.getVerseText({ book: bookId, chapter, verse }) : undefined) ?? fallback;
}

/**
 * Loads bundled verse embeddings and provides nearest-neighbor search.
 *
 * The database discovers an embedding manifest when available, selects an
 * accessible provider/model, loads the associated vectors, and indexes verse
 * metadata plus embeddings in Orama. `searchByEmbedding()` returns scored hits
 * for the semantic-search category.
 *
 * @remarks
 * Initialization is shared across concurrent callers. A failed initialization
 * records `errorMessage`, returns `false`, and clears the pending promise so a
 * later retry can succeed after configuration or service availability changes.
 * `sourceProvider` and `sourceModel` describe the loaded index and determine how
 * query vectors should be generated.
 *
 * @see AIEmbeddingSearchCategory
 */
export class AIEmbeddingSearchDB {
  constructor(private readonly loadBible?: (translation?: string) => Promise<BibleRuntime>) {}

  private async getBibleForTranslation(value?: string): Promise<BibleRuntime | null> {
    if (!this.loadBible) return null;
    try {
      return await this.loadBible(value);
    } catch {
      return null;
    }
  }

  private db: Awaited<ReturnType<typeof create>> | null = null;
  private initPromise: Promise<boolean> | null = null;
  private initModelPreference: string | null = null;
  private initDimensionsPreference: number | null = null;
  private dbModelPreference: string | null = null;
  private dbDimensionsPreference: number | null = null;
  private lastError = "";
  private provider: "openai" | "ollama" | null = null;
  private model: string | null = null;
  private dimensions: number | null = null;

  get errorMessage(): string {
    return this.lastError;
  }

  get sourceProvider(): "openai" | "ollama" | null {
    return this.provider;
  }

  get sourceModel(): string | null {
    return this.model;
  }

  get sourceDimensions(): number | null {
    return this.dimensions;
  }

  get isReady(): boolean {
    return this.db !== null;
  }

  async getAvailableModels(): Promise<EmbeddingModelOption[]> {
    const manifest = await this.fetchManifest();
    if (!manifest || !Array.isArray(manifest.databases)) return [];

    const options = new Map<string, EmbeddingModelOption>();
    for (const entry of manifest.databases) {
      if (
        !entry ||
        (entry.provider !== "openai" && entry.provider !== "ollama") ||
        typeof entry.model !== "string" ||
        !entry.model.trim()
      ) {
        continue;
      }
      const model = entry.model.trim();
      const value = embeddingModelValue(entry.provider, model);
      options.set(value, { label: `${model} (${entry.provider})`, value });
    }
    return Array.from(options.values());
  }

  async initialize(
    apiKey?: string,
    modelPreference = AUTO_EMBEDDING_MODEL,
    requestedDimensions = DEFAULT_EMBEDDING_DIMENSIONS,
  ): Promise<boolean> {
    if (!Number.isInteger(requestedDimensions) || requestedDimensions < 0 || requestedDimensions > 4096) {
      this.lastError = "Embedding dimensions must be an integer from 0 to 4096";
      return false;
    }
    if (
      this.db &&
      this.dbModelPreference === modelPreference &&
      this.dbDimensionsPreference === requestedDimensions
    ) {
      return true;
    }
    if (this.initPromise) {
      const pending = this.initPromise;
      if (
        this.initModelPreference === modelPreference &&
        this.initDimensionsPreference === requestedDimensions
      ) {
        return pending;
      }
      await pending;
      return this.initialize(apiKey, modelPreference, requestedDimensions);
    }

    this.db = null;
    this.dbModelPreference = null;
    this.dbDimensionsPreference = null;
    this.provider = null;
    this.model = null;
    this.dimensions = null;

    const promise = (async () => {
      try {
        // Try manifest-based selection first
        const manifest = await this.fetchManifest();
        let embeddingsData: {
          dimensions: number;
          provider: "openai" | "ollama";
          model: string;
          verses: EmbeddingVerseRecord[];
        };

        if (manifest && manifest.databases.length > 0) {
          const selected = await this.selectBestEntry(
            manifest.databases,
            apiKey,
            modelPreference,
            requestedDimensions,
          );
          const loaded = await this.loadBinaryEmbeddings(selected.metaUrl, selected.binUrl);
          if (!loaded) {
            throw new Error(`Failed to load embedding database for ${selected.provider}/${selected.model}`);
          }
          embeddingsData = loaded;
        } else {
          // No manifest - fall back to hardcoded URL discovery
          embeddingsData = await this.loadEmbeddings();
          if (
            modelPreference !== AUTO_EMBEDDING_MODEL &&
            embeddingModelValue(embeddingsData.provider, embeddingsData.model) !== modelPreference
          ) {
            throw new Error("The selected embedding model is not available in the installed index");
          }
          await this.probeEmbeddingEndpoint(embeddingsData.provider, apiKey);
        }

        const indexDimensions = embeddingsData.dimensions;
        const effectiveDimensions =
          requestedDimensions > 0 ? Math.min(requestedDimensions, indexDimensions) : indexDimensions;
        if (!Number.isInteger(effectiveDimensions) || effectiveDimensions < 1) {
          throw new Error("The installed embedding index has invalid dimensions");
        }

        this.provider = embeddingsData.provider;
        this.model = embeddingsData.model;
        this.dimensions = effectiveDimensions;

        this.db = await create({
          schema: {
            text: "string",
            book: "string",
            chapter: "number",
            verse: "number",
            embedding: `vector[${effectiveDimensions}]`,
          },
        });

        const versesForInsert = embeddingsData.verses.map(verse => ({
          text: verse.text,
          book: verse.book,
          chapter: verse.chapter,
          verse: verse.verse,
          embedding: fitEmbeddingDimensions(parseEmbedding(verse.embedding), effectiveDimensions),
        }));
        await insertMultiple(this.db, versesForInsert);

        this.dbModelPreference = modelPreference;
        this.dbDimensionsPreference = requestedDimensions;
        this.lastError = "";
        return true;
      } catch (error) {
        this.db = null;
        this.provider = null;
        this.model = null;
        this.dimensions = null;
        this.lastError =
          error instanceof Error
            ? error.message
            : "Passage search is unavailable. Check your settings and try again";
        return false;
      }
    })();

    this.initPromise = promise;
    this.initModelPreference = modelPreference;
    this.initDimensionsPreference = requestedDimensions;
    const result = await promise;
    if (this.initPromise === promise) {
      this.initPromise = null;
      this.initModelPreference = null;
      this.initDimensionsPreference = null;
    }
    return result;
  }

  private async fetchManifest(): Promise<{ databases: ManifestEntry[] } | null> {
    const candidates = [...new Set(MANIFEST_URLS.map(resolveAssetUrl))];

    for (const url of candidates) {
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
        if (!response.ok) continue;
        const payload = (await response.json()) as { databases?: unknown };
        if (Array.isArray(payload.databases)) {
          return { databases: payload.databases as ManifestEntry[] };
        }
      } catch {
        continue;
      }
    }
    return null;
  }

  /** Returns true if the entry's provider is accessible (key present / server reachable). */
  private async probeEntry(entry: ManifestEntry, apiKey?: string): Promise<boolean> {
    if (entry.provider === "openai") {
      return !!apiKey;
    }
    if (entry.provider === "ollama") {
      try {
        const response = await fetch("http://localhost:11434/api/tags", {
          signal: AbortSignal.timeout(3000),
        });
        return response.ok;
      } catch {
        return false;
      }
    }
    return false;
  }

  /** Picks the best accessible entry from the manifest; prefers OpenAI when API key is provided. */
  private async selectBestEntry(
    entries: ManifestEntry[],
    apiKey?: string,
    modelPreference = AUTO_EMBEDDING_MODEL,
    requestedDimensions = DEFAULT_EMBEDDING_DIMENSIONS,
  ): Promise<ManifestEntry> {
    const candidates =
      modelPreference === AUTO_EMBEDDING_MODEL
        ? entries
        : entries.filter(entry => embeddingModelValue(entry.provider, entry.model) === modelPreference);
    if (candidates.length === 0) {
      throw new Error("The selected embedding model is not available in the installed index");
    }

    const providerResults = await Promise.all(
      Array.from(new Set(candidates.map(entry => entry.provider))).map(
        async provider =>
          [
            provider,
            await this.probeEntry(
              candidates.find(entry => entry.provider === provider)!,
              apiKey,
            ),
          ] as const,
      ),
    );
    const accessible = candidates.filter(
      entry => providerResults.find(([provider]) => provider === entry.provider)?.[1],
    );

    if (accessible.length === 0) {
      const providers = [...new Set(candidates.map(entry => entry.provider))];
      const messages: string[] = [];
      if (providers.includes("openai")) messages.push("add your AI provider's API key");
      if (providers.includes("ollama")) messages.push("start Ollama on this computer");
      throw new Error(`Passage search is unavailable. To use it, ${messages.join(" or ")}`);
    }

    // Prefer OpenAI if key is set and an OpenAI database is available.
    const openaiEntries = apiKey ? accessible.filter(entry => entry.provider === "openai") : [];
    const preferredEntries = openaiEntries.length > 0 ? openaiEntries : accessible;
    const preferredModel = preferredEntries[0];
    const modelVariants = preferredEntries.filter(
      entry => entry.provider === preferredModel.provider && entry.model === preferredModel.model,
    );
    const entriesWithDimensions = modelVariants.filter(
      entry => Number.isInteger(entry.dimensions) && (entry.dimensions as number) > 0,
    );
    if (entriesWithDimensions.length === 0) return preferredEntries[0];

    const candidatesForDimensions =
      requestedDimensions > 0
        ? entriesWithDimensions.filter(entry => (entry.dimensions as number) >= requestedDimensions)
        : [];
    if (candidatesForDimensions.length > 0) {
      return candidatesForDimensions.reduce((best, entry) =>
        (entry.dimensions as number) < (best.dimensions as number) ? entry : best,
      );
    }

    return entriesWithDimensions.reduce((best, entry) =>
      (entry.dimensions as number) > (best.dimensions as number) ? entry : best,
    );
  }

  private async probeEmbeddingEndpoint(provider: "openai" | "ollama", apiKey?: string): Promise<void> {
    if (provider === "openai") {
      if (!apiKey) {
        throw new Error("Add your AI provider's API key to search passages");
      }
      return; // key present - actual auth errors will surface on first search
    }

    if (provider === "ollama") {
      try {
        const response = await fetch("http://localhost:11434/api/tags", {
          signal: AbortSignal.timeout(3000),
        });
        if (!response.ok) {
          throw new Error(`server responded with ${response.status} ${response.statusText}`);
        }
      } catch (err) {
        throw new Error("Start Ollama on this computer to search for related passages", { cause: err });
      }
    }
  }

  async searchByEmbedding(
    queryEmbedding: number[],
    limit = 8,
    similarity = 0.2,
    apiKey?: string,
    modelPreference?: string,
    requestedDimensions?: number,
  ): Promise<Array<{ score: number; document: SearchHitDoc }>> {
    const initialized = await this.initialize(
      apiKey,
      modelPreference ?? this.dbModelPreference ?? AUTO_EMBEDDING_MODEL,
      requestedDimensions ?? this.dbDimensionsPreference ?? DEFAULT_EMBEDDING_DIMENSIONS,
    );
    if (!initialized || !this.db) {
      throw new Error(this.lastError || "Embedding database is not initialized");
    }

    const vectorSearch = search as unknown as (
      db: unknown,
      params: unknown,
    ) => Promise<{ hits?: Array<{ score?: number; document?: Record<string, unknown> }> }>;

    const results = await vectorSearch(this.db, {
      mode: "vector",
      vector: {
        property: "embedding",
        value: queryEmbedding,
      },
      similarity,
      limit,
    });

    return (results.hits || [])
      .map(hit => {
        const document = hit.document || {};
        const book = typeof document.book === "string" ? document.book : "GENESIS";
        const chapter = typeof document.chapter === "number" ? document.chapter : 1;
        const verse = typeof document.verse === "number" ? document.verse : 1;
        const text = typeof document.text === "string" ? document.text : "";
        if (!text) return null;
        return {
          score: Math.max(0, Math.min(1, hit.score || 0)),
          document: { book, chapter, verse, text },
        };
      })
      .filter((item): item is { score: number; document: SearchHitDoc } => item !== null);
  }

  private async loadEmbeddings(): Promise<{
    dimensions: number;
    provider: "openai" | "ollama";
    model: string;
    verses: EmbeddingVerseRecord[];
  }> {
    const binaryLoaded = await this.loadBinaryEmbeddings();
    if (binaryLoaded) {
      return binaryLoaded;
    }

    const errors: string[] = [];
    const candidateUrls = [...new Set(EMBEDDING_JSON_URLS.map(resolveAssetUrl))];

    for (const url of candidateUrls) {
      try {
        const response = await fetch(url);
        if (!response.ok) {
          errors.push(`${url} (${response.status} ${response.statusText})`);
          continue;
        }

        const payload = (await response.json()) as EmbeddingsJson;
        const verses = Array.isArray(payload) ? payload : payload.verses;
        const first = verses?.find(v => parseEmbedding(v.embedding).length > 0);
        if (!first) {
          throw new Error("No embedding vectors found in file");
        }
        const firstEmbedding = parseEmbedding(first.embedding);
        return {
          dimensions: Array.isArray(payload)
            ? firstEmbedding.length
            : payload.dimensions || firstEmbedding.length,
          provider: Array.isArray(payload) ? "ollama" : payload.provider || "ollama",
          model: Array.isArray(payload) ? "nomic-embed-text" : payload.model || "nomic-embed-text",
          verses,
        };
      } catch (error) {
        errors.push(`${url} (${error instanceof Error ? error.message : String(error)})`);
      }
    }

    throw new Error(
      `Could not load embedding data. Expected one of: ${EMBEDDING_BINARY_ASSETS.map(
        asset => `${asset.metaUrl} + ${asset.binUrl}`,
      ).join(", ")} or ${EMBEDDING_JSON_URLS.join(", ")}. Tried: ${errors.join("; ")}`,
    );
  }

  private async loadBinaryEmbeddings(
    metaUrlOverride?: string,
    binUrlOverride?: string,
  ): Promise<{
    dimensions: number;
    provider: "openai" | "ollama";
    model: string;
    verses: EmbeddingVerseRecord[];
  } | null> {
    // When called with explicit URLs (from manifest), try only those
    const assetsToTry =
      metaUrlOverride && binUrlOverride
        ? [{ metaUrl: metaUrlOverride, binUrl: binUrlOverride }]
        : EMBEDDING_BINARY_ASSETS;

    for (const asset of assetsToTry) {
      const metaUrl = resolveAssetUrl(asset.metaUrl);
      const binUrl = resolveAssetUrl(asset.binUrl);

      let metaResponse: Response | null = null;

      try {
        const response = await fetch(metaUrl);
        if (response.ok) {
          metaResponse = response;
        }
      } catch {
        metaResponse = null;
      }

      if (!metaResponse) {
        continue;
      }

      try {
        const meta = (await metaResponse.json()) as BinaryEmbeddingMeta;
        if (!meta.dimensions) {
          continue;
        }

        if (!Array.isArray(meta.verses) || meta.verses.length === 0) {
          const bible = await this.getBibleForTranslation(meta.translation);
          if (!bible) {
            continue;
          }

          const refs = flattenBibleLayout(bible);
          if (refs.length === 0) {
            continue;
          }

          const scale = meta.quantScale || 10000;
          let binResponse: Response | null = null;

          try {
            const response = await fetch(binUrl);
            if (response.ok) {
              binResponse = response;
            }
          } catch {
            binResponse = null;
          }

          if (!binResponse) {
            continue;
          }

          const arrayBuffer = await binResponse.arrayBuffer();
          const values = new Int16Array(arrayBuffer);
          const expectedLength = refs.length * meta.dimensions;
          if (values.length < expectedLength) {
            throw new Error(
              `Binary embedding length mismatch for ${asset.binUrl}. Expected ${expectedLength}, got ${values.length}`,
            );
          }

          const verses: EmbeddingVerseRecord[] = refs.map((ref, index) => ({
            book: ref.book,
            chapter: ref.chapter,
            verse: ref.verse,
            text: ref.text,
            embedding: dequantizeEmbedding(values, index * meta.dimensions, meta.dimensions, scale),
          }));

          return {
            dimensions: meta.dimensions,
            provider: meta.provider || "ollama",
            model: meta.model || "nomic-embed-text",
            verses,
          };
        }

        const bible = await this.getBibleForTranslation(meta.translation);
        const scale = meta.quantScale || 10000;
        let binResponse: Response | null = null;

        try {
          const response = await fetch(binUrl);
          if (response.ok) {
            binResponse = response;
          }
        } catch {
          binResponse = null;
        }

        if (!binResponse) {
          continue;
        }

        const arrayBuffer = await binResponse.arrayBuffer();
        const values = new Int16Array(arrayBuffer);
        const count = meta.count ?? meta.verses.length;
        const expectedLength = count * meta.dimensions;
        if (values.length < expectedLength) {
          throw new Error(
            `Binary embedding length mismatch for ${asset.binUrl}. Expected ${expectedLength}, got ${values.length}`,
          );
        }

        const verses: EmbeddingVerseRecord[] = meta.verses.map((verse, index) => {
          const [book, chapter, verseNo, text] = Array.isArray(verse)
            ? [verse[0], verse[1], verse[2], ""]
            : [verse.book, verse.chapter, verse.verse, verse.text || ""];

          return {
            book,
            chapter,
            verse: verseNo,
            text: verseTextFromBible(bible, book, chapter, verseNo, text),
            embedding: dequantizeEmbedding(values, index * meta.dimensions, meta.dimensions, scale),
          };
        });

        return {
          dimensions: meta.dimensions,
          provider: meta.provider || "ollama",
          model: meta.model || "nomic-embed-text",
          verses,
        };
      } catch {
        continue;
      }
    }

    return null;
  }
}
