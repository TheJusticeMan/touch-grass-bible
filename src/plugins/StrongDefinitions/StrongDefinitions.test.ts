// @vitest-environment jsdom
import {
  van,
  type CommandCategory,
  type CommandPaletteState,
  type stateMapping,
} from "@touchgrass/framework";
import { describe, expect, it, vi } from "vitest";
import type TouchGrassBibleApp from "../../main";
import { VerseRef, type bibleData } from "../../models/VerseRef";
import { StrongDefinitionsCategoryID } from "../categoryIDs";
import StrongDefinitionsPlugin, { parseStrongNumbers, type StrongDefinition } from "./StrongDefinitions";

const definitions: StrongDefinition[] = [
  {
    number: "H7225",
    lemma: "ראשׁית",
    transliteration: "re'shith",
    pronunciation: "ray-sheeth",
    definition: "Beginning; first; chief.",
  },
  {
    number: "G2316",
    lemma: "θεός",
    transliteration: "theos",
    pronunciation: "theh-os",
    definition: "God; a deity.",
  },
];

function makePaletteState(): stateMapping<CommandPaletteState> {
  return {
    expanded: van.state(true),
    query: van.state(""),
    topCategory: van.state(StrongDefinitionsCategoryID),
    maxItems: van.state(15),
  };
}

function makeApp(strongBible: bibleData = {}) {
  const registerPalette = vi.fn();
  const addVerseAction = vi.fn();
  const open = vi.fn();
  const app = {
    files: { loadJSON: vi.fn().mockResolvedValue(definitions) },
    commandPalette: { registerPalette, unregisterPalette: vi.fn(), open },
    addVerseAction,
    removeVerseAction: vi.fn(),
    translationManager: {
      ensureLoaded: vi.fn().mockResolvedValue(strongBible),
    },
    console: { warn: vi.fn(), error: vi.fn() },
  } as unknown as TouchGrassBibleApp;
  return { app, registerPalette, addVerseAction, open };
}

const manifest = {
  id: "strongs-definitions",
  name: "Strong's Definitions",
  description: "Strong's dictionary lookup",
  version: "1.0.0",
};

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
  });

  it("registers a searchable local dictionary category and loads bundled entries lazily", async () => {
    const { app, registerPalette } = makeApp();
    const plugin = new StrongDefinitionsPlugin(app, manifest);
    await plugin.onload();

    expect(registerPalette).toHaveBeenCalledOnce();
    const registration = registerPalette.mock.calls[0][0] as {
      id: string;
      cfn: (args: {
        id: string;
        state: stateMapping<CommandPaletteState>;
      }) => CommandCategory<StrongDefinition>;
    };
    expect(registration).toMatchObject({ id: StrongDefinitionsCategoryID });
    expect(app.files.loadJSON).not.toHaveBeenCalled();

    const category = registration.cfn({
      id: StrongDefinitionsCategoryID,
      state: makePaletteState(),
    });
    await vi.waitFor(() => expect(category.allItems.val).toHaveLength(2));

    expect(app.files.loadJSON).toHaveBeenCalledWith("assets/strongs-definitions.json");
    expect(category.searchPlaceholder).toContain("Strong's number");
    plugin.verseStrongNumbers.val = ["G2316", "H7225", "G5656"];
    await vi.waitFor(() =>
      expect(category.allItems.val.slice(0, 2).map(entry => entry.number)).toEqual(["G2316", "H7225"]),
    );
    expect(category.getItems().map(entry => entry.number)).toEqual(["G2316", "H7225"]);
    category.state.query.val = "G2316";
    expect(category.getItems().map(entry => entry.number)).toEqual(["G2316"]);
  });

  it("opens the selected verse's Strong's entries from its contextual action", async () => {
    const chapter = Array(17).fill(null);
    chapter[16] = "God{G2316} loved{G25}{(G5656)}";
    const strongBible: bibleData = { JOHN: [null, null, null, chapter] };
    const { app, addVerseAction, open } = makeApp(strongBible);
    const plugin = new StrongDefinitionsPlugin(app, manifest);
    await plugin.onload();

    const action = addVerseAction.mock.calls[0][0];
    action.onTrigger({
      verse: new VerseRef("JOHN", 3, 16),
      event: new MouseEvent("click"),
      element: document.createElement("div"),
    });
    await vi.waitFor(() => expect(plugin.verseStrongNumbers.val).toEqual(["G2316", "G25", "G5656"]));

    expect(app.translationManager.ensureLoaded).toHaveBeenCalledWith("KJV STRONGS");
    expect(open).toHaveBeenCalledWith({ topCategory: StrongDefinitionsCategoryID, query: "" });
  });
});
