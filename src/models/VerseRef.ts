import { BookShortNames, books3letter, booksOfTheBible } from "./booksOfTheBible";
import {
  compareScriptureRefs,
  createScriptureRef,
  parseOsisReference,
  type ScriptureRange,
  type ScriptureRef,
} from "./Scripture";

/** A validated-at-boundaries location; it owns no translation or Bible data. */
export class VerseRef implements ScriptureRef {
  static readonly booksOfTheBible: readonly string[] = Object.freeze([...booksOfTheBible]);
  static readonly BookShortNames: readonly string[] = Object.freeze([...BookShortNames]);
  static readonly books3letter: readonly string[] = Object.freeze([...books3letter]);

  constructor(book: string = "GENESIS", chapter = 1, verse = 1) {
    const result = createScriptureRef(book, chapter, verse);
    if (!result.ok) throw new Error(result.error.message);
    this.book = result.value.book;
    this.chapter = result.value.chapter;
    this.verse = result.value.verse;
    Object.freeze(this);
  }
  readonly book: ScriptureRef["book"];
  readonly chapter: number;
  readonly verse: number;

  static parseOSIS(osis: string) {
    return parseOsisReference(osis);
  }

  /** Parse one verse. Ranges must be handled with parseOSIS so the endpoint is not discarded. */
  static fromOSIS(osis: string): VerseRef {
    const result = parseOsisReference(osis);
    if (!result.ok) throw new Error(result.error.message);
    if ("start" in result.value) {
      throw new Error("OSIS range supplied where a single verse was required.");
    }
    return new VerseRef(result.value.book, result.value.chapter, result.value.verse);
  }

  isSameChapter(value: Pick<ScriptureRef, "book" | "chapter">): boolean {
    return this.book === value.book && this.chapter === value.chapter;
  }

  isSame(value: ScriptureRef): boolean {
    return this.book === value.book && this.chapter === value.chapter && this.verse === value.verse;
  }

  toOSIS(): string {
    const bookIndex = VerseRef.booksOfTheBible.indexOf(this.book);
    const bookCode = VerseRef.BookShortNames[bookIndex] || this.book;
    return `${bookCode}.${this.chapter}.${this.verse}`;
  }

  get OSIS(): string {
    return this.toOSIS();
  }

  toString(): string {
    return `${this.book.toTitleCase()} ${this.chapter}:${this.verse}`;
  }

  toChapterString(): string {
    return `${this.book.toTitleCase()} ${this.chapter}`;
  }

  get letter3(): string {
    return VerseRef.books3letter[VerseRef.booksOfTheBible.indexOf(this.book)] || this.book;
  }

  get YouVersionURL(): string {
    return `https://www.bible.com/bible/1/${this.letter3}.${this.chapter}.${this.verse}`;
  }

  get blbURL(): string {
    return `https://www.blueletterbible.org/kjv/${this.letter3}/${this.chapter}/${this.verse}`;
  }

  getGatewayURL(translation = "KJV"): string {
    const book = this.book === "SONG SOLOMON" ? "SONG OF SOLOMON" : this.book;
    return `https://www.biblegateway.com/passage/?search=${encodeURIComponent(`${book} ${this.chapter}:${this.verse}`)}&version=${encodeURIComponent(translation)}`;
  }

  get gatewayURL(): string {
    return this.getGatewayURL();
  }
}

/** Immutable OSIS verse or passage reference with explicit start and end. */
export class VerseRefRange implements ScriptureRange {
  readonly start: VerseRef;
  readonly end: VerseRef;

  constructor(start: VerseRef, end: VerseRef = start) {
    if (compareScriptureRefs(start, end) > 0) throw new Error("Range end precedes its start.");
    this.start = start;
    this.end = end;
    Object.freeze(this);
  }

  get book(): ScriptureRef["book"] {
    return this.start.book;
  }

  get chapter(): number {
    return this.start.chapter;
  }

  get verse(): number {
    return this.start.verse;
  }

  static fromOSIS(osis: string): VerseRefRange {
    const result = parseOsisReference(osis);
    if (!result.ok) throw new Error(result.error.message);
    if ("start" in result.value) {
      return new VerseRefRange(
        new VerseRef(result.value.start.book, result.value.start.chapter, result.value.start.verse),
        new VerseRef(result.value.end.book, result.value.end.chapter, result.value.end.verse),
      );
    }
    return new VerseRefRange(new VerseRef(result.value.book, result.value.chapter, result.value.verse));
  }

  get isRange(): boolean {
    return !this.start.isSame(this.end);
  }

  contains(reference: ScriptureRef): boolean {
    return compareScriptureRefs(this.start, reference) <= 0 && compareScriptureRefs(reference, this.end) <= 0;
  }

  toOSIS(): string {
    return this.isRange ? `${this.start.toOSIS()}-${this.end.toOSIS()}` : this.start.toOSIS();
  }

  get OSIS(): string {
    return this.toOSIS();
  }

  toString(): string {
    if (!this.isRange) return this.start.toString();
    let endLabel: string;
    if (this.start.book !== this.end.book) {
      endLabel = `${this.end.book.toTitleCase()} ${this.end.chapter}:${this.end.verse}`;
    } else if (this.start.chapter !== this.end.chapter) {
      endLabel = `${this.end.chapter}:${this.end.verse}`;
    } else {
      endLabel = String(this.end.verse);
    }
    return `${this.start.toString()}–${endLabel}`;
  }
}

export function parseVerseReference(osis: string): VerseRef | VerseRefRange {
  const result = parseOsisReference(osis);
  if (!result.ok) throw new Error(result.error.message);
  if ("start" in result.value) {
    return new VerseRefRange(
      new VerseRef(result.value.start.book, result.value.start.chapter, result.value.start.verse),
      new VerseRef(result.value.end.book, result.value.end.chapter, result.value.end.verse),
    );
  }
  return new VerseRef(result.value.book, result.value.chapter, result.value.verse);
}

export type OSIS = string;
export type translation = string;
/** @deprecated Raw importer shape. Runtime consumers should use `BibleRuntime`. */
export type bibleData = Record<string, Array<Array<string | null> | string | null>>;
