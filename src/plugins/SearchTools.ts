import type { Tool } from "../core/ToolsAPI";
import type { BibleRuntime } from "../models/BibleRuntime";
import { canonicalizeBookId, type BookId } from "../models/Scripture";
import type { LoadedStudyTranslation, TranslationToolsContext } from "./toolContexts";
import { resolveAvailableTranslation } from "./toolUtils";

export type StudyPassageInput = {
  book: string;
  chapter: number;
  startVerse: number;
  endVerse?: number;
  contextVerses?: number;
};

export type StudyVerseItem = {
  reference: string;
  text: string;
};

export type StudyPassageResult = {
  reference: string;
  translation: string;
  contextBefore: StudyVerseItem[];
  passage: StudyVerseItem[];
  contextAfter: StudyVerseItem[];
};

type GetVerseArgs = { book: string; chapter: number; verse: number; translation?: string };
type GetVerseResult = { reference: string; translation: string; text: string };
type GetChapterArgs = { book: string; chapter: number; translation?: string };
type GetChapterResult = {
  reference: string;
  translation: string;
  verses: { verse: number; text: string }[];
};
type GetPassageArgs = StudyPassageInput & { translation?: string };
type SearchBibleArgs = { query: string; translation?: string; limit?: number };
type SearchBibleResult = {
  translation: string;
  query: string;
  matches: { book: string; chapter: number; verse: number; text: string }[];
};

const MAX_PASSAGE_VERSES = 100;
const MAX_CONTEXT_VERSES = 10;
const MAX_SEARCH_RESULTS = 50;

function requireBook(bible: BibleRuntime, requestedBook: string): BookId {
  const book = canonicalizeBookId(requestedBook);
  if (!book || !bible.getBookIds().includes(book)) throw new Error(`Book not found: ${requestedBook}`);
  return book;
}

async function loadTranslation(
  context: TranslationToolsContext,
  requested: string | undefined,
  fallback = context.defaultTranslation(),
): Promise<LoadedStudyTranslation> {
  const code = resolveAvailableTranslation(requested, fallback, context.availableTranslations());
  const loaded = await context.loadTranslation(code);
  if (!loaded) throw new Error(`Translation data is unavailable: ${code}`);
  return loaded;
}

export function getPassageFromBible(
  bible: BibleRuntime,
  input: StudyPassageInput,
  translation: string,
): StudyPassageResult {
  const book = requireBook(bible, input.book);
  if (!Number.isInteger(input.chapter) || input.chapter < 1) {
    throw new Error("Chapter must be a positive integer.");
  }
  if (!Number.isInteger(input.startVerse) || input.startVerse < 1) {
    throw new Error("Start verse must be a positive integer.");
  }

  const endVerse = input.endVerse ?? input.startVerse;
  if (!Number.isInteger(endVerse) || endVerse < 1) {
    throw new Error("End verse must be a positive integer.");
  }
  if (endVerse < input.startVerse) throw new Error("End verse must be greater than or equal to start verse.");
  if (endVerse - input.startVerse + 1 > MAX_PASSAGE_VERSES) {
    throw new Error(`Passage range cannot exceed ${MAX_PASSAGE_VERSES} verses.`);
  }

  const contextVerses = input.contextVerses ?? 0;
  if (!Number.isInteger(contextVerses) || contextVerses < 0 || contextVerses > MAX_CONTEXT_VERSES) {
    throw new Error(`Context verses must be an integer between 0 and ${MAX_CONTEXT_VERSES}.`);
  }

  const chapter = bible.getChapter(book, input.chapter);
  if (!chapter) throw new Error(`Chapter not found: ${book} ${input.chapter}.`);
  const lastVerse = chapter.length;
  if (endVerse > lastVerse) throw new Error(`Verse not found: ${book} ${input.chapter}:${endVerse}.`);

  const toItem = (verse: number): StudyVerseItem => {
    const text = bible.getVerseText({ book, chapter: input.chapter, verse });
    if (text === undefined)
      throw new Error(`Verse is unavailable: ${book} ${input.chapter}:${verse} (${translation}).`);
    return { reference: `${book} ${input.chapter}:${verse}`, text };
  };
  const collect = (start: number, end: number): StudyVerseItem[] =>
    Array.from({ length: Math.max(end - start + 1, 0) }, (_, index) => toItem(start + index));
  const endLabel = endVerse === input.startVerse ? "" : `-${endVerse}`;

  return {
    reference: `${book} ${input.chapter}:${input.startVerse}${endLabel}`,
    translation,
    contextBefore: collect(Math.max(1, input.startVerse - contextVerses), input.startVerse - 1),
    passage: collect(input.startVerse, endVerse),
    contextAfter: collect(endVerse + 1, Math.min(lastVerse, endVerse + contextVerses)),
  };
}

