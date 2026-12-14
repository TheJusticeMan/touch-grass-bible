import { readFileSync, writeFileSync } from "fs";
import type { DataBibleTranslationFile } from "../../src/models/DataTypes";
import { embeddingAssetBaseName } from "./embedding-output-paths";

type Provider = "openai" | "ollama";
type BibleData = DataBibleTranslationFile;

type EmbeddingMetaOutput = {
  provider: Provider;
  model: string;
  dimensions: number;
  quantScale?: number;
  translation?: string;
};

type EmbeddingProvider = {
  provider: Provider;
  model: string;
  embed: (input: string) => Promise<number[]>;
};

const EMBED_PROVIDER = (process.env.EMBED_PROVIDER || "ollama").toLowerCase() as Provider;
const EMBED_TRANSLATION_PATH = process.env.EMBED_TRANSLATION_PATH || "data/translations/KJV.json";

function resolveOutputPaths(provider: EmbeddingProvider): { metaPath: string; binPath: string } {
  const baseName = embeddingAssetBaseName("verse", provider.provider, provider.model, EMBED_DIMENSIONS);
  return {
    metaPath: process.env.EMBED_OUTPUT_META_PATH || `processing/${baseName}.meta.json`,
    binPath: process.env.EMBED_OUTPUT_BIN_PATH || `processing/${baseName}.bin`,
  };
}

function resolveTranslationCode(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  const fileName = normalized.split("/").pop() || "";
  const dotIndex = fileName.lastIndexOf(".");
  const stem = dotIndex > 0 ? fileName.slice(0, dotIndex) : fileName;
  return stem.toUpperCase();
}

const OPENAI_BASE_URL = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
const OPENAI_MODEL = process.env.OPENAI_MODEL || "text-embedding-3-small";
const OPENAI_API_KEY = process.env.OPENAI_API_KEY || "";

const OLLAMA_URL = process.env.OLLAMA_URL || "http://localhost:11434/api/embed";
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "nomic-embed-text";
const EMBED_DIMENSIONS = Number(process.env.EMBED_DIMENSIONS ?? "256");
const EMBED_QUANT_SCALE = Math.max(
  1,
  Math.min(32767, parseInt(process.env.EMBED_QUANT_SCALE || "10000", 10) || 10000),
);

if (!Number.isInteger(EMBED_DIMENSIONS) || EMBED_DIMENSIONS < 0 || EMBED_DIMENSIONS > 4096) {
  throw new Error("EMBED_DIMENSIONS must be an integer from 0 to 4096 (0 uses the model default)");
}

function createOpenAIProvider(): EmbeddingProvider {
  if (!OPENAI_API_KEY) {
    throw new Error("OPENAI_API_KEY is required when EMBED_PROVIDER=openai");
  }

  return {
    provider: "openai",
    model: OPENAI_MODEL,
    embed: async (input: string): Promise<number[]> => {
      const response = await fetch(`${OPENAI_BASE_URL}/embeddings`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${OPENAI_API_KEY}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: OPENAI_MODEL,
          input,
          ...(EMBED_DIMENSIONS > 0 && OPENAI_MODEL.startsWith("text-embedding-3")
            ? { dimensions: EMBED_DIMENSIONS }
            : {}),
        }),
      });

      if (!response.ok) {
        const body = await response.text();
        throw new Error(`OpenAI embedding request failed: ${response.status} ${response.statusText} ${body}`);
      }

      const payload = (await response.json()) as {
        data?: Array<{ embedding?: number[] }>;
      };

      const embedding = payload.data?.[0]?.embedding;
      if (!embedding || !Array.isArray(embedding)) {
        throw new Error("OpenAI embedding response missing data[0].embedding");
      }
      return embedding;
    },
  };
}

function createOllamaProvider(): EmbeddingProvider {
  return {
    provider: "ollama",
    model: OLLAMA_MODEL,
    embed: async (input: string): Promise<number[]> => {
      const response = await fetch(OLLAMA_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: OLLAMA_MODEL,
          input,
          ...(EMBED_DIMENSIONS > 0 ? { dimensions: EMBED_DIMENSIONS } : {}),
        }),
      });

      if (!response.ok) {
        const body = await response.text();
        throw new Error(`Ollama embedding request failed: ${response.status} ${response.statusText} ${body}`);
      }

      const payload = (await response.json()) as { embeddings?: number[][] };
      const embedding = payload.embeddings?.[0];
      if (!embedding || !Array.isArray(embedding)) {
        throw new Error("Ollama embedding response missing embeddings[0]");
      }
      return embedding;
    },
  };
}

function getProvider(): EmbeddingProvider {
  if (EMBED_PROVIDER === "openai") {
    return createOpenAIProvider();
  }
  return createOllamaProvider();
}

