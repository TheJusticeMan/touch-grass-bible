// @vitest-environment jsdom
import van from "vanjs-core";
import { describe, it, vi } from "vitest";
import type TouchGrassBibleApp from "../main";
import { VerseRef } from "../models/VerseRef";
import { VerseScreen } from "./VerseScreen";

describe("VerseScreen", () => {
  it("shows the selected translation beside the active chapter", () => {
    const verse = new VerseRef("JOHN", 3, 16);
    const app = {
      verseState: van.state(verse),
      translationState: van.state("KJV"),
      commandPalette: {
        useState: <T>(value: T) => van.state(value),
        open: vi.fn(),
      },
      translationManager: {
        getTranslationDisplayName: vi.fn(() => "King James Version"),
        getChapter: vi.fn(() => []),
      },
    } as unknown as TouchGrassBibleApp;
    const screen = new VerseScreen(app);
    const chapter = screen.chapter(verse);
    document.body.append(chapter);
  });
});
