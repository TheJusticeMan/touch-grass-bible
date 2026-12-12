import {
  CommandCategory,
  CommandItem,
  CommandPaletteState,
  renderIcon,
  State,
  stateMapping,
  van,
} from "@touchgrass/framework";
import { Trash2 } from "lucide";
import { VerseRef, VerseRefRange } from "../../models/VerseRef";
import {
  KnowledgeBaseCategoryID,
  KnowledgeBaseVerseListCategoryID,
  TSKCrossRefCategoryID,
} from "../categoryIDs";
import KnowledgeBasePlugin, { Topic } from "./KnowledgeBase";

const { div } = van.tags;

/**
 * Command-palette category for searching, opening, and editing Knowledge Base topics.
 *
 * Its reactive items come from the plugin's non-empty topic collection and are
 * searchable by title and content. Selecting a topic opens its workspace view;
 * the context action switches the palette to that topic's verse list.
 *
 * @remarks
 * The edit toggle is category state. In edit mode each row exposes a delete
 * control; mutations update the plugin's reactive topic collection.
 *
 * @see KnowledgeBasePlugin
 * @see VerseListCategory
 */
export class TopicLabels extends CommandCategory<Topic> {
  isediting: State<boolean> = van.state(false);
  allItems: State<Topic[]> = van.state([]);
  constructor(
    state: stateMapping<CommandPaletteState>,
    public plugin: KnowledgeBasePlugin,
  ) {
    super(state, "Your Topics", "Manage your topics and their associated verses");

    this.extras = van.derive(() => [
      {
        title: this.isediting.val ? "Stop Editing Topics" : "Edit Topics",
        description: "",
        click: () => {
          this.isediting.val = !this.isediting.val;
          this.updateViewState({ topCategory: KnowledgeBaseCategoryID });
          return false;
        },
      },
    ]);

    this.allItems = this.plugin.realTopics;
  }

  criteria = [(item: Topic) => item.title.val, (item: Topic) => item.content.val];

  renderItem(item: Topic): CommandItem {
    const verses = item.verses.val;

    return {
      title: item.title.val,
      description:
        item.content.val ||
        verses
          .slice(0, 5)
          .map(v => v.toString())
          .join(", ") + (verses.length > 5 ? `, and ${verses.length - 5} more...` : ""),
      click: () => (this.plugin.openView({ topic: item.id }), true),
      context: () => (
        (this.plugin.currentTopic.val = item),
        { topCategory: KnowledgeBaseVerseListCategoryID }
      ),
      extras: this.isediting.val
        ? div(
            {
              class: "icon-button",
              title: "Delete topic",
              onclick: (e: Event) => {
                e.stopPropagation();
                this.plugin.topics.val = this.plugin.topics.val.filter(q => q.id !== item.id);
                this.updateViewState({ topCategory: KnowledgeBaseCategoryID });
              },
            },
            renderIcon(Trash2),
          )
        : undefined,
    };
  }
}

/**
 * Command-palette category for verses in the plugin's current Knowledge Base topic.
 *
 * Items are derived from shared `currentTopic` state. Selecting a verse updates
 * the app's current verse; the context action opens TSK+ cross-references, while
 * edit mode exposes a control to remove the verse from this topic.
 *
 * @remarks
 * Because the category uses shared plugin state, callers must set
 * `currentTopic` before navigating here. Its title reacts to the selected topic.
 *
 * @see KnowledgeBasePlugin
 * @see TopicLabels
 */
export class VerseListCategory extends CommandCategory<VerseRef | VerseRefRange> {
  allItems: State<(VerseRef | VerseRefRange)[]>;
  isediting: State<boolean> = van.state(false);
  constructor(
    state: stateMapping<CommandPaletteState>,
    public plugin: KnowledgeBasePlugin,
  ) {
    super(state, "Verse List", "Manage your verse list");
    this.extras = van.derive(() => [
      {
        title: this.isediting.val ? "Stop Editing Topic" : "Edit Topic",
        description: "",
        click: () => (
          (this.isediting.val = !this.isediting.val),
          this.updateViewState({ topCategory: KnowledgeBaseVerseListCategoryID }),
          false
        ),
      },
      {
        title: `View: ${this.plugin.currentTopic.val.title.val}`,
        description: "",
        click: () => (this.plugin.openView({ topic: this.plugin.currentTopic.val.id }), true),
      },
      {
        title: "Back to Your Topics",
        description: "",
        click: () => (this.updateViewState({ topCategory: KnowledgeBaseCategoryID }), false),
      },
    ]);
    this.allItems = van.derive(() => this.plugin.currentTopic.val.verses.val);

    van.derive(() => (this.title.val = `Topic: ${this.plugin.currentTopic.val.title.val}`));
  }

  criteria = [(item: VerseRef | VerseRefRange) => item.toString()];

  renderItem(item: VerseRef | VerseRefRange): CommandItem {
    const range = item instanceof VerseRefRange ? item : new VerseRefRange(item);
    return {
      title: range.toString(),
      description:
        this.plugin.app.translationManager.getRangeText(range, this.plugin.app.translationState.val) ?? "",
      click: () => ((this.plugin.app.verseState.val = range.start), true),
      context: () => ((this.plugin.app.verseState.val = range.start), { topCategory: TSKCrossRefCategoryID }),
      extras: this.isediting.val
        ? div(
            {
              class: "icon-button",
              title: "Delete verse from topic",
              onclick: (e: Event) => {
                e.stopPropagation();
                this.plugin.currentTopic.val.verses.val = this.plugin.currentTopic.val.verses.val.filter(
                  reference => reference.toOSIS() !== range.toOSIS(),
                );
                this.updateViewState({ topCategory: KnowledgeBaseVerseListCategoryID });
              },
            },
            renderIcon(Trash2),
          )
        : undefined,
    };
  }
}
