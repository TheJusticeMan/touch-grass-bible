import {
  CommandCategory,
  CommandItem,
  CommandPaletteState,
  menu,
  stateMapping,
  van,
} from "@touchgrass/framework";
import { GitCompare } from "lucide";
import { VerseRef } from "src/models/VerseRef";
import Plugin from "../../core/Plugin";
import { NavesTopicListCategoryID } from "../categoryIDs";
import { createBibleGetTopicTool, createBibleSearchTopicsTool } from "./NavesTools";
import {
  buildNaveIndex,
  findTopicsForVerse,
  getChildTopics,
  getReferenceStartVerse,
  getRelatedTopics,
  type NaveIndex,
  type NaveTopic,
  type NaveTopicNode,
} from "./NavesTopicalBibleData";

type NaveCommand =
  | {
      kind: "topic";
      topic: NaveTopicNode;
      description: string;
    }
  | {
      kind: "verse";
      reference: string;
      verse: VerseRef;
    };

function formatTopicPath(path: string[]): string {
  return path.map(part => part.toTitleCase()).join(" > ");
}

function pluralize(value: number, singular: string, plural = `${singular}s`): string {
  return `${value} ${value === 1 ? singular : plural}`;
}

function formatTopicDescription(topic: NaveTopicNode, relationLabel?: string): string {
  const location =
    topic.path.length === 1 ? "Top-level topic" : `Under ${formatTopicPath(topic.path.slice(0, -1))}`;

  const counts = [
    pluralize(topic.childIds.length, "subtopic"),
    pluralize(topic.verses.length, "reference"),
    pluralize(topic.relatedTopics.length, "related topic"),
  ].join(" - ");

  return `${relationLabel ? `${relationLabel}. ` : ""}${location} - ${counts}`;
}

/**
 * Loads Nave's topical index and exposes topic search, verse lookup, and palette browsing.
 *
 * The plugin builds an indexed topic tree from bundled JSON, registers the topic
 * palette category, publishes API tools for searching/fetching topics, and adds
 * a verse action that opens matching topics. Palette-managed state tracks the
 * selected topic or topics focused from the current verse.
 *
 * @remarks
 * If the Nave data asset cannot be loaded, the plugin logs the error and retains
 * an empty index; callers should handle missing results gracefully. Tool results
 * label their Nave source and topic IDs are the exact IDs returned by search.
 *
 * @see NavesTopicCategory
 * @see VerseRef
 */
export default class NavesTopicalBiblePlugin extends Plugin {
  index: NaveIndex = buildNaveIndex([]);
  selectedTopicId = this.app.commandPalette.useState("");
  focusedTopicIds = this.app.commandPalette.useState<string[]>([]);

  getAutoExpandedTopicId(topicId: string): string {
    let currentTopicId = topicId;
    const visited = new Set<string>();

    while (!visited.has(currentTopicId)) {
      visited.add(currentTopicId);
      const topic = this.topicById(currentTopicId);

      if (!topic) return currentTopicId;

      const hasSingleSubtopic = topic.childIds.length === 1;
      const hasOwnContent = topic.verses.length > 0 || topic.relatedTopics.length > 0;

      if (!hasSingleSubtopic || hasOwnContent) return currentTopicId;

      currentTopicId = topic.childIds[0];
    }

    return currentTopicId;
  }

  async onload(): Promise<void> {
    try {
      const topics = await this.app.files.loadJSON<NaveTopic[]>("assets/parsed-nave.json");
      this.index = buildNaveIndex(topics);
    } catch (e) {
      this.console.error("Failed to load parsed-nave.json. Nave's Topical Bible will be unavailable.", e);
    }

    this.registerPalette(NavesTopicListCategoryID, ({ state }) => new NavesTopicCategory(state, this), false);
    const getNodes = () => this.index.nodes;
    this.addAPIcommand(createBibleSearchTopicsTool(getNodes));
    this.addAPIcommand(createBibleGetTopicTool(getNodes));

    this.addVerseAction({
      id: "naves-topic",
      name: "Explore Related Subjects",
      description: "Find passages that connect with the selected reference",
      icon: GitCompare,
      isAvailable: verseInfo => this.topicsForVerse(verseInfo.verse).length > 0,
      onTrigger: verseInfo => {
        const matches = this.topicsForVerse(verseInfo.verse);

        menu(verseInfo.event.currentTarget as HTMLElement, [
          ...matches.slice(0, 5).map(topic => ({
            label: formatTopicPath(topic.path),
            action: () => this.openTopic(topic.id),
          })),
          {
            label: "Open Matching Topics",
            description: `${matches.length} matching ${matches.length === 1 ? "subject" : "subjects"}`,
            action: () => this.openTopicsForVerse(verseInfo.verse),
          },
        ]);
      },
    });
  }

  topicById(topicId: string): NaveTopicNode | undefined {
    return this.index.nodeById.get(topicId);
  }

  getReferenceRuntime() {
    const runtime = this.app.translationManager.getLoadedTranslation("KJV");
    if (!runtime) throw new Error("KJV must be resident before Nave reference lookup.");
    return runtime;
  }

  topicsForVerse(verse: VerseRef): NaveTopicNode[] {
    return findTopicsForVerse(this.index, verse, this.getReferenceRuntime());
  }

  openTopic(topicId: string): void {
    this.selectedTopicId.val = this.getAutoExpandedTopicId(topicId);
    this.focusedTopicIds.val = [];
    this.app.commandPalette.open({
      topCategory: NavesTopicListCategoryID,
    });
  }

  openTopicsForVerse(verse: VerseRef): void {
    this.selectedTopicId.val = "";
    this.focusedTopicIds.val = this.topicsForVerse(verse).map(topic => topic.id);
    this.app.commandPalette.open({ topCategory: NavesTopicListCategoryID });
  }
}

