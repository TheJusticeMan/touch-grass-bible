import { CommandCategory, CommandItem, CommandPaletteState, stateMapping, van } from "@touchgrass/framework";
import { VerseRef } from "src/models/VerseRef";
import { AICategoryID } from "src/plugins/categoryIDs";
import type AIPlugin from "./AI";
import { AISettingsID } from "./AI";
import { AIEmbeddingSearchDB, fitEmbeddingDimensions } from "./AIEmbeddingSearchDB";

type EmbeddingSearchCommand = { type: "query"; query: string } | { type: "hit"; hit: EmbeddingSearchHit };

type EmbeddingSearchHit = {
  verse: VerseRef;
  text: string;
  score: number;
};

/**
 * Command-palette category for semantic verse search over embedding vectors.
 *
 * It debounces query edits, initializes the shared embedding database, embeds
 * the query using the index's selected provider, and displays similarity-ranked
 * verse hits. Stable item keys keep keyboard selection attached to results as
 * searches complete.
 *
 * @remarks
 * Results are already similarity-ranked, so `getItems()` intentionally bypasses
 * the base substring matcher. Latest-wins async handling drops stale responses;
 * `onDispose()` clears the pending debounce timer. Selecting a hit updates the
 * app's current verse.
 *
 * @see AIEmbeddingSearchDB
 * @see AIPlugin
 */
export class AIEmbeddingSearchCategory extends CommandCategory<EmbeddingSearchCommand> {
  allItems = van.state<EmbeddingSearchCommand[]>([]);
  criteria: Array<(item: EmbeddingSearchCommand) => string> = [
    item => (item.type === "query" ? item.query : item.hit.verse.toString()),
    item => (item.type === "query" ? item.query : item.hit.text),
  ];

