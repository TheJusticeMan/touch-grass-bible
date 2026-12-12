import { booksOfTheBible } from "./booksOfTheBible";
import {
  canonicalizeBookId,
  compareScriptureRefs,
  type BookId,
  type ScriptureRange,
  type ScriptureRef,
  type TranslationId,
} from "./Scripture";

type RawVerse = string | null | undefined;
type RawChapter = Array<RawVerse>;
type RawBook = Array<RawChapter | string | null>;
export type LegacyBibleShape = Record<string, RawBook>;

export type VerseLookup =
  | { status: "present"; reference: ScriptureRef; text: string }
  | {
      status: "omitted" | "missing" | "out-of-range" | "missing-chapter" | "missing-book";
      reference: ScriptureRef;
    };

export type VerseEntry = {
  reference: ScriptureRef;
  status: "present" | "omitted" | "missing";
  text?: string;
};

export type BibleSearchHit = { reference: ScriptureRef; text: string };

type Chapter = {
  number: number;
  verseCount: number;
  verses: Map<number, { status: "present"; text: string } | { status: "omitted" | "missing" }>;
};
type Book = { id: BookId; chapters: Map<number, Chapter> };
type SearchDocument = { reference: ScriptureRef; text: string; normalizedText: string };

/** One fully parsed translation, resident in memory with synchronous text and search access. */
export class BibleRuntime {
  readonly translationId: TranslationId;
  readonly coverage: "complete" | "partial";
  readonly books: readonly BookId[];
  private readonly bookData = new Map<BookId, Book>();
  private readonly chaptersInOrder: ScriptureRef[] = [];
  private readonly searchDocuments: SearchDocument[] = [];
  private readonly searchDocumentByReference = new Map<string, number>();

  private constructor(translationId: TranslationId, bookData: Map<BookId, Book>) {
    this.translationId = translationId;
    this.bookData = bookData;
    this.books = Object.freeze(
      booksOfTheBible.map(name => canonicalizeBookId(name)!).filter(book => bookData.has(book)),
    );
    const allBooksPresent = this.books.length === booksOfTheBible.length;
    const everyBookHasChapter = this.books.every(book => bookData.get(book)!.chapters.size > 0);
    this.coverage = allBooksPresent && everyBookHasChapter ? "complete" : "partial";

    for (const bookId of this.books) {
      const book = bookData.get(bookId)!;
      for (const chapter of [...book.chapters.values()].sort((a, b) => a.number - b.number)) {
        this.chaptersInOrder.push(Object.freeze({ book: bookId, chapter: chapter.number, verse: 1 }));
        for (let verse = 1; verse <= chapter.verseCount; verse += 1) {
          const record = chapter.verses.get(verse);
          if (record?.status === "present" && record.text.length > 0) {
            const reference = Object.freeze({ book: bookId, chapter: chapter.number, verse });
            this.searchDocumentByReference.set(
              `${bookId}\u0000${chapter.number}\u0000${verse}`,
              this.searchDocuments.length,
            );
            this.searchDocuments.push({
              reference,
              text: record.text,
              normalizedText: record.text.toLocaleLowerCase("en"),
            });
          }
        }
      }
    }
  }

  /** Parse and validate the legacy source format once; all runtime reads then use explicit IDs. */
  static fromLegacyJson(translationId: string, payload: unknown): BibleRuntime {
    if (!translationId.trim()) throw new Error("Translation ID cannot be empty.");
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new Error(`Invalid Bible data for ${translationId}: expected a book map.`);
    }

