import {
  highlight,
  MarkdownEditor,
  menu,
  mergeReactive,
  reactive,
  renderIcon,
  State,
  van,
  View,
} from "@touchgrass/framework";
import { Bookmark, ChevronDown, ChevronRight, Pencil, Plus, Trash2, X } from "lucide";
import { OSIS, parseVerseReference, VerseRef, VerseRefRange } from "src/models/VerseRef";
import { VerseHighlightPatterns } from "src/ui/VerseScreen";
import Plugin from "../../core/Plugin";
import { KnowledgeBaseCategoryID, KnowledgeBaseVerseListCategoryID } from "../categoryIDs";
import "./KnowledgeBase.css";
import { TopicLabels, VerseListCategory } from "./KnowledgeBaseCategorys";

const { div, button, input, span, hr } = van.tags;
type KnowledgeReference = VerseRef | VerseRefRange;

export type Topic = {
  id: number;
  title: State<string>;
  content: State<string>;
  verses: State<KnowledgeReference[]>;
  children: State<number[]>;
};

type SerializedTopic = {
  id: number;
  title: string;
  content: string;
  verses: OSIS[]; // OSIS references
  children: number[]; // Child topic IDs
};

type KnowledgeBasePluginSettings = {
  topics: SerializedTopic[];
};

const defaultKnowledgeBaseSettings: KnowledgeBasePluginSettings = {
  topics: [
    {
      id: 0,
      title: "What is the meaning of life according to the Bible?",
      content:
        "The Bible suggests that the meaning of life is to love and serve God and others (Ecclesiastes 12:13, Matthew 22:37-39).",
      verses: ["Eccl.12.13", "Matt.22.37"],
      children: [],
    },
  ],
};

function referenceContainsVerse(reference: KnowledgeReference, verse: VerseRef): boolean {
  return reference instanceof VerseRefRange ? reference.contains(verse) : reference.isSame(verse);
}

/**
 * Owns personal knowledge topics, their persistence, views, and palette categories.
 *
 * Topics keep reactive titles, content, verse references, and child IDs in
 * memory, while plugin settings store a serialized form. The plugin registers
 * the index/topic views, topic and verse-list categories, verse tagging UI, and
 * a date-based reading-history topic.
 *
 * @remarks
 * Topic writes are throttled through `saveTopics()`. `currentTopic` is shared
 * context for the verse-list category and topic view, so callers should set it
 * before navigating to that category.
 *
 * @see IndexView
 * @see TopicView
 * @see TopicLabels
 * @see VerseListCategory
 */
export default class KnowledgeBasePlugin extends Plugin {
  topics = van.state<Topic[]>([]);
  realTopics = van.derive(() => this.topics.val.filter(q => q.title.val || q.content.val));
  settings = reactive(defaultKnowledgeBaseSettings);

  readonly currentTopic: State<Topic> = van.state({
    id: -1,
    title: van.state(""),
    content: van.state(""),
    verses: van.state([]),
    children: van.state([]),
  });

