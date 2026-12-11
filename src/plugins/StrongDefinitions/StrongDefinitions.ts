import { CommandCategory, CommandItem, CommandPaletteState, stateMapping, van } from "@touchgrass/framework";
import { BookOpenText } from "lucide";
import Plugin from "../../core/Plugin";
import { VerseRef } from "../../models/VerseRef";
import { StrongDefinitionsCategoryID } from "../categoryIDs";

const STRONGS_TRANSLATION = "KJV STRONGS";

export type StrongDefinition = {
  number: string;
  lemma: string;
  transliteration: string;
  pronunciation: string;
  definition: string;
};

export function parseStrongNumbers(text: string): string[] {
  return Array.from(new Set([...text.matchAll(/\{\(?([HG]\d{1,5})\)?\}/g)].map(([, number]) => number)));
}

function isStrongDefinition(value: unknown): value is StrongDefinition {
  if (!value || typeof value !== "object") return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.number === "string" &&
    /^[HG]\d{1,5}$/.test(entry.number) &&
    typeof entry.lemma === "string" &&
    typeof entry.transliteration === "string" &&
    typeof entry.pronunciation === "string" &&
    typeof entry.definition === "string"
  );
}

/**
 * Makes offline Strong's Hebrew and Greek definitions searchable in the palette
 * and prioritizes the codes found in the selected verse.
 */
export default class StrongDefinitionsPlugin extends Plugin {
  readonly definitions = van.state<StrongDefinition[]>([]);
  readonly verseStrongNumbers = van.state<string[]>([]);
  readonly lookupStatus = van.state("");
  private definitionsPromise?: Promise<StrongDefinition[]>;

  async onload(): Promise<void> {
    this.registerPalette(
      StrongDefinitionsCategoryID,
      ({ state }) => new StrongDefinitionsCategory(state, this),
    );
    this.addVerseAction({
      id: "strongs-definitions",
      name: "View Strong's definitions",
      description: "Look up the Strong's numbers in this verse.",
      icon: BookOpenText,
      onTrigger: ({ verse }) => {
        this.lookupStatus.val = "";
        this.verseStrongNumbers.val = [];
        this.app.commandPalette.open({ topCategory: StrongDefinitionsCategoryID, query: "" });
        void this.loadStrongNumbersForVerse(verse);
      },
    });
  }

  async loadDefinitions(): Promise<StrongDefinition[]> {
    if (this.definitions.val.length > 0) return this.definitions.val;
    if (!this.definitionsPromise) {
      this.definitionsPromise = this.app.files
        .loadJSON<unknown>("assets/strongs-definitions.json")
        .then(payload => {
          if (!Array.isArray(payload))
            throw new Error("The Strong's dictionary asset has an invalid format.");
          const definitions = payload.filter(isStrongDefinition);
          if (definitions.length === 0)
            throw new Error("The Strong's dictionary asset has no usable entries.");
          this.definitions.val = definitions;
          return definitions;
        })
        .catch(error => {
          this.definitionsPromise = undefined;
          throw error;
        });
    }
    return this.definitionsPromise;
  }

  private async loadStrongNumbersForVerse(verse: VerseRef): Promise<void> {
    try {
      const bible = await this.app.translationManager.ensureLoaded(STRONGS_TRANSLATION);
      const text = bible?.[verse.book]?.[verse.chapter]?.[verse.verse];
      const numbers = typeof text === "string" ? parseStrongNumbers(text) : [];
      this.verseStrongNumbers.val = numbers;
      if (numbers.length === 0) {
        this.lookupStatus.val = `No Strong's numbers were found in ${verse.toString()}.`;
      }
    } catch (error) {
      this.lookupStatus.val = `Could not load ${STRONGS_TRANSLATION}: ${error instanceof Error ? error.message : String(error)}`;
      this.console.warn("Could not load Strong's-numbered verse text:", error);
    }
  }
}

/**
 * Searches the bundled lexicon by Strong's code, original-language form,
 * transliteration, pronunciation, or definition text.
 */
class StrongDefinitionsCategory extends CommandCategory<StrongDefinition> {
  allItems = van.state<StrongDefinition[]>([]);
  criteria: Array<(entry: StrongDefinition) => string> = [
    entry => entry.number,
    entry => entry.lemma,
    entry => entry.transliteration,
    entry => entry.pronunciation,
    entry => entry.definition,
  ];
  searchPlaceholder = "Search by Strong's number, original word, or definition";
  extras = van.state<CommandItem[]>([]);

  constructor(
    state: stateMapping<CommandPaletteState>,
    public plugin: StrongDefinitionsPlugin,
  ) {
    super(state, "Strong's Definitions", "Search the offline Hebrew and Greek lexicon");
    this.allItems = van.derive(() => {
      const definitions = this.plugin.definitions.val;
      const verseNumbers = this.plugin.verseStrongNumbers.val;
      const byNumber = new Map(definitions.map(entry => [entry.number, entry]));
      const verseEntries = verseNumbers
        .map(number => byNumber.get(number))
        .filter((entry): entry is StrongDefinition => !!entry);
      const prioritized = new Set(verseEntries.map(entry => entry.number));
      return [...verseEntries, ...definitions.filter(entry => !prioritized.has(entry.number))];
    });
    this.extras = van.derive(() =>
      this.plugin.lookupStatus.val
        ? [{ title: "Strong's lookup", description: this.plugin.lookupStatus.val }]
        : [],
    );
    void this.runAsyncLatest(() => this.plugin.loadDefinitions(), {
      loadingMessage: "Loading Strong's definitions...",
      errorMessage: () => "Could not load the bundled Strong's dictionary.",
    });
  }

  renderItem(entry: StrongDefinition): CommandItem {
    const transliteration = entry.transliteration ? ` (${entry.transliteration})` : "";
    const pronunciation = entry.pronunciation ? ` ${entry.pronunciation}.` : "";
    return {
      title: `${entry.number} - ${entry.lemma}${transliteration}`,
      description: `${entry.definition}${pronunciation}`,
      click: () => {
        this.plugin.app.commandPalette.open({
          topCategory: StrongDefinitionsCategoryID,
          query: entry.number,
        });
        return false;
      },
    };
  }
}