  private lastQuery = van.state("");
  private lastResults = van.state<EmbeddingSearchHit[]>([]);
  private resultsQuery = van.state("");
  private lastSearchConfig = "";
  private searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    state: stateMapping<CommandPaletteState>,
    public plugin: AIPlugin,
    private dbService: AIEmbeddingSearchDB,
  ) {
    super(state, "Smart Verse Search", "Find passages by meaning, theme, or question");
    this.extras = van.derive(() => {
      const items: CommandItem[] = [
        {
          title: "Back to Study Chat",
          description: "Ask a question about Scripture",
          click: () => (this.updateViewState({ topCategory: AICategoryID }), false),
        },
      ];

      if (!this.plugin.settings.aiApiKey.val) {
        items.push({
          title: "Set Up Passage Search",
          description:
            "Add your AI provider's API key or run Ollama (a local AI service) to search passages by meaning",
          click: () => (this.plugin.app.settingsUI.openPage(AISettingsID), false),
        });
      }

      return items;
    });

    van.derive(() => {
      this.requestSearch(this.state.query.val.trim());
    });

    van.derive(() => {
      const config = [
        this.plugin.settings.aiEmbeddingSearchModel.val,
        this.plugin.settings.aiEmbeddingSearchDimensions.val,
        this.plugin.settings.aiEmbeddingSearchMaxResults.val,
        this.plugin.settings.aiEmbeddingSearchMinMatchPercent.val,
      ].join(":");
      if (config === this.lastSearchConfig) return;
      this.lastSearchConfig = config;

      const query = this.state.query.val.trim();
      if (!query) return;
      this.resultsQuery.val = "";
      this.lastResults.val = [];
      this.requestSearch(query, true);
    });

    this.allItems = van.derive(() => {
      const trimmed = this.state.query.val.trim();
      const commands: EmbeddingSearchCommand[] = [];
      if (trimmed) {
        commands.push({ type: "query", query: trimmed });
      }

      const shouldShowResults = this.resultsQuery.val === trimmed && !!trimmed;
      if (shouldShowResults) {
        commands.push(...this.lastResults.val.map((hit): EmbeddingSearchCommand => ({ type: "hit", hit })));
      }

      return commands;
    });
  }

  /**
   * Gets similarity-ranked search results without applying the base substring filter.
   *
   * @returns The visible slice of the currently ranked embedding hits.
   */
  getItems(): EmbeddingSearchCommand[] {
    const remaining = Math.max(0, this.state.maxItems.val - this.previousItemCount);
    return this.allItems.val.slice(0, remaining);
  }

  protected onDispose(): void {
    if (this.searchDebounceTimer) clearTimeout(this.searchDebounceTimer);
    this.searchDebounceTimer = null;
  }

  renderItem(command: EmbeddingSearchCommand): CommandItem {
    if (command.type === "query") {
      let status = "Find passages related to your question";
      const asyncStatus = this.asyncStatus.val;

      if (this.state.query.val.trim() === command.query && asyncStatus.state === "loading") {
        status = asyncStatus.message;
      } else if (asyncStatus.state === "error" && this.lastQuery.val === command.query) {
        status = asyncStatus.message;
      } else if (this.resultsQuery.val === command.query) {
        status = `Found ${this.lastResults.val.length} related passages`;
      }

      return {
        key: `query:${command.query}`,
        title: "Search by Meaning",
        description: status,
        click: () => {
          this.requestSearch(command.query, true);
          return false;
        },
      };
    }

    return {
      key: `verse:${command.hit.verse.toString()}`,
      title: command.hit.verse.toString(),
      description: `${command.hit.text}; match strength ${Math.round(command.hit.score * 100)}%`,
      click: () => {
        this.plugin.app.verseState.val = command.hit.verse;
        return true;
      },
    };
  }

  private requestSearch(query: string, immediate = false): void {
    if (this.searchDebounceTimer) {
      clearTimeout(this.searchDebounceTimer);
      this.searchDebounceTimer = null;
    }

    if (!query) {
      this.invalidateAsync();
      return;
    }

    if (query === this.resultsQuery.val) {
      this.invalidateAsync({
        state: "success",
        message: `Found ${this.lastResults.val.length} related passages for “${query}”`,
      });
      return;
    }

    this.invalidateAsync({ state: "loading", message: "Preparing your search" });
    const schedule = () => {
      this.searchDebounceTimer = null;
      if (query === this.state.query.val.trim()) void this.runSearch(query);
    };

    if (immediate) {
      schedule();
      return;
    }

    this.searchDebounceTimer = setTimeout(schedule, 250);
  }

  private async runSearch(query: string): Promise<void> {
    if (!query.trim() || query !== this.state.query.val.trim()) return;

    const result = await this.runAsyncLatest(
      async signal => {
        const apiKey = this.plugin.settings.aiApiKey.val;
        const modelPreference = this.plugin.settings.aiEmbeddingSearchModel.val;
        const requestedDimensions = this.plugin.settings.aiEmbeddingSearchDimensions.val;
        const isReady = await this.dbService.initialize(apiKey, modelPreference, requestedDimensions);
        if (!isReady) {
          throw new Error(this.dbService.errorMessage || "Embedding database failed to initialize");
        }
        if (signal.aborted) return [];

        const dimensions = this.dbService.sourceDimensions;
        if (!dimensions) throw new Error("The selected embedding index has no dimensions");
        const queryEmbedding = await this.embedQuery(query, signal, dimensions, requestedDimensions > 0);
        if (signal.aborted) return [];
        const maxResults = this.plugin.settings.aiEmbeddingSearchMaxResults.val;
        const minMatchPercent = this.plugin.settings.aiEmbeddingSearchMinMatchPercent.val;
        const hits = await this.dbService.searchByEmbedding(
          queryEmbedding,
          maxResults,
          minMatchPercent / 100,
          apiKey,
          modelPreference,
          requestedDimensions,
        );

        return hits
          .map(hit => {
            const { book, chapter, verse, text } = hit.document;
            if (!text) return null;

            return {
              verse: new VerseRef(book, chapter, verse),
              text,
              score: hit.score,
            } satisfies EmbeddingSearchHit;
          })
          .filter((hit): hit is EmbeddingSearchHit => hit !== null);
      },
      {
        loadingMessage: `Finding passages related to “${query}”`,
        successMessage: results => `Found ${results.length} related passages for “${query}”`,
        errorMessage: error => {
          const message = error instanceof Error ? error.message : "";
          if (
            message.startsWith("Passage search is unavailable.") ||
            message.startsWith("Add your AI provider's API key") ||
            message.startsWith("Start Ollama")
          ) {
            return message;
          }
          return "Passage search is unavailable. Check your settings and try again";
        },
      },
      results => {
        this.lastQuery.val = query;
        this.lastResults.val = results;
        this.resultsQuery.val = query;
      },
    );

    if (result.status === "error") this.lastQuery.val = query;
  }

  private async embedQuery(
    query: string,
    signal: AbortSignal,
    dimensions: number,
    requestReducedDimensions: boolean,
  ): Promise<number[]> {
    if (this.dbService.sourceProvider === "openai") {
      return this.embedQueryOpenAI(
        query,
        this.dbService.sourceModel || "text-embedding-3-small",
        signal,
        dimensions,
        requestReducedDimensions,
      );
    }
    if (this.dbService.sourceProvider === "ollama") {
      return this.embedQueryOllama(
        query,
        this.dbService.sourceModel || "nomic-embed-text",
        signal,
        dimensions,
        requestReducedDimensions,
      );
    }
    if (this.plugin.settings.aiApiKey.val) {
      return this.embedQueryOpenAI(
        query,
        "text-embedding-3-small",
        signal,
        dimensions,
        requestReducedDimensions,
      );
    }
    return this.embedQueryOllama(query, "nomic-embed-text", signal, dimensions, requestReducedDimensions);
  }

  private async embedQueryOpenAI(
    query: string,
    model: string,
    signal: AbortSignal,
    dimensions: number,
    requestReducedDimensions: boolean,
  ): Promise<number[]> {
    if (!this.plugin.settings.aiApiKey.val) {
      throw new Error("Add your AI provider's API key to search passages");
    }
    const endpoint = this.plugin.chat.endpoint;
    const baseUrl = endpoint.endsWith("/chat/completions")
      ? endpoint.replace(/\/chat\/completions$/, "")
      : "https://api.openai.com/v1";

    const response = await fetch(`${baseUrl}/embeddings`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.plugin.settings.aiApiKey.val}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model,
        input: query,
        ...(requestReducedDimensions && model.startsWith("text-embedding-3") ? { dimensions } : {}),
      }),
      signal,
    });

    if (!response.ok) {
      throw new Error(`OpenAI embedding error: ${response.status} ${response.statusText}`);
    }

    const data = (await response.json()) as {
      data?: Array<{ embedding?: number[] }>;
    };
    const embedding = data.data?.[0]?.embedding;
    if (!embedding || !Array.isArray(embedding)) {
      throw new Error("OpenAI embedding response missing vector data");
    }
    return fitEmbeddingDimensions(embedding, dimensions);
  }

  private async embedQueryOllama(
    query: string,
    model: string,
    signal: AbortSignal,
    dimensions: number,
    requestReducedDimensions: boolean,
  ): Promise<number[]> {
    const response = await fetch("http://localhost:11434/api/embed", {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model,
        input: query,
        ...(requestReducedDimensions ? { dimensions } : {}),
      }),
      signal,
    });

    if (!response.ok) {
      throw new Error(`Ollama embedding error: ${response.status} ${response.statusText}`);
    }

    const data = (await response.json()) as { embeddings?: number[][] };
    const embedding = data.embeddings?.[0];
    if (!embedding || !Array.isArray(embedding)) {
      throw new Error("Ollama embedding response missing embeddings[0]");
    }
    return fitEmbeddingDimensions(embedding, dimensions);
  }
}