  async onload(): Promise<void> {
    // Load topics from storage
    mergeReactive(this.settings, await this.loadSettings(defaultKnowledgeBaseSettings));
    this.topics = van.state(this.settings.topics.val.map(q => this.deserializeTopic(q)));
    this.realTopics = van.derive(() => this.topics.val.filter(q => q.title.val || q.content.val));

    van.derive(() => (this.settings.topics.val = this.serializeTopics()));
    this.reactiveThrottleSaveSettings(this.settings);

    this.registerView("knowledge-base-index", () => new IndexView(this));
    this.registerView("knowledge-base-topic", () => new TopicView(this));
    this.registerPalette(KnowledgeBaseCategoryID, args => new TopicLabels(args.state, this));
    this.registerPalette(KnowledgeBaseVerseListCategoryID, args => new VerseListCategory(args.state, this));

    this.registerUnload(
      this.app.onVerseStateChange(verse => {
        const now = new Date();
        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, "0");
        const day = String(now.getDate()).padStart(2, "0");
        const formattedDate = `${year}-${month}-${day}`;

        const topic = this.topics.val.find(topic => topic.title.val === formattedDate);
        if (topic) {
          topic.verses.val = [...topic.verses.val, verse];
        } else {
          this.topics.val = [
            ...this.topics.val,
            {
              id: this.genID(),
              title: van.state(formattedDate),
              content: van.state(""),
              verses: van.state([verse]),
              children: van.state([]),
            },
          ];
        }
      }),
    );
    this.addVerseAction({
      id: "tag-verse",
      name: "Bookmark Verse",
      icon: Bookmark,
      onTrigger: verseInfo => this.syncTopicStatus(verseInfo),
    });
  }

  syncTopicStatus(verseInfo: { verse: VerseRef; event: Event }) {
    const usedTopics = van.state(
      this.realTopics.val.filter(topic =>
        topic.verses.val.some(reference => referenceContainsVerse(reference, verseInfo.verse)),
      ),
    );
    const isAddingTopic = van.state(false);
    const newTopicLabel = van.state("");

    const refreshUsedTopics = () => {
      usedTopics.val = this.realTopics.val.filter(topic =>
        topic.verses.val.some(reference => referenceContainsVerse(reference, verseInfo.verse)),
      );
    };

    const openTopic = (topic: Topic, event: Event) => {
      event.preventDefault();
      event.stopPropagation();
      this.currentTopic.val = topic;
      this.openView({ topic: topic.id });
    };

    const addVerseToTopic = (topic: Topic) => {
      if (!topic.verses.val.some(reference => referenceContainsVerse(reference, verseInfo.verse))) {
        topic.verses.val = [...topic.verses.val, verseInfo.verse];
      }
      refreshUsedTopics();
    };

    const removeVerseFromTopic = (topic: Topic) => {
      topic.verses.val = topic.verses.val.filter(
        reference => !referenceContainsVerse(reference, verseInfo.verse),
      );
      refreshUsedTopics();
    };

    const addTopicLabel = () => {
      const label = newTopicLabel.val.trim();
      if (!label) return;

      const existingTopic = this.realTopics.val.find(
        topic => topic.title.val.trim().toLowerCase() === label.toLowerCase(),
      );

      if (existingTopic) {
        addVerseToTopic(existingTopic);
      } else {
        const topic: Topic = {
          id: this.genID(),
          title: van.state(label),
          content: van.state(""),
          verses: van.state([verseInfo.verse]),
          children: van.state([]),
        };
        this.topics.val = [...this.topics.val, topic];
        this.currentTopic.val = topic;
      }

      newTopicLabel.val = "";
      isAddingTopic.val = false;
      window.setTimeout(refreshUsedTopics, 0);
    };

    return () =>
      div(
        { onclick: (e: Event) => e.stopPropagation() },
        () =>
          div(
            ...usedTopics.val.map(topic =>
              button(
                {
                  class: "bookmark-added",
                  onclick: () => removeVerseFromTopic(topic),
                  oncontextmenu: (event: Event) => openTopic(topic, event),
                },
                topic.title,
              ),
            ),
          ),
        () =>
          isAddingTopic.val
            ? div(
                input({
                  class: "note-area",
                  placeholder: "Enter a topic name",
                  value: () => newTopicLabel.val,
                  oninput: (event: Event) => (newTopicLabel.val = (event.target as HTMLInputElement).value),
                  onkeydown: (event: Event) => (event as KeyboardEvent).key === "Enter" && addTopicLabel(),
                }),
                button({ onclick: addTopicLabel }, "Add"),
              )
            : button(
                {
                  class: "icon-button",
                  onclick: (event: MouseEvent) => {
                    isAddingTopic.val = true;
                    const element = (event.currentTarget as HTMLElement)?.closest(".info-container");
                    window.setTimeout(
                      () => element?.querySelector<HTMLInputElement>(".note-area")?.focus(),
                      0,
                    );
                  },
                  "aria-label": "Add Topic Label",
                  title: "Add Topic Label",
                },
                renderIcon(Plus),
              ),
        () => {
          const unusedTopics = this.realTopics.val.filter(
            topic => !usedTopics.val.some(usedTopic => usedTopic.id === topic.id),
          );
          return unusedTopics.length > 0 ? hr() : null;
        },
        () => {
          const unusedTopics = this.realTopics.val.filter(
            topic => !usedTopics.val.some(usedTopic => usedTopic.id === topic.id),
          );

          return div(
            ...unusedTopics.map(topic =>
              button(
                {
                  class: "bookmark-not-added",
                  onclick: () => addVerseToTopic(topic),
                  oncontextmenu: (event: Event) => openTopic(topic, event),
                },
                topic.title,
              ),
            ),
          );
        },
      );
  }

  genID() {
    return Math.max(0, ...this.topics.val.map(q => q.id)) + 1;
  }

  createTopic(
    title: string,
    content: string,
    verses: KnowledgeReference[] = [],
    children: number[] = [],
  ): Topic {
    const topic: Topic = {
      id: this.genID(),
      title: van.state(title.trim()),
      content: van.state(content.trim()),
      verses: van.state(this.uniqueVerses(verses)),
      children: van.state([...new Set(children)]),
    };

    this.topics.val = [...this.topics.val, topic];
    this.currentTopic.val = topic;
    return topic;
  }

  serializeTopics(): SerializedTopic[] {
    const realTopicIds = new Set(this.realTopics.val.map(topic => topic.id));

    return this.realTopics.val.map(topic => ({
      id: topic.id,
      title: topic.title.val,
      content: topic.content.val,
      verses: this.uniqueVerses(topic.verses.val).map(verse => verse.toOSIS()),
      children: [
        ...new Set(topic.children.val.filter(childId => childId !== topic.id && realTopicIds.has(childId))),
      ],
    }));
  }

  private uniqueVerses(verses: KnowledgeReference[]): KnowledgeReference[] {
    const seen = new Set<string>();
    const deduped: KnowledgeReference[] = [];

    for (const verse of verses) {
      const key = verse.toOSIS();
      if (seen.has(key)) continue;
      seen.add(key);
      deduped.push(verse);
    }

    return deduped;
  }

  openView(state: { topic: number }) {
    const view = this.app.workspace.layout.findOrCreateViewById("knowledge-base-topic", {
      id: state.topic,
    });
    (view as TopicView).state.id.val = state.topic;
  }

  deserializeTopic({ id, title, content, verses, children }: SerializedTopic): Topic {
    return {
      id,
      title: van.state(title),
      content: van.state(content),
      verses: van.state(verses.map(osis => parseVerseReference(osis))),
      children: van.state(children),
    };
  }
}

