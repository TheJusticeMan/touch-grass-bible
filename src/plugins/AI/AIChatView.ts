import { View, van } from "@touchgrass/framework";
import { AICategoryID } from "../categoryIDs";
import type AIPlugin from "./AI";
import { sanitizeChatErrorMessage, type ChatMessage } from "./AIChat";
import "./AIChat.css";

const { button, div, form, h2, p, span, textarea } = van.tags;

export const AIChatViewID = "ai-chat";

const STUDY_SYSTEM_PROMPT = [
  "You are the Bible-study assistant inside Touch Grass Bible.",
  "Study in this order: establish the exact text and translation; observe what the passage says; read its immediate context; examine important words only when reliable lexical data is available; then consult cross-references.",
  "Keep direct observations, interpretation, inference, and application distinct. Preserve exact quoted wording and name its translation. Do not blend translations or invent verse wording.",
  "Label source material such as TSK+ cross-references and Nave's topical entries; treat them as study leads, not proof that passages are explicitly linked.",
  "If a requested word definition or historical detail cannot be verified from available data, say so rather than guessing.",
].join(" ");

function readableRequestError(error: unknown, apiKey: string): string {
  const rawMessage = error instanceof Error ? error.message : String(error);
  const message = sanitizeChatErrorMessage(rawMessage, [apiKey]) || "Unknown error";
  if (error instanceof TypeError && /failed to fetch|networkerror|load failed/i.test(rawMessage)) {
    return `Could not reach the chat endpoint. Check its URL, network access, server CORS settings, and the app's Content Security Policy. Details: ${message}`;
  }
  return message;
}

/**
 * Singleton workspace view for streaming, multi-turn Bible-study chat.
 *
 * The view renders accessible message, error, and status regions; sends the
 * current draft with prior in-memory messages and the app's preferred
 * translation; and supports selected-verse insertion and stopping generation.
 *
 * @remarks
 * Conversation messages are held in VanJS state and are not persisted by this
 * view. Each request has a generation ID and `AbortController` so stale chunks
 * are ignored; `onUnmount()` aborts active generation. The plugin supplies the
 * provider settings and tool-authorization policy.
 *
 * @see AIPlugin
 * @see ChatMessage
 */
export class AIChatView extends View {
  readonly viewTypeId = AIChatViewID;
  isSingleton = true;
  readonly messages = van.state<ChatMessage[]>([]);
  readonly draft = van.state("");
  readonly isSending = van.state(false);
  readonly status = van.state("Ready");
  readonly error = van.state("");

  private requestGeneration = 0;
  private abortController?: AbortController;

  constructor(public plugin: AIPlugin) {
    super("AI Chat", {});
  }

  create(): HTMLElement {
    return div(
      { class: "ai-chat-view" },
      div(
        { class: "ai-chat-header" },
        div(
          { class: "ai-chat-heading" },
          h2("Bible study chat"),
          span(() => `Model: ${this.plugin.settings.aiModel}`),
        ),
        div(
          { class: "ai-chat-header-actions" },
          button(
            {
              type: "button",
              onclick: () => this.plugin.app.commandPalette.open({ topCategory: AICategoryID }),
            },
            "AI settings",
          ),
          button(
            {
              type: "button",
              disabled: () => this.messages.val.length === 0 && !this.isSending.val,
              onclick: () => this.clearConversation(),
            },
            "Clear chat",
          ),
        ),
      ),
      div(
        {
          class: "ai-chat-log",
          role: "log",
          "aria-live": "polite",
          "aria-relevant": "additions text",
        },
        () => this.renderMessages(),
      ),
      div({ class: "ai-chat-error", role: "alert", hidden: () => !this.error.val }, this.error),
      p({ class: "ai-chat-status", role: "status" }, () => this.status.val),
      form(
        {
          class: "ai-chat-composer",
          onsubmit: (event: SubmitEvent) => {
            event.preventDefault();
            void this.sendMessage();
          },
        },
        textarea({
          class: "ai-chat-input",
          "aria-label": "Message the Bible study assistant",
          rows: 3,
          placeholder: "Ask a question about Scripture. Enter to send; Shift+Enter for a new line.",
          value: () => this.draft.val,
          disabled: () => this.isSending.val,
          oninput: (event: Event) => {
            this.draft.val = (event.target as HTMLTextAreaElement).value;
          },
          onkeydown: (event: KeyboardEvent) => {
            if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
            event.preventDefault();
            void this.sendMessage();
          },
        }),
        div(
          { class: "ai-chat-composer-actions" },
          button(
            {
              type: "button",
              onclick: () => this.insertSelectedVerse(),
            },
            "Insert selected verse",
          ),
          div(
            { class: "ai-chat-send-actions" },
            button(
              {
                type: "button",
                disabled: () => !this.isSending.val,
                onclick: () => this.stopGeneration(),
              },
              "Stop",
            ),
            button(
              {
                type: "submit",
                disabled: () => this.isSending.val || !this.draft.val.trim(),
              },
              "Send",
            ),
          ),
        ),
      ),
    );
  }

