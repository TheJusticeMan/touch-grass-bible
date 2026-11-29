import type { bibleData } from "../models/VerseRef";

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

export type NaveStudyNode = {
  id: string;
  title: string;
  fullTitle: string;
  path: string[];
  depth: number;
  parentId: string | null;
  childIds: string[];
  verses: string[];
  relatedTopics: string[];
};

export function resolveAvailableTranslation(
  requested: string | undefined,
  defaultTranslation: string,
  availableTranslations: string[],
): string;
export function getPassageFromBible(
  bible: bibleData,
  input: StudyPassageInput,
  translation: string,
): StudyPassageResult;
export function rankCrossReferences(
  crossReferences: Record<string, [string, number][]>,
  osis: string,
  limit?: number,
): { reference: string; votes: number }[];
export function searchNaveTopics<T extends NaveStudyNode>(nodes: T[], query: string, limit?: number): T[];
export function getNaveTopic<T extends NaveStudyNode>(nodes: T[], topicId: string): T | undefined;