/**
 * Workspace view that renders the Knowledge Base topic hierarchy.
 *
 * The view opens topics, adds child topics, and exposes context-menu edit/delete
 * actions. Its expansion state stores complete ancestor paths so identical topic
 * IDs under different parents can be expanded independently.
 *
 * @remarks
 * Recursive rendering guards against revisiting an ancestor ID, preventing a
 * cyclic child relationship from recursing forever. Expansion state is local UI
 * state, separate from the serialized topic data.
 *
 * @see KnowledgeBasePlugin
 * @see TopicView
 */
class IndexView extends View {
  viewTypeId = "knowledge-base-index";
  // Each expanded entry stores the full node path [...parents, currentId].
  expandedTopics = van.state<number[][]>([]);

  constructor(public plugin: KnowledgeBasePlugin) {
    super("Study Notes", {}, null);
  }

  private isPathExpanded(path: number[]): boolean {
    return this.expandedTopics.val.some(
      expandedPath =>
        expandedPath.length === path.length && expandedPath.every((id, idx) => id === path[idx]),
    );
  }

  create() {
    const renderChildren = (topics: Topic[], parents: number[]): Element[] =>
      topics.map(q => {
        const hasChildren = q.children.val.length > 0 && !parents.includes(q.id);
        const nodePath = [...parents, q.id];
        const isExpanded = this.isPathExpanded(nodePath);
        return div(
          {
            class: "kb-tree-node",
          },
          div(
            { class: "kb-tree-row" },
            hasChildren
              ? span(
                  {
                    class: `expand-toggle ${isExpanded ? "is-expanded" : "is-collapsed"}`,
                    onclick: (e: MouseEvent) => {
                      e.stopPropagation();
                      if (isExpanded) {
                        this.expandedTopics.val = this.expandedTopics.val.filter(
                          expandedPath =>
                            expandedPath.length !== nodePath.length ||
                            expandedPath.some((id, idx) => id !== nodePath[idx]),
                        );
                      } else {
                        this.expandedTopics.val = [...this.expandedTopics.val, nodePath];
                      }
                    },
                  },
                  () => renderIcon(isExpanded ? ChevronDown : ChevronRight),
                )
              : span({ class: "expand-toggle is-empty" }),
            div(
              {
                class: "topic-item",
                onclick: () => this.plugin.openView({ topic: q.id }),
                oncontextmenu: (e: MouseEvent) => {
                  e.preventDefault();
                  menu(e, [
                    {
                      label: "Edit Topic",
                      icon: Pencil,
                      action: () => this.plugin.openView({ topic: q.id }),
                    },
                    {
                      label: "Add Child Topic",
                      icon: Plus,
                      action: () => {
                        const newId = this.plugin.genID();
                        q.children.val = [...q.children.val, newId];

                        this.plugin.openView({ topic: newId });
                      },
                    },
                    {
                      label: "Delete Topic",
                      icon: Trash2,
                      action: () =>
                        (this.plugin.topics.val = this.plugin.topics.val.filter(quest => quest !== q)),
                    },
                  ]);
                },
              },
              span({ class: "topic-label" }, q.title),
            ),
          ),
          hasChildren && isExpanded
            ? div(
                { class: "kb-tree-children" },
                renderChildren(
                  q.children.val
                    .map(id => this.plugin.realTopics.val.find(quest => quest.id === id))
                    .filter(Boolean) as Topic[],
                  [...parents, q.id],
                ),
              )
            : null,
        );
      });
    return div({ class: "knowledge-base-index" }, () =>
      div(
        renderChildren(this.plugin.realTopics.val, []),
        span(
          { class: "icon-button", onclick: () => this.plugin.openView({ topic: this.plugin.genID() }) },
          renderIcon(Plus),
        ),
      ),
    );
  }
}

