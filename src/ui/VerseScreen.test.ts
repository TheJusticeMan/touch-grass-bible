// @vitest-environment jsdom
import { Plus } from "lucide";
import van from "vanjs-core";
import { describe, expect, it, vi } from "vitest";
import type TouchGrassBibleApp from "../main";
import { VerseRef } from "../models/VerseRef";
import { VerseScreen } from "./VerseScreen";

describe("VerseScreen", () => {
  it("renders returned verse-action content and dismisses it on an outside click", async () => {
    const verse = new VerseRef("JOHN", 3, 16);
    const renderActionContent = vi.fn(() => {
      const content = document.createElement("p");
      content.className = "action-content";
      content.textContent = "Saved passage";
      return content;
    });
    const onTrigger = vi.fn(() => renderActionContent);
    const app = {
      verseState: van.state(verse),
      translationState: van.state("KJV"),
      verseActions: van.state([
        {
          id: "save-passage",
          name: "Save passage",
          icon: Plus,
          isAvailable: () => true,
          onTrigger,
        },
      ]),
      commandPalette: {
        useState: <T>(value: T) => van.state(value),
        open: vi.fn(),
      },
      translationManager: {
        getTranslationDisplayName: vi.fn(() => "King James Version"),
        getChapter: vi.fn(() => [
          {
            status: "present",
            text: "For God so loved the world",
            reference: { book: "JOHN", chapter: 3, verse: 16 },
          },
        ]),
      },
    } as unknown as TouchGrassBibleApp;
    const chapter = new VerseScreen(app).chapter(verse);
    document.body.append(chapter);

    await vi.waitFor(() => expect(document.querySelector(".info-container .icon-button")).not.toBeNull());
    document.querySelector<HTMLElement>(".info-container .icon-button")!.click();

    await vi.waitFor(() =>
      expect(document.querySelector(".action-content")?.textContent).toBe("Saved passage"),
    );
    expect(onTrigger).toHaveBeenCalledWith(
      expect.objectContaining({
        verse: expect.objectContaining({ book: "JOHN", chapter: 3, verse: 16 }),
        event: expect.any(MouseEvent),
      }),
    );
    expect(renderActionContent).toHaveBeenCalled();

    document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await vi.waitFor(() => expect(document.querySelector(".action-content")).toBeNull());
  });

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
