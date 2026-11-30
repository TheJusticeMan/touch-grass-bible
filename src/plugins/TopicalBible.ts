import {
  CommandCategory,
  CommandItem,
  CommandPaletteState,
  MenuVan,
  stateMapping,
  van,
} from "@touchgrass/framework";
import { GitCompare } from "lucide";
import Plugin from "../core/Plugin";
import { BibleTopics, BibleTopicsType } from "../models/BibleTopics";
import { VerseRef } from "../models/VerseRef";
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

    this.registerPalette(TopicListCategoryID, ({ state }) => new topicListCategory(state, this));

    this.addVerseAction({
      id: "topic",
      name: "View verse topics (OpenBible.info)",
      description: "View topics associated with this verse from OpenBible.info",
      icon: GitCompare,
      isAvailable: verseInfo => this.topics.getTopicsFromVerse(verseInfo.verse).length > 0,
      onTrigger: verseInfo => {
        const menu = new MenuVan();
        const topicList = this.topics.getTopicsFromVerse(verseInfo.verse);
        topicList.forEach(topic => {
          menu.addItem({
            title: topic.toTitleCase(),
            onClick: () => {
              this.topic.val = topic;
              this.app.commandPalette.open({ topCategory: TopicListCategoryID });
            },
          });
        });
        menu.showAtMouseEvent(verseInfo.event);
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
class topicListCategory extends CommandCategory<VerseRef | string> {
  allItems = van.state<(VerseRef | string)[]>([]);
  criteria: Array<(item: VerseRef | string) => string> = [
    item => (typeof item === "string" ? item : item.toString()),
    item => (typeof item === "string" ? item : item.vTXT),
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

      if (topic) {
        this.title.val = `Topic: ${topic.toTitleCase()}`;
        return this.plugin.topics.get(topic);
      }

      this.title.val = "Topics (www.openbible.info)";
      if (!query) return [];
      return this.plugin.topics.keys;
    });
  }

  renderItem(command: VerseRef | string): CommandItem {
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

    return {
      title: command.toString(),
      description: command.vTXT,
      context: () => {
        this.plugin.app.verseState.val = command;
        return { topCategory: TSKCrossRefCategoryID };
      },
      click: () => {
        this.plugin.app.verseState.val = command;
        return true;
      },
    };
  }
}