/**
 * Editor view for one Knowledge Base topic and its linked Scripture references.
 *
 * The view resolves its current topic from the serialized numeric `id`, exposes
 * title/content editing, manages verse and child-topic relationships, and
 * updates the plugin's shared `currentTopic` for palette navigation.
 *
 * @remarks
 * When the requested ID has no stored topic, the view presents a transient blank
 * topic; it is added to the plugin collection after it receives a title. The
 * view state serializes the topic ID, not a copy of the topic contents.
 *
 * @see KnowledgeBasePlugin
 * @see IndexView
 */
class TopicView extends View<{ id: number }> {
  viewTypeId = "knowledge-base-topic";

  readonly cTopic: State<Topic>;

  constructor(public plugin: KnowledgeBasePlugin) {
    super("Study Note", { id: plugin.genID() }, null);
    this.cTopic = van.derive(
      () =>
        this.plugin.topics.val.find(q => q.id === this.state.id.val) || {
          id: this.state.id.val,
          title: van.state(""),
          content: van.state(""),
          verses: van.state([]),
          children: van.state([]),
        },
    );
    van.derive(() => {
      if (this.cTopic.val.title.val && !this.plugin.topics.val.some(q => q.id === this.cTopic.val.id)) {
        this.plugin.topics.val = [...this.plugin.topics.val, this.cTopic.val];
      }
    });
    van.derive(() => {
      if (this.cTopic.val.id === -1) return;
      this.plugin.currentTopic.val = this.cTopic.val;
    });
    van.derive(() => {
      this.title.val = this.cTopic.val.title.val || "New Topic";
    });
  }

