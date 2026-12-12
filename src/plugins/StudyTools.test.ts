import { van } from "@touchgrass/framework";
import { describe, expect, it, vi } from "vitest";
import type { PluginMetadata } from "../core/Plugin";
import { ToolsAPI, type ToolEntry } from "../core/ToolsAPI";
import type TouchGrassBibleApp from "../main";
import { BibleRuntime } from "../models/BibleRuntime";
import { VerseRef } from "../models/VerseRef";
import NavesTopicalBiblePlugin from "./NavesTopicalBible/NavesTopicalBible";
import BibleSearchPlugin from "./Search";
import type { StudyPassageResult } from "./SearchTools";
import TSK from "./TSK";
import TranslationsPlugin from "./Translations";

const manifest: PluginMetadata = {
  id: "study-test",
  name: "Study Test",
  description: "",
  version: "1.0.0",
};

function makeChapter(verses: Record<number, string>): Array<string | null> {
  const lastVerse = Math.max(...Object.keys(verses).map(Number));
  const chapter = Array<string | null>(lastVerse + 1).fill(null);
  for (const [verse, text] of Object.entries(verses)) chapter[Number(verse)] = text;
  return chapter;
}

const bible = {
  JOHN: [null, null, null, makeChapter({ 15: "Greater love", 16: "KJV text", 17: "KJV follow-up" })],
  ROMANS: [null, null, null, null, null, makeChapter({ 8: "God commendeth his love" })],
  "1 JOHN": [null, null, null, null, makeChapter({ 9: "God sent his Son" })],
};
const webBible = {
  ...bible,
  JOHN: [null, null, null, makeChapter({ 15: "Greater love", 16: "WEB text", 17: "WEB follow-up" })],
};
const naveTopics = [
  {
    title: "FORGIVENESS",
    subtopics: [
      {
        title: "INSTANCES",
        subtopics: [],
        verses: ["John.3.16"],
        relatedTopics: ["Mercy"],
      },
    ],
    verses: ["John.3.16"],
    relatedTopics: ["Mercy"],
  },
];
const crossReferences = {
  "John.3.16": [
    ["Rom.5.8", 10],
    ["1John.4.9", 5],
    ["John.3.16-John.3.17", 4],
  ],
};

function makeApp(): TouchGrassBibleApp {
  const toolsAPI = new ToolsAPI();
  const translations = {
    KJV: BibleRuntime.fromLegacyJson("KJV", bible),
    WEB: BibleRuntime.fromLegacyJson("WEB", webBible),
  };
  return {
    toolsAPI,
    files: {
      loadJSON: vi.fn(async (path: string) =>
        path.endsWith("crossrefs.json") ? crossReferences : naveTopics,
      ),
    },
    translationState: { val: "KJV" },
    translationManager: {
      availableTranslations: ["KJV", "WEB"],
      ensureLoaded: vi.fn(async (code: string) => translations[code as keyof typeof translations]),
      getTranslationMetadata: vi.fn((code: string) => ({
        id: code,
        shortName: code,
        name: `${code} Bible`,
        language: "en",
        source: { provider: "test", module: null, edition: null },
        rights: { statement: null },
        asset: { path: `${code}.json`, sha256: "0".repeat(64), bytes: 1 },
      })),
    },
    commandPalette: {
      registerPalette: vi.fn(),
      unregisterPalette: vi.fn(),
      useState: (value: unknown) => van.state(value),
    },
    addVerseAction: vi.fn(),
    removeVerseAction: vi.fn(),
    console: { log: vi.fn(), warn: vi.fn(), error: vi.fn() },
  } as unknown as TouchGrassBibleApp;
}

async function runTool<TResult>(
  app: TouchGrassBibleApp,
  name: string,
  args: Record<string, unknown>,
): Promise<TResult> {
  const tool = app.toolsAPI.getTools().find(entry => entry.definition.function.name === name);
  if (!tool) throw new Error(`Tool not registered: ${name}`);
  return (await app.toolsAPI.executeTool(tool as ToolEntry, args)) as TResult;
}

