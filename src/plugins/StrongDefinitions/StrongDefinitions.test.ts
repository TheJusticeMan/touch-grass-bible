// @vitest-environment jsdom
import { van } from "@touchgrass/framework";
import { describe, expect, it, vi } from "vitest";
import type TouchGrassBibleApp from "../../main";
import { BibleRuntime } from "../../models/BibleRuntime";
import { VerseRef, type bibleData } from "../../models/VerseRef";
import StrongDefinitionsPlugin, {
  parseStrongNumbers,
  parseStrongReferences,
  parseStrongTags,
  type StrongDefinition,
} from "./StrongDefinitions";

const definitions: StrongDefinition[] = [
  {
    number: "H7225",
    lemma: "ראשׁית",
    transliteration: "re'shith",
    pronunciation: "ray-sheeth",
    definition: "From the same as H7218; the first in place or time.",
  },
  {
    number: "H7218",
    lemma: "ראשׁ",
    transliteration: "rosh",
    pronunciation: "roshe",
    definition: "The head; compare G2316.",
  },
  {
    number: "G2316",
    lemma: "θεός",
    transliteration: "theos",
    pronunciation: "theh-os",
    definition: "A deity; compare H7225.",
  },
  {
    number: "G25",
    lemma: "ἀγαπάω",
    transliteration: "agapao",
    pronunciation: "ag-ap-ah-o",
    definition: "To love; compare G5368.",
  },
  {
    number: "G5368",
    lemma: "φιλέω",
    transliteration: "phileo",
    pronunciation: "fil-eh-o",
    definition: "To be a friend; to have affection for.",
  },
];

function makeApp(strongBible: bibleData = {}) {
  const registerPalette = vi.fn();
  const addVerseAction = vi.fn();
  const loadJSON = vi.fn().mockResolvedValue(definitions);
  const app = {
    files: { loadJSON },
    commandPalette: { registerPalette, unregisterPalette: vi.fn() },
    addVerseAction,
    removeVerseAction: vi.fn(),
    translationManager: {
      ensureLoaded: vi
        .fn()
        .mockResolvedValue(
          Object.keys(strongBible).length
            ? BibleRuntime.fromLegacyJson("KJV STRONGS", strongBible)
            : undefined,
        ),
    },
    console: { warn: vi.fn(), error: vi.fn() },
  } as unknown as TouchGrassBibleApp;
  return { app, registerPalette, addVerseAction, loadJSON };
}

const manifest = {
  id: "strongs-definitions",
  name: "Strong's Definitions",
  description: "Strong's dictionary lookup",
  version: "1.0.0",
};

function renderVerseActionResult(
  action: { onTrigger: (verseInfo: { verse: VerseRef; event: MouseEvent }) => void | (() => HTMLElement) },
  verse: VerseRef,
  element: HTMLElement,
) {
  const content = action.onTrigger({
    verse,
    event: new MouseEvent("click"),
  });
  if (typeof content === "function") {
    van.add(element, content());
  }
}

