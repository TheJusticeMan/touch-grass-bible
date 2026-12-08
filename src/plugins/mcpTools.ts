import { createBibleGetTopicTool, createBibleSearchTopicsTool } from "./NavesTopicalBible/NavesTools";
import { buildNaveIndex, type NaveTopic } from "./NavesTopicalBible/NavesTopicalBibleData";
import {
  createBibleGetChapterTool,
  createBibleGetPassageTool,
  createBibleGetVerseTool,
  createBibleSearchTool,
} from "./SearchTools";
import type { TranslationToolsContext } from "./toolContexts";
import { createBibleCompareTranslationsTool, createBibleListTranslationsTool } from "./TranslationTools";
import { createBibleGetCrossReferencesTool } from "./TSKTools";

export type McpStudyToolContext = {
  translations: TranslationToolsContext;
  crossReferences: Record<string, [string, number][]>;
  naveTopics: NaveTopic[];
};

export function createMcpToolSet(context: McpStudyToolContext) {
  const nodes = buildNaveIndex(context.naveTopics).nodes;
  const getNodes = () => nodes;
  return [
    createBibleListTranslationsTool(context.translations),
    createBibleGetVerseTool(context.translations),
    createBibleGetChapterTool(context.translations),
    createBibleGetPassageTool(context.translations),
    createBibleCompareTranslationsTool(context.translations),
    createBibleGetCrossReferencesTool(context.translations, context.crossReferences),
    createBibleSearchTopicsTool(getNodes),
    createBibleGetTopicTool(getNodes),
    createBibleSearchTool(context.translations),
  ];
}