function flattenBible(
  bible: BibleData,
): Array<{ book: string; chapter: number; verse: number; text: string }> {
  const rows: Array<{ book: string; chapter: number; verse: number; text: string }> = [];

  for (const book of Object.keys(bible)) {
    const chapters = bible[book];
    for (let chapterIndex = 1; chapterIndex < chapters.length; chapterIndex++) {
      const chapter = chapters[chapterIndex];
      if (!Array.isArray(chapter)) continue;
      for (let verseIndex = 1; verseIndex < chapter.length; verseIndex++) {
        const text = chapter[verseIndex];
        if (!text) continue;
        rows.push({
          book,
          chapter: chapterIndex,
          verse: verseIndex,
          text,
        });
      }
    }
  }

  return rows;
}

function fitEmbeddingDimensions(embedding: number[], dimensions: number): number[] {
  if (dimensions === 0) return embedding;
  if (embedding.length < dimensions) {
    throw new Error(
      `The embedding model returned ${embedding.length} dimensions; ${dimensions} were requested`,
    );
  }

  const output = embedding.slice(0, dimensions);
  let norm = 0;
  for (const value of output) norm += value * value;
  norm = Math.sqrt(norm);
  if (norm > 0) {
    for (let index = 0; index < output.length; index += 1) output[index] /= norm;
  }
  return output;
}

function quantizeEmbedding(embedding: number[], scale: number): Int16Array {
  const out = new Int16Array(embedding.length);
  for (let i = 0; i < embedding.length; i++) {
    const quantized = Math.round(embedding[i] * scale);
    out[i] = Math.max(-32768, Math.min(32767, quantized));
  }
  return out;
}

function formatDuration(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;

  if (hours > 0) {
    return `${hours}h ${minutes}m ${seconds}s`;
  }
  if (minutes > 0) {
    return `${minutes}m ${seconds}s`;
  }
  return `${seconds}s`;
}

async function run(): Promise<void> {
  const provider = getProvider();
  const { metaPath, binPath } = resolveOutputPaths(provider);
  const translationCode = resolveTranslationCode(EMBED_TRANSLATION_PATH);
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  const source = JSON.parse(readFileSync(EMBED_TRANSLATION_PATH, "utf8")) as BibleData;
  const verses = flattenBible(source);

  if (verses.length === 0) {
    throw new Error(`No verses found in ${EMBED_TRANSLATION_PATH}`);
  }

  const start = Date.now();
  let nextLogAt = 500;

  const packedValues: number[] = [];
  let dimensions = 0;

  for (let i = 0; i < verses.length; i++) {
    const current = verses[i];
    const embedding = fitEmbeddingDimensions(await provider.embed(current.text), EMBED_DIMENSIONS);
    if (!dimensions) {
      dimensions = embedding.length;
    }
    if (embedding.length !== dimensions) {
      throw new Error(
        `Embedding size mismatch at ${current.book} ${current.chapter}:${current.verse}. Expected ${dimensions}, got ${embedding.length}`,
      );
    }

    const quantized = quantizeEmbedding(embedding, EMBED_QUANT_SCALE);
    for (let j = 0; j < quantized.length; j++) {
      packedValues.push(quantized[j]);
    }

    const processed = i + 1;
    if (processed >= nextLogAt || processed === verses.length) {
      const percentage = ((processed / verses.length) * 100).toFixed(2);
      const elapsedSeconds = (Date.now() - start) / 1000;
      const itemsPerSecond = processed / Math.max(1, elapsedSeconds);
      const remaining = verses.length - processed;
      const etaSeconds = remaining / itemsPerSecond;
      console.log(
        `Progress: ${processed}/${verses.length} (${percentage}%) | elapsed ${formatDuration(elapsedSeconds)} | ETA ${formatDuration(etaSeconds)}`,
      );
      nextLogAt += 500;
    }
  }

  const output: EmbeddingMetaOutput = {
    provider: provider.provider,
    model: provider.model,
    dimensions,
  };

  if (EMBED_QUANT_SCALE !== 10000) {
    output.quantScale = EMBED_QUANT_SCALE;
  }

  if (translationCode) {
    output.translation = translationCode;
  }

  const packed = Int16Array.from(packedValues);

  // eslint-disable-next-line security/detect-non-literal-fs-filename
  writeFileSync(metaPath, JSON.stringify(output), "utf8");
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  writeFileSync(binPath, Buffer.from(packed.buffer, packed.byteOffset, packed.byteLength));

  const elapsedSeconds = ((Date.now() - start) / 1000).toFixed(2);
  console.log(`Embedding generation complete in ${elapsedSeconds}s`);
  console.log(`Provider: ${provider.provider}`);
  console.log(`Model: ${provider.model}`);
  console.log(`Verses embedded: ${verses.length}`);
  console.log(`Dimensions: ${dimensions}`);
  console.log(`Quant scale: ${EMBED_QUANT_SCALE}`);
  console.log(`Meta output: ${metaPath}`);
  console.log(`Binary output: ${binPath}`);
}

run().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