describe("Strong's definitions", () => {
  it("parses unique Hebrew and Greek numbers, including parenthesized morphology tags", () => {
    expect(parseStrongNumbers("God{H430} created{H1254}{(H8804)} and{H430} loved{G25}{(G5656)}")).toEqual([
      "H430",
      "H1254",
      "H8804",
      "G25",
      "G5656",
    ]);
    expect(parseStrongNumbers("No Strong's tags here")).toEqual([]);
    expect(parseStrongTags("In{H7225} created{H1254}{(H8804)}")).toEqual([
      { number: "H7225", kind: "lexical" },
      { number: "H1254", kind: "lexical" },
      { number: "H8804", kind: "parsing" },
    ]);
    expect(parseStrongReferences("From H7218; compare G2316, G2316; see H430.")).toEqual([
      "H7218",
      "G2316",
      "H430",
    ]);
  });

  it("registers the inline verse action without registering a palette category", async () => {
    const { app, registerPalette, addVerseAction } = makeApp();
    const plugin = new StrongDefinitionsPlugin(app, manifest);
    await plugin.onload();

    expect(registerPalette).not.toHaveBeenCalled();
    expect(addVerseAction).toHaveBeenCalledOnce();
    expect(addVerseAction.mock.calls[0][0]).toMatchObject({
      id: "strongs-definitions",
      name: "Strong's Definitions",
      description: "Select a numbered tag to explore its original Hebrew or Greek word and grammar",
    });
    expect(app.files.loadJSON).not.toHaveBeenCalled();
  });

  it("renders tagged verse text inline and recursively expands referenced definitions", async () => {
    const strongBible: bibleData = {
      GENESIS: [null, [null, "In{H7225} the beginning{(H8804)}"]],
    };
    const { app, addVerseAction } = makeApp(strongBible);
    const plugin = new StrongDefinitionsPlugin(app, manifest);
    await plugin.onload();

    const action = addVerseAction.mock.calls[0][0];
    const element = document.createElement("div");
    document.body.append(element);
    renderVerseActionResult(action, new VerseRef("GENESIS", 1, 1), element);
    await vi.waitFor(() => expect(element.querySelectorAll(".strongs-inline-reference")).toHaveLength(2));
    expect(
      Array.from(element.querySelectorAll<HTMLButtonElement>(".strongs-inline-reference"), button => [
        button.textContent,
        button.dataset.codeKind,
      ]),
    ).toEqual([
      ["H7225", "lexical"],
      ["(H8804)", "parsing"],
    ]);
    expect(element.textContent).toContain("Genesis 1:1");
    expect(app.translationManager.ensureLoaded).toHaveBeenCalledWith("KJV STRONGS");
    expect(app.files.loadJSON).toHaveBeenCalledWith("assets/strongs-definitions.json");

    element
      .querySelector<HTMLButtonElement>('.strongs-inline-reference[data-strongs-number="H7225"]')
      ?.click();

    await vi.waitFor(() => expect(element.querySelectorAll(".strongs-definition-node")).toHaveLength(3));
    expect(
      Array.from(
        element.querySelectorAll<HTMLElement>(".strongs-definition-node"),
        node => node.dataset.strongsNumber,
      ),
    ).toEqual(["H7225", "H7218", "G2316"]);
    expect(element.textContent).toContain("the first in place or time");
    expect(element.textContent).toContain("The head; compare G2316.");
    expect(element.textContent).toContain("A deity; compare H7225.");
    expect(element.textContent).toContain("already expanded");

    element.querySelector<HTMLButtonElement>('.strongs-inline-reference[data-code-kind="parsing"]')?.click();
    await vi.waitFor(() =>
      expect(element.querySelector('.strongs-grammar-code[data-parsing-code="H8804"]')).not.toBeNull(),
    );
    expect(element.textContent).toContain("Grammar Details");
    expect(element.querySelectorAll(".strongs-definition-node")).toHaveLength(0);
    expect(element.querySelector('.strongs-definition-missing[data-strongs-number="H8804"]')).toBeNull();

    element
      .querySelector<HTMLButtonElement>('.strongs-inline-reference[data-strongs-number="H7225"]')
      ?.click();
    await vi.waitFor(() => expect(element.querySelectorAll(".strongs-definition-node")).toHaveLength(3));
    expect(element.querySelector('.strongs-grammar-code[data-parsing-code="H8804"]')).toBeNull();

    element
      .querySelector<HTMLButtonElement>('.strongs-inline-reference[data-strongs-number="H7225"]')
      ?.click();
    await vi.waitFor(() =>
      expect(element.querySelector(".strongs-definition-results")?.hasAttribute("hidden")).toBe(true),
    );
    element.remove();
  });

  it("shows lookup failures inline in the verse info section", async () => {
    const strongBible: bibleData = {
      GENESIS: [null, [null, "In{H7225} the beginning"]],
    };
    const { app, addVerseAction, loadJSON } = makeApp(strongBible);
    loadJSON.mockRejectedValue(new Error("dictionary unavailable"));
    const plugin = new StrongDefinitionsPlugin(app, manifest);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await plugin.onload();

    const element = document.createElement("div");
    document.body.append(element);
    renderVerseActionResult(addVerseAction.mock.calls[0][0], new VerseRef("GENESIS", 1, 1), element);

    await vi.waitFor(() =>
      expect(element.querySelector(".strongs-lookup-error")?.textContent).toContain(
        "Word definitions are unavailable right now",
      ),
    );
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
    element.remove();
  });
});