    const books = new Map<BookId, Book>();
    for (const [sourceBook, sourceValue] of Object.entries(payload)) {
      const bookId = canonicalizeBookId(sourceBook);
      if (!bookId) throw new Error(`Unknown book identifier in ${translationId}: ${sourceBook}`);
      if (books.has(bookId)) {
        throw new Error(`Duplicate book aliases in ${translationId}: ${sourceBook} resolves to ${bookId}`);
      }
      if (!Array.isArray(sourceValue)) {
        throw new Error(`Invalid book data for ${translationId}/${sourceBook}: expected an array.`);
      }
      if (sourceValue.length > 0 && sourceValue[0] !== null && typeof sourceValue[0] !== "string") {
        throw new Error(`Invalid book title slot for ${translationId}/${sourceBook}.`);
      }

      const chapters = new Map<number, Chapter>();
      for (let chapterNumber = 1; chapterNumber < sourceValue.length; chapterNumber += 1) {
        const sourceChapter = sourceValue[chapterNumber];
        if (sourceChapter === null || sourceChapter === undefined) continue;
        if (!Array.isArray(sourceChapter)) {
          throw new Error(`Invalid chapter ${sourceBook} ${chapterNumber} in ${translationId}.`);
        }
        if (sourceChapter.length > 1000) {
          throw new Error(`Unreasonable verse count in ${translationId}: ${sourceBook} ${chapterNumber}.`);
        }
        if (sourceChapter.length > 0 && sourceChapter[0] !== null && typeof sourceChapter[0] !== "string") {
          throw new Error(
            `Invalid verse placeholder at ${sourceBook} ${chapterNumber}:0 in ${translationId}.`,
          );
        }

        const verses = new Map<
          number,
          { status: "present"; text: string } | { status: "omitted" | "missing" }
        >();
        for (let verseNumber = 1; verseNumber < sourceChapter.length; verseNumber += 1) {
          const value = sourceChapter[verseNumber] as RawVerse;
          if (value === null) verses.set(verseNumber, { status: "omitted" });
          else if (value === undefined) verses.set(verseNumber, { status: "missing" });
          else if (typeof value === "string") verses.set(verseNumber, { status: "present", text: value });
          else {
            throw new Error(
              `Invalid verse value at ${sourceBook} ${chapterNumber}:${verseNumber} in ${translationId}.`,
            );
          }
        }
        chapters.set(chapterNumber, { number: chapterNumber, verseCount: sourceChapter.length - 1, verses });
      }
      books.set(bookId, { id: bookId, chapters });
    }