describe("study tools registered by their feature plugins", () => {
  it("provides verse, chapter, and full-text lookup from the Search plugin", async () => {
    const app = makeApp();
    const plugin = new BibleSearchPlugin(app, manifest);
    await plugin.load();
    try {
      const verse = await runTool<{ reference: string; translation: string; text: string }>(
        app,
        "bible_get_verse",
        { book: "John", chapter: 3, verse: 16 },
      );
      expect(verse).toEqual({ reference: "JOHN 3:16", translation: "KJV", text: "KJV text" });

      const chapter = await runTool<{ verses: { verse: number; text: string }[] }>(app, "bible_get_chapter", {
        book: "John",
        chapter: 3,
      });
      expect(chapter.verses).toContainEqual({ verse: 16, text: "KJV text" });

      const search = await runTool<{ matches: { book: string; chapter: number; verse: number }[] }>(
        app,
        "bible_search",
        { query: "KJV text", limit: 1 },
      );
      expect(search.matches[0]).toMatchObject({ book: "JOHN", chapter: 3, verse: 16 });
    } finally {
      await plugin.unload();
    }
  });

  it("gets an exact passage with separate context from the Search plugin", async () => {
    const app = makeApp();
    const plugin = new BibleSearchPlugin(app, manifest);
    await plugin.load();
    try {
      const result = await runTool<StudyPassageResult>(app, "bible_get_passage", {
        book: "John",
        chapter: 3,
        startVerse: 16,
        endVerse: 17,
        contextVerses: 1,
      });
      expect(result).toMatchObject({
        reference: "JOHN 3:16-17",
        translation: "KJV",
        passage: [
          { reference: "JOHN 3:16", text: "KJV text" },
          { reference: "JOHN 3:17", text: "KJV follow-up" },
        ],
        contextBefore: [{ reference: "JOHN 3:15", text: "Greater love" }],
      });
    } finally {
      await plugin.unload();
    }
  });

  it("compares selected translations separately from the Translations plugin", async () => {
    const app = makeApp();
    const plugin = new TranslationsPlugin(app, manifest);
    await plugin.load();
    try {
      const available = await runTool<{ code: string; name: string }[]>(app, "bible_list_translations", {});
      expect(available.map(entry => entry.code)).toEqual(["KJV", "WEB"]);

      const result = await runTool<{ translations: StudyPassageResult[] }>(
        app,
        "bible_compare_translations",
        {
          book: "John",
          chapter: 3,
          startVerse: 16,
          translations: ["KJV", "WEB"],
        },
      );
      expect(result.translations.map((entry: { translation: string }) => entry.translation)).toEqual([
        "KJV",
        "WEB",
      ]);
      expect(
        result.translations.map((entry: { passage: { text: string }[] }) => entry.passage[0].text),
      ).toEqual(["KJV text", "WEB text"]);
    } finally {
      await plugin.unload();
    }
  });

  it("retains range endpoints for TSK display and maps legacy lookups to the start verse", () => {
    const app = makeApp();
    const plugin = new TSK(app, manifest);
    plugin.crossRefs = {
      "John.3.16": [["John.3.16-John.3.17", 10]],
    };
    const source = new VerseRef("JOHN", 3, 16);

    expect(plugin.crossReferenceRangesForVerse(source)[0].toString()).toBe("John 3:16–17");
    expect(plugin.crossRefsForVerse(source)).toEqual([new VerseRef("JOHN", 3, 16)]);
  });

  it("returns ranked and source-labeled cross references from TSK+", async () => {
    const app = makeApp();
    const plugin = new TSK(app, manifest);
    await plugin.load();
    try {
      const result = await runTool<{
        source: string;
        references: {
          osis: string;
          startOsis: string;
          endOsis: string;
          isRange: boolean;
          votes: number;
          text: string | null;
        }[];
      }>(app, "bible_get_cross_references", { osis: "John.3.16" });
      expect(result.source).toBe("Treasury of Scripture Knowledge (TSK+)");
      expect(result.references[0]).toMatchObject({
        osis: "Rom.5.8",
        votes: 10,
        text: "God commendeth his love",
      });
      expect(result.references.find(reference => reference.isRange)).toMatchObject({
        reference: "John 3:16–17",
        osis: "John.3.16-John.3.17",
        startOsis: "John.3.16",
        endOsis: "John.3.17",
        votes: 4,
        text: "KJV text KJV follow-up",
      });
    } finally {
      await plugin.unload();
    }
  });

  it("searches and fetches Naves topics with their source labels", async () => {
    const app = makeApp();
    const plugin = new NavesTopicalBiblePlugin(app, manifest);
    await plugin.load();
    try {
      const search = await runTool<{ source: string; topics: { id: string }[] }>(app, "bible_search_topics", {
        query: "forgiveness",
      });
      expect(search.source).toBe("Nave's Topical Bible");
      expect(search.topics[0].id).toBe("FORGIVENESS");

      const topic = await runTool<{ verses: string[]; subtopics: { id: string; title: string }[] }>(
        app,
        "bible_get_topic",
        { topicId: search.topics[0].id },
      );
      expect(topic.verses).toEqual(["John.3.16"]);
      expect(topic.subtopics).toEqual([{ id: "FORGIVENESS > INSTANCES", title: "INSTANCES" }]);
    } finally {
      await plugin.unload();
    }
  });
});
