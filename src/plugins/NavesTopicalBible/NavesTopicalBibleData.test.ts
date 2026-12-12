import { describe, expect, test } from "vitest";
import { BibleRuntime } from "../../models/BibleRuntime";
import { VerseRef } from "../../models/VerseRef";
import {
  buildNaveIndex,
  findTopicsForVerse,
  getChildTopics,
  getReferenceStartVerse,
  getRelatedTopics,
  referenceContainsVerse,
  type NaveTopic,
} from "./NavesTopicalBibleData";

const testRuntime = BibleRuntime.fromLegacyJson("KJV", {
  GENESIS: [null, [null, "In the beginning", "And the earth"]],
  EXODUS: [null, [null, "Now these are the names"], [null, "And God spake"]],
  LEVITICUS: [null, [null, "And the LORD called unto Moses"]],
  JOHN: [
    null,
    [null, "In the beginning was the Word"],
    [null, "There was a man"],
    [null, "For God so loved", "For God sent not", "He that believeth"],
  ],
  "1 CORINTHIANS": [null, ...Array.from({ length: 13 }, () => [null, "Love is patient"])],
});

const sampleTopics: NaveTopic[] = [
  {
    title: "LOVE",
    verses: ["John.3.1-John.3.3"],
    relatedTopics: ["CHARITY"],
    subtopics: [
      {
        title: "God's love",
        verses: ["John.3"],
        relatedTopics: [],
        subtopics: [],
      },
    ],
  },
  {
    title: "CHARITY",
    verses: ["1Cor.13"],
    relatedTopics: [],
    subtopics: [],
  },
];

describe("NavesTopicalBibleData", () => {
  test("buildNaveIndex flattens topics and preserves navigation links", () => {
    const index = buildNaveIndex(sampleTopics);
    const loveTopic = index.topLevelByTitle.get("LOVE");

    expect(index.nodes).toHaveLength(3);
    expect(loveTopic?.fullTitle).toBe("LOVE");
    expect(getChildTopics(index, loveTopic!)[0]?.fullTitle).toBe("LOVE > God's love");
    expect(getRelatedTopics(index, loveTopic!).map(topic => topic.title)).toEqual(["CHARITY"]);
  });

  test("referenceContainsVerse matches ranges using the supplied Bible structure", () => {
    expect(referenceContainsVerse("John.3.1-John.3.3", new VerseRef("JOHN", 3, 2), testRuntime)).toBe(true);
    expect(referenceContainsVerse("John.3", new VerseRef("JOHN", 3, 2), testRuntime)).toBe(true);
    expect(referenceContainsVerse("Exod", new VerseRef("EXODUS", 2, 1), testRuntime)).toBe(true);
    expect(referenceContainsVerse("John.3.1-John.3.3", new VerseRef("JOHN", 3, 4), testRuntime)).toBe(false);
  });

  test("getReferenceStartVerse returns the first verse in the Nave reference", () => {
    const verse = getReferenceStartVerse("John.3.1-John.3.3", testRuntime);

    expect(verse?.book).toBe("JOHN");
    expect(verse?.chapter).toBe(3);
    expect(verse?.verse).toBe(1);
  });

  test("findTopicsForVerse returns both parent and nested matching topics", () => {
    const index = buildNaveIndex(sampleTopics);
    const matches = findTopicsForVerse(index, new VerseRef("JOHN", 3, 2), testRuntime);

    expect(matches.map(topic => topic.fullTitle)).toEqual(["LOVE", "LOVE > God's love"]);
  });
});