    if (books.size === 0) throw new Error(`Bible data for ${translationId} contains no books.`);
    return new BibleRuntime(translationId.toUpperCase() as TranslationId, books);
  }

  getBookIds(): readonly BookId[] {
    return this.books;
  }

  getChapterCount(bookId: string): number {
    const canonical = canonicalizeBookId(bookId);
    const book = canonical ? this.bookData.get(canonical) : undefined;
    return book ? Math.max(0, ...book.chapters.keys()) : 0;
  }

  getVerseCount(bookId: string, chapterNumber: number): number {
    const canonical = canonicalizeBookId(bookId);
    return (
      (canonical ? this.bookData.get(canonical)?.chapters.get(chapterNumber) : undefined)?.verseCount ?? 0
    );
  }

  getVerse(reference: Pick<ScriptureRef, "book" | "chapter" | "verse">): VerseLookup {
    const ref = reference as ScriptureRef;
    if (
      !Number.isSafeInteger(ref.chapter) ||
      ref.chapter < 1 ||
      !Number.isSafeInteger(ref.verse) ||
      ref.verse < 1
    ) {
      return { status: "out-of-range", reference: ref };
    }
    const canonical = canonicalizeBookId(ref.book);
    const book = canonical ? this.bookData.get(canonical) : undefined;
    if (!book) return { status: "missing-book", reference: ref };
    const chapter = book.chapters.get(ref.chapter);
    if (!chapter) return { status: "missing-chapter", reference: ref };
    if (ref.verse > chapter.verseCount) return { status: "out-of-range", reference: ref };
    const verse = chapter.verses.get(ref.verse);
    if (!verse) return { status: "missing", reference: ref };
    if (verse.status !== "present") return { status: verse.status, reference: ref };
    return { status: "present", reference: ref, text: verse.text };
  }

  getVerseText(reference: Pick<ScriptureRef, "book" | "chapter" | "verse">): string | undefined {
    const result = this.getVerse(reference);
    return result.status === "present" ? result.text : undefined;
  }

  getChapter(bookName: string, chapterNumber: number): VerseEntry[] | undefined {
    const bookId = canonicalizeBookId(bookName);
    const chapter = bookId ? this.bookData.get(bookId)?.chapters.get(chapterNumber) : undefined;
    if (!bookId || !chapter) return undefined;
    const rows: VerseEntry[] = [];
    for (let verse = 1; verse <= chapter.verseCount; verse += 1) {
      const record = chapter.verses.get(verse);
      rows.push({
        reference: Object.freeze({ book: bookId, chapter: chapterNumber, verse }),
        status: record?.status ?? "missing",
        ...(record?.status === "present" ? { text: record.text } : {}),
      });
    }
    return rows;
  }

  getAllVerses(): BibleSearchHit[] {
    return this.searchDocuments.map(({ reference, text }) => ({ reference, text }));
  }

  getVersesInRange(range: ScriptureRange, limit = 100): BibleSearchHit[] {
    if (!Number.isSafeInteger(limit) || limit < 1)
      throw new Error("Range result limit must be a positive integer.");
    if (compareScriptureRefs(range.start, range.end) > 0) throw new Error("Range end precedes its start.");
    for (const endpoint of [range.start, range.end]) {
      const status = this.getVerse(endpoint).status;
      if (status === "missing-book" || status === "missing-chapter" || status === "out-of-range") return [];
    }
    const startIndex = this.findDocumentBoundary(range.start, false);
    const endIndex = this.findDocumentBoundary(range.end, true);
    return this.searchDocuments
      .slice(startIndex, Math.min(endIndex, startIndex + limit))
      .map(({ reference, text }) => ({
        reference,
        text,
      }));
  }

  getRangeText(range: ScriptureRange, limit = 10): string | undefined {
    if (
      range.start.book === range.end.book &&
      range.start.chapter === range.end.chapter &&
      range.start.verse === range.end.verse
    ) {
      return this.getVerseText(range.start);
    }
    const verses = this.getVersesInRange(range, limit);
    if (verses.length === 0) return undefined;
    const truncated =
      this.findDocumentBoundary(range.end, true) - this.findDocumentBoundary(range.start, false) >
      verses.length;
    return `${verses.map(verse => verse.text).join(" ")}${truncated ? " …" : ""}`;
  }

  private findDocumentBoundary(reference: ScriptureRef, afterEqual: boolean): number {
    let low = 0;
    let high = this.searchDocuments.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      const comparison = compareScriptureRefs(this.searchDocuments[middle].reference, reference);
      if (comparison < 0 || (afterEqual && comparison === 0)) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  /** In-memory full-text search; no file I/O, JSON parsing, or network work occurs per query. */
  search(query: string, limit = 50): BibleSearchHit[] {
    const normalizedQuery = query.trim().toLocaleLowerCase("en");
    if (!normalizedQuery) return [];
    if (!Number.isSafeInteger(limit) || limit < 1)
      throw new Error("Search limit must be a positive integer.");
    const matches: BibleSearchHit[] = [];
    for (const document of this.searchDocuments) {
      if (!document.normalizedText.includes(normalizedQuery)) continue;
      matches.push({ reference: document.reference, text: document.text });
      if (matches.length >= limit) break;
    }
    return matches;
  }

  getRandomVerse(random = Math.random): ScriptureRef {
    if (this.searchDocuments.length === 0)
      throw new Error(`Translation ${this.translationId} has no searchable verses.`);
    const sample = random();
    if (!Number.isFinite(sample) || sample < 0 || sample >= 1) {
      throw new Error("Random source must return a value in [0, 1).");
    }
    return this.searchDocuments[Math.floor(sample * this.searchDocuments.length)].reference;
  }

  getDistance(reference: Pick<ScriptureRef, "book" | "chapter" | "verse">): number {
    const valid = this.getVerse(reference);
    if (valid.status !== "present") return 0;
    const book = canonicalizeBookId(reference.book);
    if (!book) return 0;
    const index = this.searchDocumentByReference.get(
      `${book}\u0000${reference.chapter}\u0000${reference.verse}`,
    );
    return index === undefined || this.searchDocuments.length <= 1
      ? 0
      : index / (this.searchDocuments.length - 1);
  }

  getReferenceAtDistance(distance: number): ScriptureRef {
    if (this.searchDocuments.length === 0)
      throw new Error(`Translation ${this.translationId} has no searchable verses.`);
    if (!Number.isFinite(distance)) throw new Error("Distance must be finite.");
    const position = Math.min(1, Math.max(0, distance));
    const index = Math.round(position * (this.searchDocuments.length - 1));
    return this.searchDocuments[index].reference;
  }

  getNextChapter(reference: Pick<ScriptureRef, "book" | "chapter" | "verse">): ScriptureRef {
    const index = this.chaptersInOrder.findIndex(
      chapter => chapter.book === reference.book && chapter.chapter === reference.chapter,
    );
    if (index < 0 || this.chaptersInOrder.length === 0) throw new Error("Reference chapter is unavailable.");
    return this.chaptersInOrder[(index + 1) % this.chaptersInOrder.length];
  }

  getPreviousChapter(reference: Pick<ScriptureRef, "book" | "chapter" | "verse">): ScriptureRef {
    const index = this.chaptersInOrder.findIndex(
      chapter => chapter.book === reference.book && chapter.chapter === reference.chapter,
    );
    if (index < 0 || this.chaptersInOrder.length === 0) throw new Error("Reference chapter is unavailable.");
    return this.chaptersInOrder[(index - 1 + this.chaptersInOrder.length) % this.chaptersInOrder.length];
  }
}