export function createBibleGetVerseTool(
  context: TranslationToolsContext,
): Tool<GetVerseArgs, GetVerseResult> {
  return {
    displayName: "Read a Verse",
    definition: {
      function: {
        name: "bible_get_verse",
        description: "Get one verse from an available translation. Book names are case-insensitive.",
        parameters: {
          type: "object",
          properties: {
            book: { type: "string", minLength: 1, maxLength: 80 },
            chapter: { type: "integer", minimum: 1 },
            verse: { type: "integer", minimum: 1 },
            translation: { type: "string", minLength: 1, maxLength: 40 },
          },
          required: ["book", "chapter", "verse"],
          additionalProperties: false,
        },
      },
    },
    getActivityText: args =>
      `Reading ${args.book} ${args.chapter}:${args.verse} in ${args.translation || "KJV"}`,
    execute: async args => {
      const { code, bible } = await loadTranslation(context, args.translation, "KJV");
      const book = requireBook(bible, args.book);
      const text = bible.getVerseText({ book, chapter: args.chapter, verse: args.verse });
      if (text === undefined) {
        throw new Error(`Verse not found: ${book} ${args.chapter}:${args.verse} (${code})`);
      }
      return { reference: `${book} ${args.chapter}:${args.verse}`, translation: code, text };
    },
  };
}

export function createBibleGetChapterTool(
  context: TranslationToolsContext,
): Tool<GetChapterArgs, GetChapterResult> {
  return {
    displayName: "Read a Chapter",
    definition: {
      function: {
        name: "bible_get_chapter",
        description: "Get all available verses in a chapter from an available translation.",
        parameters: {
          type: "object",
          properties: {
            book: { type: "string", minLength: 1, maxLength: 80 },
            chapter: { type: "integer", minimum: 1 },
            translation: { type: "string", minLength: 1, maxLength: 40 },
          },
          required: ["book", "chapter"],
          additionalProperties: false,
        },
      },
    },
    getActivityText: args => `Reading ${args.book} ${args.chapter} in ${args.translation || "KJV"}`,
    execute: async args => {
      const { code, bible } = await loadTranslation(context, args.translation, "KJV");
      const book = requireBook(bible, args.book);
      const verses = bible.getChapter(book, args.chapter);
      if (!Number.isInteger(args.chapter) || args.chapter < 1 || !verses) {
        throw new Error(`Chapter not found: ${book} ${args.chapter} (${code})`);
      }
      return {
        reference: `${book} ${args.chapter}`,
        translation: code,
        verses: verses.flatMap(entry =>
          entry.status === "present" ? [{ verse: entry.reference.verse, text: entry.text ?? "" }] : [],
        ),
      };
    },
  };
}

export function createBibleGetPassageTool(
  context: TranslationToolsContext,
): Tool<GetPassageArgs, StudyPassageResult> {
  return {
    displayName: "Read a Passage",
    definition: {
      function: {
        name: "bible_get_passage",
        description: "Get an exact verse range plus separately labeled nearby context verses.",
        parameters: {
          type: "object",
          properties: {
            book: { type: "string", minLength: 1, maxLength: 80 },
            chapter: { type: "integer", minimum: 1 },
            startVerse: { type: "integer", minimum: 1 },
            endVerse: { type: "integer", minimum: 1 },
            contextVerses: { type: "integer", minimum: 0, maximum: MAX_CONTEXT_VERSES },
            translation: { type: "string", minLength: 1, maxLength: 40 },
          },
          required: ["book", "chapter", "startVerse"],
          additionalProperties: false,
        },
      },
    },
    getActivityText: args =>
      `Reading ${args.book} ${args.chapter}:${args.startVerse}${args.endVerse ? `-${args.endVerse}` : ""} in ${
        args.translation || context.defaultTranslation()
      }`,
    execute: async args => {
      const { code, bible } = await loadTranslation(context, args.translation);
      return getPassageFromBible(bible, args, code);
    },
  };
}

export function createBibleSearchTool(
  context: TranslationToolsContext,
): Tool<SearchBibleArgs, SearchBibleResult> {
  return {
    displayName: "Search Scripture",
    definition: {
      function: {
        name: "bible_search",
        description: "Search Bible text for a phrase and return up to 50 matching verses.",
        parameters: {
          type: "object",
          properties: {
            query: { type: "string", trim: true, minLength: 1, maxLength: 200 },
            translation: { type: "string", minLength: 1, maxLength: 40 },
            limit: { type: "integer", minimum: 1, maximum: MAX_SEARCH_RESULTS },
          },
          required: ["query"],
          additionalProperties: false,
        },
      },
    },
    getActivityText: args =>
      `Searching the Bible for ${args.query} in ${args.translation || "KJV"}`,
    execute: async args => {
      const { code, bible } = await loadTranslation(context, args.translation, "KJV");
      const query = args.query.trim();
      const limit = args.limit ?? 20;
      const matches = bible.search(query, limit).map(({ reference, text }) => ({
        book: reference.book,
        chapter: reference.chapter,
        verse: reference.verse,
        text,
      }));
      return { translation: code, query, matches };
    },
  };
}