  focus() {
    (this.el?.querySelector("div.cm-content") as HTMLElement)?.focus();
  }

  create(): HTMLElement {
    return div(
      { class: "knowledge-base-topic" },
      div(
        { class: "topic-editor" },
        input({
          class: "topic-title-input",
          value: this.cTopic.val.title,
          placeholder: "Enter a name",
          oninput: e => (this.cTopic.val.title.val = e.target.value),
        }),
        MarkdownEditor({ content: this.cTopic.val.content }),
        () =>
          div(
            { class: "verses" },
            "Verses",
            this.cTopic.val.verses.val.map(reference => {
              const text =
                reference instanceof VerseRefRange
                  ? this.plugin.app.translationManager.getRangeText(
                      reference,
                      this.plugin.app.translationState.val,
                    )
                  : this.plugin.app.translationManager.getVerseText(
                      reference,
                      this.plugin.app.translationState.val,
                    );
              const selectedVerse = reference instanceof VerseRefRange ? reference.start : reference;
              return div(
                {
                  class: "verse",
                  onclick: () => (
                    this.plugin.app.workspace.layout.findOrCreateViewById("verse-screen"),
                    (this.plugin.app.verseState.val = selectedVerse)
                  ),
                },
                reference.toString(),
                div(highlight(text ?? "", VerseHighlightPatterns)),
                span(
                  {
                    class: "icon-button delete",
                    onclick: () => {
                      this.cTopic.val.verses.val = this.cTopic.val.verses.val.filter(
                        verse => verse.toOSIS() !== reference.toOSIS(),
                      );
                    },
                  },
                  renderIcon(X),
                ),
              );
            }),
            span(
              {
                class: "icon-button",
                onclick: () => this.plugin.app.workspace.layout.findOrCreateViewById("verse-screen"),
              },
              renderIcon(Plus),
            ),
          ),
        () =>
          div(
            { class: "children" },
            "Related Topics",
            this.cTopic.val.children.val.map(childId => {
              const child = this.plugin.topics.val.find(q => q.id === childId);
              if (!child) return null;
              return div(
                {
                  class: "child-topic",
                  onclick: () => (this.state.id.val = childId),
                },
                child.title,
                span(
                  {
                    class: "icon-button delete",
                    onclick: () => {
                      this.cTopic.val.children.val = this.cTopic.val.children.val.filter(
                        id => id !== childId,
                      );
                    },
                  },
                  renderIcon(X),
                ),
              );
            }),
            span(
              {
                class: "icon-button",
                onclick: (event: MouseEvent) =>
                  menu(event, [
                    ...this.plugin.realTopics.val
                      .filter(q => q.title.val)
                      .map(q => ({
                        label: q.title.val,
                        action: () => {
                          if (!this.cTopic.val.children.val.includes(q.id))
                            this.cTopic.val.children.val = [...this.cTopic.val.children.val, q.id];
                        },
                      })),
                    {
                      label: "Create New Topic",
                      action: () => {
                        const newId = this.plugin.genID();
                        this.cTopic.val.children.val = [...this.cTopic.val.children.val, newId];
                        this.state.id.val = newId;
                      },
                    },
                  ]),
              },
              renderIcon(Plus),
            ),
          ),
      ),
    );
  }

  deserializeState(str: string): { id: number } {
    const parsed = JSON.parse(str) as { id?: number | null; topic?: number | null };
    const resolvedId = parsed.id ?? parsed.topic;
    return { id: typeof resolvedId === "number" ? resolvedId : this.plugin.genID() };
  }

  serializeState(): string {
    return JSON.stringify({ id: this.state.id.val });
  }
}
