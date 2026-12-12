import type { Tool } from "../../core/ToolsAPI";
import type { NaveTopicNode } from "./NavesTopicalBibleData";

export type NaveStudyNode = NaveTopicNode;
type SearchTopicsArgs = { query: string; limit?: number };
type GetTopicArgs = { topicId: string };

const MAX_TOPIC_RESULTS = 50;

export function searchNaveTopics<T extends NaveStudyNode>(nodes: T[], query: string, limit = 10): T[] {
  const normalized = String(query).trim().toLowerCase();
  if (!normalized) throw new Error("Topic query cannot be empty.");
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_TOPIC_RESULTS) {
    throw new Error(`Topic search limit must be an integer between 1 and ${MAX_TOPIC_RESULTS}.`);
  }
  return nodes
    .filter(topic =>
      [topic.title, topic.fullTitle, ...(topic.relatedTopics ?? [])]
        .join(" ")
        .toLowerCase()
        .includes(normalized),
    )
    .slice(0, limit);
}

export function getNaveTopic<T extends NaveStudyNode>(nodes: T[], topicId: string): T | undefined {
  return nodes.find(topic => topic.id === topicId);
}

export function createBibleSearchTopicsTool(getNodes: () => NaveStudyNode[]): Tool<
  SearchTopicsArgs,
  {
    source: string;
    query: string;
    topics: { id: string; title: string; path: string[]; verseCount: number; relatedTopics: string[] }[];
  }
> {
  return {
    displayName: "Find Related Subjects",
    definition: {
      function: {
        name: "bible_search_topics",
        description: "Search topic titles and related-topic labels in Nave's Topical Bible.",
        parameters: {
          type: "object",
          properties: {
            query: { type: "string", trim: true, minLength: 1, maxLength: 200 },
            limit: { type: "integer", minimum: 1, maximum: MAX_TOPIC_RESULTS },
          },
          required: ["query"],
          additionalProperties: false,
        },
      },
    },
    getActivityText: args => `Finding subjects related to ${args.query}`,
    execute: args => ({
      source: "Nave's Topical Bible",
      query: args.query.trim(),
      topics: searchNaveTopics(getNodes(), args.query, args.limit ?? 10).map(topic => ({
        id: topic.id,
        title: topic.title,
        path: topic.path,
        verseCount: topic.verses.length,
        relatedTopics: topic.relatedTopics,
      })),
    }),
  };
}

export function createBibleGetTopicTool(getNodes: () => NaveStudyNode[]): Tool<
  GetTopicArgs,
  {
    source: string;
    id: string;
    title: string;
    path: string[];
    depth: number;
    verses: string[];
    relatedTopics: string[];
    subtopics: { id: string; title: string }[];
  }
> {
  return {
    displayName: "Open a Subject",
    definition: {
      function: {
        name: "bible_get_topic",
        description: "Get a Nave's Topical Bible topic by the exact id returned from bible_search_topics.",
        parameters: {
          type: "object",
          properties: { topicId: { type: "string", trim: true, minLength: 1, maxLength: 300 } },
          required: ["topicId"],
          additionalProperties: false,
        },
      },
    },
    getActivityText: args => {
      const topic = getNaveTopic(getNodes(), args.topicId.trim());
      return topic ? `Opening ${topic.path.join(" / ")}` : "Opening the selected subject";
    },
    execute: args => {
      const nodes = getNodes();
      const topic = getNaveTopic(nodes, args.topicId.trim());
      if (!topic) throw new Error(`Nave topic not found: ${args.topicId}`);
      return {
        source: "Nave's Topical Bible",
        id: topic.id,
        title: topic.title,
        path: topic.path,
        depth: topic.depth,
        verses: topic.verses.slice(0, 100),
        relatedTopics: topic.relatedTopics,
        subtopics: topic.childIds.flatMap(id => {
          const child = getNaveTopic(nodes, id);
          return child ? [{ id: child.id, title: child.title }] : [];
        }),
      };
    },
  };
}