  focus(): void {
    this.focusInput();
  }

  onUnmount(): void {
    this.stopGeneration();
  }

  private renderMessages(): HTMLElement {
    const messages = this.messages.val;
    if (messages.length === 0) {
      return div(
        { class: "ai-chat-empty" },
        h2("Start with the text"),
        p(
          "Ask a question or begin with a passage. The assistant will keep Scripture text, context, and interpretation distinct.",
        ),
        div(
          { class: "ai-chat-suggestions" },
          button(
            {
              type: "button",
              onclick: () => this.setPrompt("Explain John 3:16 in its immediate context."),
            },
            "Explain a verse in context",
          ),
          button(
            {
              type: "button",
              onclick: () =>
                this.setPrompt("Compare John 3:16 in KJV and WEB, keeping the wording separate."),
            },
            "Compare translations",
          ),
        ),
      );
    }

    return div(
      { class: "ai-chat-message-list" },
      ...messages.map(message =>
        div(
          { class: `ai-chat-message is-${message.role}` },
          span({ class: "ai-chat-message-role" }, message.role === "assistant" ? "Assistant" : "You"),
          div(
            { class: "ai-chat-message-content" },
            message.content || (this.isSending.val && message.role === "assistant" ? "Thinking..." : ""),
          ),
        ),
      ),
    );
  }

