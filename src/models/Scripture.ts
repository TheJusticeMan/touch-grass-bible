import { BookShortNames, books3letter, booksOfTheBible } from "./booksOfTheBible";

/** Stable identifier for a book in the app's current 66-book canon. */
export type BookId = string & { readonly __bookId: unique symbol };
export type TranslationId = string & { readonly __translationId: unique symbol };

export type ScriptureRef = Readonly<{
  book: BookId;
  chapter: number;
  verse: number;
}>;

export type ScriptureRange = Readonly<{
  start: ScriptureRef;
  end: ScriptureRef;
}>;

export type ReferenceError = Readonly<{
  code: "unknown-book" | "invalid-number" | "invalid-osis" | "reversed-range";
  input: string;
  message: string;
}>;

export type ReferenceParseResult<T> = { ok: true; value: T } | { ok: false; error: ReferenceError };

export const CANONICAL_BOOK_IDS: readonly BookId[] = Object.freeze(
  booksOfTheBible.map(book => book as BookId),
);

const normalizeName = (name: string): string => name.trim().replace(/\s+/g, " ").toUpperCase();
const aliases = new Map<string, BookId>();

for (let index = 0; index < booksOfTheBible.length; index += 1) {
  const book = booksOfTheBible[index] as BookId;
  aliases.set(normalizeName(book), book);
  aliases.set(normalizeName(BookShortNames[index]), book);
  aliases.set(normalizeName(books3letter[index]), book);
}

// Source datasets do not all spell this title the same way.
aliases.set("SONG SOLOMON", "SONG OF SOLOMON" as BookId);
aliases.set("CANTICLES", "SONG OF SOLOMON" as BookId);

export function canonicalizeBookId(value: string): BookId | undefined {
  return aliases.get(normalizeName(value));
}

export function createScriptureRef(
  book: string,
  chapter: number,
  verse: number,
): ReferenceParseResult<ScriptureRef> {
  const canonicalBook = canonicalizeBookId(book);
  if (!canonicalBook) {
    return {
      ok: false,
      error: { code: "unknown-book", input: book, message: `Unknown Bible book: ${book}` },
    };
  }
  if (!Number.isSafeInteger(chapter) || chapter < 1 || !Number.isSafeInteger(verse) || verse < 1) {
    return {
      ok: false,
      error: {
        code: "invalid-number",
        input: `${book}.${chapter}.${verse}`,
        message: "Chapter and verse must be positive safe integers.",
      },
    };
  }
  return { ok: true, value: { book: canonicalBook, chapter, verse } };
}

export function compareScriptureRefs(left: ScriptureRef, right: ScriptureRef): number {
  return (
    CANONICAL_BOOK_IDS.indexOf(left.book) - CANONICAL_BOOK_IDS.indexOf(right.book) ||
    left.chapter - right.chapter ||
    left.verse - right.verse
  );
}

function parseSingleOsis(input: string): ReferenceParseResult<ScriptureRef> {
  const parts = input.trim().split(".");
  if (parts.length !== 3 || parts.some(part => !part.trim())) {
    return {
      ok: false,
      error: { code: "invalid-osis", input, message: `Invalid single-verse OSIS reference: ${input}` },
    };
  }
  const chapter = Number(parts[1]);
  const verse = Number(parts[2]);
  const result = createScriptureRef(parts[0], chapter, verse);
  if (!result.ok) return { ...result, error: { ...result.error, input } };
  return result;
}

/** Parse an OSIS verse or range without inventing a fallback reference. */
export function parseOsisReference(input: string): ReferenceParseResult<ScriptureRef | ScriptureRange> {
  const segments = input.trim().split("-");
  if (segments.length > 2 || segments.some(segment => !segment.trim())) {
    return {
      ok: false,
      error: { code: "invalid-osis", input, message: `Invalid OSIS reference: ${input}` },
    };
  }
  const startResult = parseSingleOsis(segments[0]);
  if (!startResult.ok) return startResult;
  if (segments.length === 1) return startResult;

  const endResult = segments[1].includes(".")
    ? parseSingleOsis(segments[1])
    : parseSingleOsis(`${startResult.value.book}.${startResult.value.chapter}.${segments[1]}`);
  if (!endResult.ok) return endResult;
  if (compareScriptureRefs(startResult.value, endResult.value) > 0) {
    return {
      ok: false,
      error: { code: "reversed-range", input, message: "The OSIS range end precedes its start." },
    };
  }
  return { ok: true, value: { start: startResult.value, end: endResult.value } };
}
