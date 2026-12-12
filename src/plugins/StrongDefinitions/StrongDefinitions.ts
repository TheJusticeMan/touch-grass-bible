import { van, type State } from "@touchgrass/framework";
import { BookOpenText } from "lucide";
import Plugin from "../../core/Plugin";
import { VerseRef } from "../../models/VerseRef";
import "./StrongDefinitions.css";

const { button, div, p, section, span } = van.tags;
const STRONGS_TRANSLATION = "KJV STRONGS";

export type StrongDefinition = {
  number: string;
  lemma: string;
  transliteration: string;
  pronunciation: string;
  definition: string;
};

export type StrongTagKind = "lexical" | "parsing";

export type VerseStrongTag = {
  number: string;
  kind: StrongTagKind;
};

export function parseStrongTags(text: string): VerseStrongTag[] {
  return Array.from(text.matchAll(/\{(\()?([HG]\d{1,5})\)?\}/g), match => ({
    number: match[2],
    kind: match[1] ? "parsing" : "lexical",
  }));
}

export function parseStrongNumbers(text: string): string[] {
  return Array.from(new Set(parseStrongTags(text).map(tag => tag.number)));
}

export function parseStrongReferences(text: string): string[] {
  return Array.from(new Set([...text.matchAll(/\b([HG]\d{1,5})\b/g)].map(([, number]) => number)));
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
 * Renders inline Strong's verse lookups with the bundled offline lexicon.
 */
export default class StrongDefinitionsPlugin extends Plugin {
  private definitionsPromise?: Promise<StrongDefinition[]>;
  private definitionsByNumber = new Map<string, StrongDefinition>();

  async onload(): Promise<void> {
    this.addVerseAction({
      id: "strongs-definitions",
      name: "Show Strong's definitions",
      description: "Show clickable Strong's numbers for this verse.",
      icon: BookOpenText,
      onTrigger: ({ verse, element }) => this.renderVerseInfo(verse, element),
    });
  }

  async loadDefinitions(): Promise<StrongDefinition[]> {
    if (!this.definitionsPromise) {
      this.definitionsPromise = this.app.files
        .loadJSON<unknown>("assets/strongs-definitions.json")
        .then(payload => {
          if (!Array.isArray(payload))
            throw new Error("The Strong's dictionary asset has an invalid format.");
          const definitions = payload.filter(isStrongDefinition);
          if (definitions.length === 0)
            throw new Error("The Strong's dictionary asset has no usable entries.");
          this.definitionsByNumber = new Map(definitions.map(entry => [entry.number, entry]));
          return definitions;
        })
        .catch(error => {
          this.definitionsPromise = undefined;
          throw error;
        });
    }
    return this.definitionsPromise;
  }

  private renderVerseInfo(verse: VerseRef, element: HTMLElement): void {
    const isLoading = van.state(true);
    const verseText = van.state("");
    const strongNumbers = van.state<string[]>([]);
    const errorMessage = van.state("");
    const expandedTag = van.state<VerseStrongTag | null>(null);

    van.add(
      element,
      section(
        { class: "strongs-lookup" },
        div({ class: "strongs-verse-heading" }, verse.toString()),
        () =>
          p(
            { class: "strongs-lookup-status", hidden: !isLoading.val || !!errorMessage.val },
            "Loading Strong's verse text...",
          ),
        () => p({ class: "strongs-lookup-error", hidden: !errorMessage.val }, errorMessage.val),
        () =>
          section(
            { class: "strongs-verse-container", hidden: !!errorMessage.val || !verseText.val },
            verseText.val ? this.renderTaggedVerse(verseText.val, expandedTag) : "",
          ),
        () =>
          p(
            {
              class: "strongs-lookup-status",
              hidden: isLoading.val || !!errorMessage.val || !verseText.val || strongNumbers.val.length > 0,
            },
            "No Strong's numbers were found in this verse.",
          ),
        () =>
          section(
            {
              class: "strongs-definition-results",
              hidden: !expandedTag.val,
            },
            expandedTag.val
              ? expandedTag.val.kind === "parsing"
                ? this.renderParsingCodeDetails(expandedTag.val.number)
                : this.renderDefinitionTree(expandedTag.val.number, new Set())
              : "",
          ),
      ),
    );

    void Promise.all([this.app.translationManager.ensureLoaded(STRONGS_TRANSLATION), this.loadDefinitions()])
      .then(([bible]) => {
        const text = bible?.[verse.book]?.[verse.chapter]?.[verse.verse];
        if (typeof text !== "string") {
          throw new Error(`No Strong's text is available for ${verse.toString()}.`);
        }
        verseText.val = text;
        strongNumbers.val = parseStrongNumbers(text);
      })
      .catch(error => {
        const detail = error instanceof Error ? error.message : String(error);
        errorMessage.val = `Could not load Strong's definitions: ${detail}`;
        this.console.warn("Could not load Strong's verse information:", error);
      })
      .finally(() => (isLoading.val = false));
  }

  private renderTaggedVerse(text: string, expandedTag: State<VerseStrongTag | null>): HTMLElement {
    const children: (string | HTMLElement)[] = [];
    const taggedNumber = /\{(\()?([HG]\d{1,5})\)?\}/g;
    let lastIndex = 0;

    for (const match of text.matchAll(taggedNumber)) {
      const index = match.index ?? 0;
      children.push(text.slice(lastIndex, index));
      const number = match[2];
      const kind: StrongTagKind = match[1] ? "parsing" : "lexical";
      const isSelected = () => expandedTag.val?.number === number && expandedTag.val?.kind === kind;
      const label = kind === "parsing" ? `(${number})` : number;
      const labelType = kind === "parsing" ? "grammatical parsing code" : "Strong's definition";
      children.push(
        button(
          {
            type: "button",
            class: `strongs-inline-reference is-${kind}-code`,
            "data-strongs-number": number,
            "data-code-kind": kind,
            "aria-label": `Show ${labelType} for ${number}`,
            "aria-expanded": isSelected,
            title: `Show ${labelType} for ${number}`,
            onclick: (event: MouseEvent) => {
              event.stopPropagation();
              expandedTag.val = isSelected() ? null : { number, kind };
            },
          },
          label,
        ),
      );
      lastIndex = index + match[0].length;
    }

    children.push(text.slice(lastIndex));
    return section({ class: "strongs-verse-text" }, ...children);
  }

  private renderParsingCodeDetails(number: string): HTMLElement {
    return section(
      { class: "strongs-grammar-code", "data-parsing-code": number },
      div(
        { class: "strongs-definition-heading" },
        span({ class: "strongs-definition-number" }, `(${number})`),
        span({ class: "strongs-definition-lemma" }, "Grammatical parsing code"),
      ),
      p(
        { class: "strongs-definition-text" },
        "This parenthesized code identifies the grammatical form attached to the word in the tagged verse.",
      ),
    );
  }

  private renderDefinitionTree(number: string, renderedNumbers: Set<string>): HTMLElement {
    if (renderedNumbers.has(number)) {
      return section(
        { class: "strongs-definition-repeat" },
        span({ class: "strongs-definition-number" }, number),
        " (already expanded above)",
      );
    }
    renderedNumbers.add(number);

    const entry = this.definitionsByNumber.get(number);
    if (!entry) {
      return section(
        { class: "strongs-definition-missing" },
        span({ class: "strongs-definition-number" }, number),
        p("Definition not found in the bundled dictionary."),
      );
    }

    const references = parseStrongReferences(entry.definition);
    return section(
      { class: "strongs-definition-node", "data-strongs-number": number },
      div(
        { class: "strongs-definition-heading" },
        span({ class: "strongs-definition-number" }, entry.number),
        span({ class: "strongs-definition-lemma" }, entry.lemma),
      ),
      div(
        { class: "strongs-definition-pronunciation" },
        [entry.transliteration, entry.pronunciation].filter(Boolean).join(", "),
      ),
      p({ class: "strongs-definition-text" }, entry.definition),
      references.length > 0
        ? section(
            { class: "strongs-definition-references" },
            ...references.map(reference => this.renderDefinitionTree(reference, renderedNumbers)),
          )
        : null,
    );
  }
}