  private async sendMessage(): Promise<void> {
    const content = this.draft.val.trim();
    if (!content || this.isSending.val) return;

    if (!this.plugin.settings.aiApiKey) {
      this.error.val = "Set an AI API key before sending a message.";
      this.status.val = "AI setup required";
      this.plugin.app.commandPalette.open({ topCategory: AICategoryID });
      return;
    }

    this.error.val = "";
    this.status.val = "Thinking...";
    this.isSending.val = true;
    this.plugin.chat.apiKey = this.plugin.settings.aiApiKey;
    this.plugin.chat.endpoint = this.plugin.settings.aiEndpoint;

    const previousMessages = this.messages.val;
    const userMessage: ChatMessage = { role: "user", content };
    const assistantMessage: ChatMessage = { role: "assistant", content: "" };
    const assistantIndex = previousMessages.length + 1;
    const generation = ++this.requestGeneration;
    const controller = new AbortController();
    this.abortController = controller;
    this.messages.val = [...previousMessages, userMessage, assistantMessage];
    this.draft.val = "";
    this.scrollToBottom();

    const preferredTranslation = this.plugin.app.translationState.val;
    const requestMessages: ChatMessage[] = [
      {
        role: "system",
        content: `${STUDY_SYSTEM_PROMPT} Preferred app translation: ${preferredTranslation}.`,
      },
      ...previousMessages,
      userMessage,
    ];

    try {
      const response = await this.plugin.chat.request(
        {
          model: this.plugin.settings.aiModel,
          messages: requestMessages,
          max_completion_tokens: 2000,
          stream: true,
          signal: controller.signal,
        },
        delta => {
          if (generation !== this.requestGeneration) return false;
          if (typeof delta.content !== "string" || delta.content.length === 0) return true;
          const nextMessages = [...this.messages.val];
          const current = nextMessages[assistantIndex];
          if (!current) return true;
          nextMessages[assistantIndex] = {
            ...current,
            content: `${current.content ?? ""}${delta.content}`,
          };
          this.messages.val = nextMessages;
          this.scrollToBottom();
          return true;
        },
      );

      if (generation !== this.requestGeneration) return;
      const nextMessages = [...this.messages.val];
      const current = nextMessages[assistantIndex];
      if (!current) return;
      if (
        typeof response.content === "string" &&
        response.content.length > 0 &&
        response.content !== current.content
      ) {
        nextMessages[assistantIndex] = { ...current, content: response.content };
      } else if (!current.content) {
        nextMessages[assistantIndex] = { ...current, content: "No text response was returned." };
      }
      this.messages.val = nextMessages;
      this.status.val = "Ready";
      this.scrollToBottom();
    } catch (requestError) {
      if (generation !== this.requestGeneration) return;
      const aborted =
        controller.signal.aborted || (requestError instanceof Error && requestError.name === "AbortError");
      const message = readableRequestError(requestError, this.plugin.settings.aiApiKey);
      if (aborted) {
        this.status.val = "Response stopped";
      } else {
        this.error.val = message;
        this.status.val = "Request failed";
        this.plugin.app.console.error("[AI Chat] Request failed", message);
        globalThis.console.error("[AI Chat] Request failed:", message);
      }
      const nextMessages = [...this.messages.val];
      const current = nextMessages[assistantIndex];
      if (current) {
        const responseText = current.content?.trim();
        nextMessages[assistantIndex] = {
          ...current,
          content: aborted
            ? responseText || "Response stopped."
            : [responseText, `Request failed: ${message}`].filter(Boolean).join("\n\n"),
        };
        this.messages.val = nextMessages;
      }
    } finally {
      if (generation === this.requestGeneration) {
        this.isSending.val = false;
        this.abortController = undefined;
      }
    }
  }

  private stopGeneration(): void {
    if (!this.isSending.val && !this.abortController) return;
    this.requestGeneration += 1;
    this.abortController?.abort();
    this.abortController = undefined;
    this.isSending.val = false;
    this.status.val = "Response stopped";
    const nextMessages = [...this.messages.val];
    const lastMessage = nextMessages.at(-1);
    if (lastMessage?.role === "assistant" && !lastMessage.content) {
      nextMessages[nextMessages.length - 1] = { ...lastMessage, content: "Response stopped." };
      this.messages.val = nextMessages;
    }
  }

  private clearConversation(): void {
    this.stopGeneration();
    this.messages.val = [];
    this.error.val = "";
    this.status.val = "Ready";
  }

  private insertSelectedVerse(): void {
    const verse = this.plugin.app.verseState.val;
    const quotedVerse = `${verse.toString()} (${this.plugin.app.translationState.val}): "${verse.vTXT}"`;
    this.draft.val = this.draft.val ? `${this.draft.val}\n\n${quotedVerse}` : quotedVerse;
    this.focusInput();
  }

  private setPrompt(prompt: string): void {
    this.draft.val = prompt;
    this.focusInput();
  }

  private focusInput(): void {
    this.el.querySelector<HTMLTextAreaElement>(".ai-chat-input")?.focus();
  }

  private scrollToBottom(): void {
    queueMicrotask(() => {
      if (!this.isCreated) return;
      const log = this.el.querySelector<HTMLElement>(".ai-chat-log");
      if (log) log.scrollTop = log.scrollHeight;
    });
  }
}
