import { Prec } from "@codemirror/state";
import { EditorView, keymap, placeholder } from "@codemirror/view";
import { MarkdownEditor, View, menu, renderIcon, van } from "@touchgrass/framework";
import { Plus, Send, Square } from "lucide";
import type AIPlugin from "./AI";
import { AISettingsID } from "./AI";
import { sanitizeChatErrorMessage, type ChatMessage } from "./AIChat";
import "./AIChat.css";

const { button, details, div, form, h2, li, p, span, strong, summary, ul } = van.tags;

type ToolActivity = { toolName: string; displayName: string; activityText: string };
type ChatViewMessage = ChatMessage & { toolActivities?: ToolActivity[]; toolActivitiesOpen?: boolean };

function toProviderMessage({ role, content, tool_calls, tool_call_id, name }: ChatViewMessage): ChatMessage {
  return { role, content, tool_calls, tool_call_id, name };
}

export const AIChatViewID = "ai-chat";

const STUDY_SYSTEM_PROMPT = [
  "You are the Bible-study assistant inside Touch Grass Bible.",
  "Study in this order: establish the exact text and translation; observe what the passage says; read its immediate context; examine important words only when reliable lexical data is available; then consult cross-references.",
  "Keep direct observations, interpretation, inference, and application distinct. Preserve exact quoted wording and name its translation. Do not blend translations or invent verse wording.",
  "Name the source of study leads: TSK+ suggestions come from the Treasury of Scripture Knowledge, and topical results come from Nave's Topical Bible.",
  "Treat them as study leads, not proof that passages are explicitly linked.",
  "If a requested word definition or historical detail cannot be verified from available data, say so rather than guessing.",
].join(" ");