/**
 * Palette category for browsing Nave topics, related topics, subtopics, and verses.
 *
 * The visible items depend on the plugin's selected topic, verse-focused topic
 * IDs, and current query. Topic actions drill into the indexed hierarchy; verse
 * actions update the app's current verse.
 *
 * @remarks
 * With no selected/focused topic, the category returns no items until a query is
 * present. Its extras provide explicit navigation back to the full topic list or
 * to a parent topic.
 *
 * @see NavesTopicalBiblePlugin
 */
class NavesTopicCategory extends CommandCategory<NaveCommand> {
  allItems = van.state<NaveCommand[]>([]);
  criteria: Array<(item: NaveCommand) => string> = [
    command => this.commandLabel(command),
    command => this.commandDescription(command),
  ];

  constructor(
    state: stateMapping<CommandPaletteState>,
    public plugin: NavesTopicalBiblePlugin,
  ) {
    super(state, "Nave's Topical Bible", "Explore nearly 20,000 subjects and subtopics");
    this.extras = van.derive(() => {
      const selectedTopicId = this.plugin.selectedTopicId.val;
      const focusedTopicIds = this.plugin.focusedTopicIds.val;
      const selectedTopic = selectedTopicId ? this.plugin.topicById(selectedTopicId) : undefined;

      if (selectedTopic) {
        const items = [
          {
            title: "Browse All Topics",
            description: "",
            click: () => {
              this.plugin.selectedTopicId.val = "";
              this.plugin.focusedTopicIds.val = [];
              this.updateViewState({ topCategory: NavesTopicListCategoryID });
              return false;
            },
          },
        ];

        if (selectedTopic.parentId) {
          items.push({
            title: "Go to Parent Topic",
            description: "",
            click: () => {
              this.plugin.selectedTopicId.val = selectedTopic.parentId ?? "";
              this.updateViewState({ topCategory: NavesTopicListCategoryID });
              return false;
            },
          });
        }

        return items;
      }

      if (focusedTopicIds.length > 0) {
        return [
          {
            title: "Browse All Topics",
            description: "",
            click: () => {
              this.plugin.focusedTopicIds.val = [];
              this.updateViewState({ topCategory: NavesTopicListCategoryID });
              return false;
            },
          },
        ];
      }

      return [];
    });

    this.allItems = van.derive(() => {
      const selectedTopicId = this.plugin.selectedTopicId.val;
      const focusedTopicIds = this.plugin.focusedTopicIds.val;
      const selectedTopic = selectedTopicId ? this.plugin.topicById(selectedTopicId) : undefined;
      const query = this.state.query.val.trim();

      if (selectedTopic) {
        const verseCommands = selectedTopic.verses
          .map(reference => {
            const verse = getReferenceStartVerse(reference, this.plugin.getReferenceRuntime());
            return verse
              ? {
                  kind: "verse" as const,
                  reference,
                  verse,
                }
              : null;
          })
          .filter(
            (
              command,
            ): command is {
              kind: "verse";
              reference: string;
              verse: VerseRef;
            } => command !== null,
          );

        this.description.val = `Find passages and references under ${formatTopicPath(selectedTopic.path)}`;
        return [
          ...getChildTopics(this.plugin.index, selectedTopic).map(topic => ({
            kind: "topic" as const,
            topic,
            description: formatTopicDescription(topic, "Subtopic"),
          })),
          ...getRelatedTopics(this.plugin.index, selectedTopic).map(topic => ({
            kind: "topic" as const,
            topic,
            description: formatTopicDescription(topic, "Related topic"),
          })),
          ...verseCommands,
        ];
      }

      if (focusedTopicIds.length > 0) {
        const verse = this.plugin.app.verseState.val;
        this.description.val = `Subjects connected to ${verse.toString()}`;

        return focusedTopicIds
          .map(topicId => this.plugin.topicById(topicId))
          .filter((topic): topic is NaveTopicNode => topic !== undefined)
          .map(topic => ({
            kind: "topic" as const,
            topic,
            description: formatTopicDescription(topic, "Matches this verse"),
          }));
      }

      this.description.val = "Explore nearly 20,000 subjects and subtopics";
      if (!query) return [];

      return this.plugin.index.nodes.map(topic => ({
        kind: "topic" as const,
        topic,
        description: formatTopicDescription(topic),
      }));
    });
  }

  renderItem(command: NaveCommand): CommandItem {
    if (command.kind === "topic") {
      return {
        title: formatTopicPath(command.topic.path),
        description: command.description,
        context: () => {
          this.plugin.selectedTopicId.val = this.plugin.getAutoExpandedTopicId(command.topic.id);
          this.plugin.focusedTopicIds.val = [];
          return { topCategory: NavesTopicListCategoryID };
        },
        click: () => {
          this.plugin.selectedTopicId.val = this.plugin.getAutoExpandedTopicId(command.topic.id);
          this.plugin.focusedTopicIds.val = [];
          this.updateViewState({ topCategory: NavesTopicListCategoryID });
          return false;
        },
      };
    }

    return {
      title: command.verse.toString(),
      description: `${command.reference} - ${this.plugin.app.translationManager.getVerseText(command.verse, this.plugin.app.translationState.val) ?? ""}`,
      click: () => ((this.plugin.app.verseState.val = command.verse), true),
    };
  }

  private commandLabel(command: NaveCommand): string {
    return command.kind === "topic" ? formatTopicPath(command.topic.path) : command.reference;
  }

  private commandDescription(command: NaveCommand): string {
    return command.kind === "topic" ? command.description : command.verse.toString();
  }
}
