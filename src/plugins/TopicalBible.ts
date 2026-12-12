import {
  CommandCategory,
  CommandItem,
  CommandPaletteState,
  menu,
  stateMapping,
  van,
} from "@touchgrass/framework";
import { GitCompare } from "lucide";
import Plugin from "../core/Plugin";
import { BibleTopics, BibleTopicsType } from "../models/BibleTopics";
import { VerseRef, VerseRefRange } from "../models/VerseRef";
import { TopicListCategoryID, TSKCrossRefCategoryID } from "./categoryIDs";

/**
 * Loads OpenBible.info topic data and registers topical browsing and verse actions.
 *
 * The plugin maps topic labels to verse references, exposes a palette category,
 * and adds a contextual action for topics containing the selected verse.
 *
 * @remarks
 * Topic selection is palette-managed state. If the bundled topic asset fails to
 * load, the plugin logs the error and retains an empty `BibleTopics` collection.
 * This dataset is distinct from Nave's Topical Bible and the personal Knowledge Base.
 *
 * @see topicListCategory
 * @see BibleTopics
 */
export default class TopicalBiblePlugin extends Plugin {
  topics: BibleTopics = new BibleTopics({});
  topic = this.app.commandPalette.useState("");

  async onload(): Promise<void> {
    try {
      this.topics = new BibleTopics(await this.app.files.loadJSON<BibleTopicsType>("assets/topics.json"));
    } catch (e) {
      this.console.error("Failed to load topics.json. Topical Bible will be unavailable.", e);
    }

    this.registerPalette(TopicListCategoryID, ({ state }) => new topicListCategory(state, this), false);

    this.addVerseAction({
      id: "topic",
      name: "View verse topics (OpenBible.info)",
      description: "View topics associated with this verse from OpenBible.info",
      icon: GitCompare,
      isAvailable: verseInfo => this.topics.getTopicsFromVerse(verseInfo.verse).length > 0,
      onTrigger: verseInfo => {
        const topicList = this.topics.getTopicsFromVerse(verseInfo.verse);
        menu(
          verseInfo.event.currentTarget as HTMLElement,
          topicList.map(topic => ({
            label: topic.toTitleCase(),
            action: () => {
              this.topic.val = topic;
              this.app.commandPalette.open({ topCategory: TopicListCategoryID });
            },
          })),
        );
      },
    });
  }
}

/**
 * Palette category that searches OpenBible topic labels and lists a selected topic's verses.
 *
 * Without a selected topic, it exposes topic names only while the user has
 * entered a query. Selecting a topic switches the category into its associated
 * verse list; selecting a verse updates the app's current verse.
 *
 * @remarks
 * Items intentionally mix `string` topic names and `VerseRef` values. A topic
 * filter can be cleared with the category extra, and verse context opens TSK+.
 *
 * @see TopicalBiblePlugin
 * @see VerseRef
 */
class topicListCategory extends CommandCategory<VerseRef | VerseRefRange | string> {
  allItems = van.state<(VerseRef | VerseRefRange | string)[]>([]);
  criteria: Array<(item: VerseRef | VerseRefRange | string) => string> = [
    item => (typeof item === "string" ? item : item.toString()),
    item =>
      typeof item === "string"
        ? item
        : (this.plugin.app.translationManager.getRangeText(
            item instanceof VerseRefRange ? item : new VerseRefRange(item),
            this.plugin.app.translationState.val,
          ) ?? ""),
  ];

  constructor(
    state: stateMapping<CommandPaletteState>,
    public plugin: TopicalBiblePlugin,
  ) {
    super(state, "Topics (www.openbible.info)", "List of topics from OpenBible.info");
    this.extras = van.derive(() =>
      this.plugin.topic.val
        ? [
            {
              title: "Clear topic filter",
              description: "",
              click: () => {
                this.plugin.topic.val = "";
                this.updateViewState({ topCategory: TopicListCategoryID });
                return false;
              },
            },
          ]
        : [],
    );

    this.allItems = van.derive(() => {
      const topic = this.plugin.topic.val;
      const query = this.state.query.val.trim();

      this.description.val = topic
        ? `References for ${topic.toTitleCase()} from OpenBible.info`
        : "List of topics from OpenBible.info";
      if (topic) return this.plugin.topics.get(topic);
      if (!query) return [];
      return this.plugin.topics.keys;
    });
  }

  renderItem(command: VerseRef | VerseRefRange | string): CommandItem {
    if (typeof command === "string") {
      return {
        title: command.toTitleCase(),
        description: "Open this topic",
        context: () => {
          this.plugin.topic.val = command;
          return { topCategory: TopicListCategoryID };
        },
        click: () => {
          this.plugin.topic.val = command;
          this.updateViewState({ topCategory: TopicListCategoryID });
          return false;
        },
      };
    }

    const range = command instanceof VerseRefRange ? command : new VerseRefRange(command);
    return {
      title: range.toString(),
      description:
        this.plugin.app.translationManager.getRangeText(range, this.plugin.app.translationState.val) ?? "",
      context: () => {
        this.plugin.app.verseState.val = range.start;
        return { topCategory: TSKCrossRefCategoryID };
      },
      click: () => {
        this.plugin.app.verseState.val = range.start;
        return true;
      },
    };
  }
}