function readableRequestError(error: unknown, apiKey: string): string {
  const rawMessage = error instanceof Error ? error.message : String(error);
  const message = sanitizeChatErrorMessage(rawMessage, [apiKey]).toLowerCase();
  if (
    error instanceof TypeError &&
    (message.includes("failed to fetch") || message.includes("network") || message.includes("load failed"))
  ) {
    return "Could not reach the assistant service. Check your connection and try again";
  }
  if (
    message.includes("401") ||
    message.includes("403") ||
    message.includes("unauthorized") ||
    message.includes("invalid api key") ||
    message.includes("invalid access key")
  ) {
    return "Check your assistant access key and try again";
  }
  if (message.includes("429") || message.includes("rate limit") || message.includes("too many requests")) {
    return "The assistant service is receiving too many requests. Wait a moment and try again";
  }
  if (
    message.includes("404") ||
    message.includes("not found") ||
    message.includes("unknown model") ||
    message.includes("unsupported model")
  ) {
    return "Check the service address and selected model in Assistant Settings";
  }
  if (
    message.includes("500") ||
    message.includes("502") ||
    message.includes("503") ||
    message.includes("504") ||
    message.includes("service unavailable") ||
    message.includes("server error")
  ) {
    return "The assistant service is temporarily unavailable. Try again later";
  }
  if (message.includes("400") || message.includes("invalid request")) {
    return "Check your message and assistant settings, then try again";
  }
  return "Could not get a response. Check your connection and Assistant Settings, then try again";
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
  readonly messages = van.state<ChatViewMessage[]>([]);
  readonly draft = van.state("");
  readonly isSending = van.state(false);
  readonly status = van.state("Ready");
  readonly error = van.state("");

  private requestGeneration = 0;
  private abortController?: AbortController;

  constructor(public plugin: AIPlugin) {
    super("Bible Study Chat", {});
  }

  create(): HTMLElement {
    return div(
      { class: "ai-chat-view" },
      div(
        {
          class: "ai-chat-log",
          role: "log",
          "aria-live": "polite",
          "aria-relevant": "additions text",
        },
        div({ class: "ai-chat-thread" }, () => this.renderMessages()),
      ),
      div({ class: "ai-chat-error", role: "alert", hidden: () => !this.error.val }, this.error),
      div(
        {
          class: "ai-chat-status",
          role: "status",
          "aria-live": "polite",
          hidden: () => !this.status.val || this.status.val === "Ready",
        },
        () => this.status.val,
      ),
      form(
        {
          class: "ai-chat-composer",
          onsubmit: (event: SubmitEvent) => {
            event.preventDefault();
            if (this.isSending.val) this.stopGeneration();
            else this.sendMessage();
          },
        },
        this.createComposerEditor(),
        div(
          { class: "ai-chat-composer-actions" },
          button(
            {
              type: "button",
              title: "Append Current Verse",
              "aria-label": "Append Current Verse",
              onclick: (e: MouseEvent) =>
                menu(e.currentTarget as HTMLElement, [
                  {
                    label: `Append ${this.plugin.app.verseState.val.toString()} (${this.plugin.app.translationState.val})`,

                    action: () => this.appendSelectedVerse(),
                  },
                ]),
            },
            renderIcon(Plus),
          ),
          div(
            { class: "ai-chat-send-actions" },
            span(
              {
                class: "ai-chat-model-name",
                title: () => this.plugin.settings.aiModel.val,
                onclick: () => this.plugin.app.settingsUI.openPage(AISettingsID),
              },
              () => this.plugin.settings.aiModel.val,
            ),
            button(
              {
                type: "submit",
                title: "Send or Stop Response",
                "aria-label": "Send or Stop Response",
                disabled: () => !this.isSending.val && !this.draft.val.trim(),
              },
              () => (this.isSending.val ? renderIcon(Square) : renderIcon(Send)),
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
        h2("Explore Scripture"),
        p("Ask a question or enter a verse reference to keep text, context, and interpretation distinct"),
        div(
          { class: "ai-chat-suggestions" },
          button(
            {
              type: "button",
              onclick: () => this.setPrompt("Explain John 3:16 in its immediate context."),
            },
            "Explain a Verse in Context",
          ),
          button(
            {
              type: "button",
              onclick: () =>
                this.setPrompt("Compare John 3:16 in KJV and WEB, keeping the wording separate."),
            },
            "Compare Translations",
          ),
        ),
      );
    }

    return div(
      { class: "ai-chat-message-list" },
      div(
        button(
          {
            type: "button",
            onclick: () => this.clearConversation(),
          },
          "Clear Chat",
        ),
      ),
      ...messages.map((message, index) =>
        div(
          {
            class: `ai-chat-message is-${message.role}`,
            title: "Open Message Actions",
            onclick: (event: MouseEvent) => this.openMessageMenu(event, index, message),
          },
          message.toolActivities?.length
            ? div(
                { class: "ai-chat-tool-details-row" },
                details(
                  {
                    class: "ai-chat-tool-details",
                    open: message.toolActivitiesOpen ?? false,
                    ontoggle: (event: Event) =>
                      this.setToolActivitiesOpen(index, (event.currentTarget as HTMLDetailsElement).open),
                  },
                  summary(() =>
                    this.isSending.val
                      ? message.toolActivities?.at(-1)?.activityText || "..."
                      : "What the Assistant Did",
                  ),
                  this.renderToolActivities(message.toolActivities),
                ),
                span(
                  { class: "ai-chat-tool-count" },
                  `${message.toolActivities.length} ${message.toolActivities.length === 1 ? "action" : "actions"}`,
                ),
              )
            : null,
          div(
            { class: "ai-chat-message-content" },
            MarkdownEditor({
              content: van.state(
                message.content ||
                  (this.isSending.val && message.role === "assistant" ? "Working on your answer" : ""),
              ),
              readOnly: true,
            }),
          ),
        ),
      ),
    );
  }

  private renderToolActivities(activities: ToolActivity[]): HTMLElement {
    return ul(
      { class: "ai-chat-tool-list" },
      ...activities.map(({ displayName, activityText }) =>
        li({ class: "ai-chat-tool-entry" }, strong(`${displayName}:`), span(activityText)),
      ),
    );
  }

  private openMessageMenu(event: MouseEvent, index: number, message: ChatViewMessage): void {
    if (event.target instanceof Element && event.target.closest("a, button, summary, .ai-chat-tool-count"))
      return;
    event.stopPropagation();
    const items = [
      { label: "Copy Message Text", action: () => void this.copyMessage(index, false) },
      { label: "Copy Original Text", action: () => void this.copyMessage(index, true) },
      { label: "Select Message", action: () => this.selectMessage(index) },
      { label: "Use as Your Question", action: () => this.useMessageAsPrompt(index) },
    ];
    if (message.role === "user" && this.canResendUserMessage(index)) {
      items.push({ label: "Resend Message", action: () => this.resendUserMessage(index) });
    }
    if (message.role === "assistant" && this.canRegenerateResponse(index)) {
      items.push({ label: "Try Again", action: () => this.regenerateResponse(index) });
    }
    menu(event, items);
  }

  private async copyMessage(index: number, markdown: boolean): Promise<void> {
    const message = this.messages.val[index];
    if (!message) return;
    const content = this.el.querySelectorAll<HTMLElement>(".ai-chat-message-content")[index];
    const text = markdown
      ? (message.content ?? "")
      : content?.innerText?.trim() || content?.textContent?.trim() || message.content || "";
    if (!navigator.clipboard?.writeText) {
      this.error.val = "You can select and copy the message instead";
      this.status.val = "Could not copy the message";
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      this.error.val = "";
      this.status.val = markdown ? "Original text copied" : "Message text copied";
    } catch {
      this.error.val = "Select the message text and copy it instead";
      this.status.val = "Could not copy the message";
    }
  }

  private selectMessage(index: number): void {
    const content = this.el.querySelectorAll<HTMLElement>(".ai-chat-message-content")[index];
    const selection = window.getSelection();
    if (!content || !selection) return;
    const range = document.createRange();
    range.selectNodeContents(content);
    selection.removeAllRanges();
    selection.addRange(range);
    this.status.val = "Message text selected";
  }

  private useMessageAsPrompt(index: number): void {
    const message = this.messages.val[index];
    if (!message) return;
    this.draft.val = message.content ?? "";
    this.status.val = "Message added to the text box";
    this.focusInput();
  }

  private canResendUserMessage(index: number): boolean {
    const messages = this.messages.val;
    return (
      !this.isSending.val &&
      index === messages.length - 2 &&
      messages[index]?.role === "user" &&
      messages.at(-1)?.role === "assistant"
    );
  }

  private resendUserMessage(index: number): void {
    const message = this.messages.val[index];
    if (message?.role !== "user" || !this.canResendUserMessage(index)) return;
    this.draft.val = message.content ?? "";
    if (!this.plugin.settings.aiApiKey.val) {
      void this.sendMessage();
      return;
    }
    this.messages.val = this.messages.val.slice(0, index);
    void this.sendMessage();
  }

  private canRegenerateResponse(index: number): boolean {
    const messages = this.messages.val;
    return (
      !this.isSending.val &&
      index === messages.length - 1 &&
      messages[index]?.role === "assistant" &&
      messages[index - 1]?.role === "user"
    );
  }

  private regenerateResponse(index: number): void {
    if (!this.canRegenerateResponse(index)) return;
    const userMessage = this.messages.val[index - 1];
    if (userMessage?.role !== "user") return;
    this.draft.val = userMessage.content ?? "";
    if (!this.plugin.settings.aiApiKey.val) {
      void this.sendMessage();
      return;
    }
    this.messages.val = this.messages.val.slice(0, index - 1);
    void this.sendMessage();
  }

  private setToolActivitiesOpen(messageIndex: number, isOpen: boolean): void {
    const currentMessage = this.messages.val[messageIndex];
    if (!currentMessage || currentMessage.toolActivitiesOpen === isOpen) return;
    const nextMessages = [...this.messages.val];
    nextMessages[messageIndex] = { ...currentMessage, toolActivitiesOpen: isOpen };
    this.messages.val = nextMessages;
  }

  private async sendMessage(): Promise<void> {
    const content = this.draft.val.trim();
    if (!content || this.isSending.val) return;

    if (!this.plugin.settings.aiApiKey.val) {
      this.error.val = "Add your assistant access key before sending a message";
      this.status.val = "Add your assistant access key to start";
      this.plugin.app.settingsUI.openPage(AISettingsID);
      return;
    }

    this.error.val = "";
    this.status.val = "Working on your answer";
    this.isSending.val = true;
    this.plugin.chat.apiKey = this.plugin.settings.aiApiKey.val;
    this.plugin.chat.endpoint = this.plugin.settings.aiEndpoint.val;

    const previousMessages = this.messages.val;
    const userMessage: ChatViewMessage = { role: "user", content };
    const assistantMessage: ChatViewMessage = {
      role: "assistant",
      content: "",
      toolActivities: [],
      toolActivitiesOpen: false,
    };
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
      ...previousMessages.map(toProviderMessage),
      userMessage,
    ];

    try {
      const response = await this.plugin.chat.request(
        {
          model: this.plugin.settings.aiModel.val,
          messages: requestMessages,
          max_completion_tokens: this.plugin.getMaxCompletionTokens(),
          stream: true,
          signal: controller.signal,
          onToolActivity: (activityText, toolName, displayName) => {
            if (generation !== this.requestGeneration) return;
            const nextMessages = [...this.messages.val];
            const current = nextMessages[assistantIndex];
            if (!current || current.role !== "assistant") return;
            nextMessages[assistantIndex] = {
              ...current,
              toolActivities: [...(current.toolActivities ?? []), { toolName, displayName, activityText }],
            };
            this.messages.val = nextMessages;
            this.scrollToBottom();
          },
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
        nextMessages[assistantIndex] = { ...current, content: "Ask again to get a written response" };
      }
      this.messages.val = nextMessages;
      this.status.val = "Ready";
      this.scrollToBottom();
    } catch (requestError) {
      if (generation !== this.requestGeneration) return;
      const aborted =
        controller.signal.aborted || (requestError instanceof Error && requestError.name === "AbortError");
      const message = readableRequestError(requestError, this.plugin.settings.aiApiKey.val);
      if (aborted) {
        this.status.val = "Response stopped";
      } else {
        this.error.val = message;
        this.status.val = "Try again after checking your connection";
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
            ? responseText || "Response stopped"
            : [responseText, message].filter(Boolean).join("\n\n"),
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
      nextMessages[nextMessages.length - 1] = { ...lastMessage, content: "Response stopped" };
      this.messages.val = nextMessages;
    }
  }

  private clearConversation(): void {
    this.stopGeneration();
    this.messages.val = [];
    this.error.val = "";
    this.status.val = "Ready";
  }

  private appendSelectedVerse(): void {
    const verse = this.plugin.app.verseState.val;
    const quotedVerse = `${verse.toString()} (${this.plugin.app.translationState.val}): "${this.plugin.app.translationManager.getVerseText(verse, this.plugin.app.translationState.val) ?? ""}"`;
    this.draft.val = this.draft.val ? `${this.draft.val}\n\n${quotedVerse}` : quotedVerse;
    this.focusInput();
  }

  private setPrompt(prompt: string): void {
    this.draft.val = prompt;
    this.focusInput();
  }

  private focusInput(): void {
    this.el.querySelector<HTMLElement>(".ai-chat-input .cm-content")?.focus();
  }

  private createComposerEditor(): HTMLElement {
    const editor = MarkdownEditor({
      content: this.draft,
      readOnly: this.isSending,
      extensions: [
        placeholder("Ask a question about Scripture"),
        EditorView.contentAttributes.of({ "aria-label": "Your Message" }),
        Prec.highest(keymap.of([{ key: "Shift-Enter", run: () => (void this.sendMessage(), true) }])),
      ],
    });
    editor.classList.add("ai-chat-input");
    return editor;
  }

  private scrollToBottom(): void {
    queueMicrotask(() => {
      if (!this.isCreated) return;
      const log = this.el.querySelector<HTMLElement>(".ai-chat-log");
      if (log) log.scrollTop = log.scrollHeight;
    });
  }
}
