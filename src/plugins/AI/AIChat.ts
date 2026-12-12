import {
  getToolDisplayName,
  ToolCall,
  ToolCallDelta,
  ToolDefinition,
  ToolEntry,
  ToolResult,
  ToolsAPI,
  validateToolArguments,
} from "../../core/ToolsAPI";

export type ChatMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content?: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  name?: string;
};

export type ChatDelta = {
  content?: string | null;
  tool_calls?: ToolCallDelta[];
};

export type ChatResponse = {
  role: "assistant";
  content?: string | null;
  tool_calls?: ToolCall[];
};

export type ChatRequestOptions = {
  model: string;
  messages: ChatMessage[];
  max_completion_tokens?: number;
  stream?: boolean;
  tools?: ToolDefinition[];
  tool_choice?: "auto" | "none" | "required";
  /** Restricts this request to a named subset of registered tools. */
  allowedToolNames?: readonly string[];
  /** Reports a tool's user-facing activity label while it is being called. */
  onToolActivity?: (activityText: string, toolName: string, displayName: string) => void;
  signal?: AbortSignal;
};

export type StreamCallback = (delta: ChatDelta) => boolean | void;

export type RequestHandlerOptions = {
  endpoint?: string;
  apiKey?: string;
  fetch?: typeof globalThis.fetch;
  maxToolRounds?: number;
  /** Must approve each tool call unless its host explicitly trusts it. */
  authorizeToolCall?: (tool: ToolEntry, args: Record<string, unknown>) => boolean | Promise<boolean>;
};

type ChatCompletionPayload = {
  choices?: Array<{ message?: ChatResponse }>;
};

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function sanitizeChatErrorMessage(value: string, secrets: readonly string[] = []): string {
  let sanitized = value;
  for (const secret of secrets) {
    if (secret.length >= 6) sanitized = sanitized.split(secret).join("[redacted secret]");
  }
  return sanitized
    .replace(/\bBearer\s+[^\s,;]+/gi, "Bearer [redacted]")
    .replace(/\b(?:sk|rk|pk)-[A-Za-z0-9_-]{8,}\b/gi, "[redacted secret]")
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, "[redacted secret]")
    .replace(/([?&](?:api[_-]?key|token)=)[^&\s]*/gi, "$1[redacted]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 800);
}

function providerErrorMessage(payload: unknown): string | undefined {
  if (typeof payload === "string" && payload.trim()) return payload;
  if (!isObjectRecord(payload)) return undefined;

  const providerError = payload.error;
  if (typeof providerError === "string" && providerError.trim()) return providerError;
  if (isObjectRecord(providerError)) {
    const detail = [providerError.message, providerError.detail].find(
      (value): value is string => typeof value === "string" && value.trim().length > 0,
    );
    if (detail) return detail;
    const code = [providerError.code, providerError.type].find(
      (value): value is string => typeof value === "string" && value.trim().length > 0,
    );
    if (code) return `Provider error code: ${code}`;
  }
  return [payload.message, payload.detail].find(
    (value): value is string => typeof value === "string" && value.trim().length > 0,
  );
}

function shouldRetryWithReasoningEffortNone(status: number, detail: string, toolCount: number): boolean {
  return (
    status === 400 &&
    toolCount > 0 &&
    /function tools with reasoning_effort are not supported/i.test(detail) &&
    /set reasoning_effort to ['"]none['"]/i.test(detail)
  );
}

async function readProviderError(response: Response, apiKey: string): Promise<string> {
  const sanitize = (value: string): string => sanitizeChatErrorMessage(value, [apiKey]);
  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  let body: string;
  try {
    body = await response.text();
  } catch {
    return "The endpoint returned an error, but its response details could not be read.";
  }
  if (!body.trim()) return "";
  if (contentType.includes("text/html") || /^\s*</.test(body)) {
    return "The endpoint returned an HTML error page; verify the chat-completions URL.";
  }

  try {
    const detail = providerErrorMessage(JSON.parse(body) as unknown);
    if (detail) return sanitize(detail);
  } catch {
    if (contentType.includes("text/") || !contentType) return sanitize(body);
  }

  return `The endpoint returned an error payload without a readable message${contentType ? ` (${contentType})` : ""}.`;
}

/**
 * Sends OpenAI-compatible Chat Completions requests and completes local function calls.
 *
 * The handler is deliberately independent of the AI UI so another compatible endpoint can
 * reuse it by supplying a different endpoint and key.
 */
export class RequestHandler {
  endpoint: string;
  apiKey: string;
  private toolRoundLimit = 16;
  private readonly fetcher: typeof globalThis.fetch;
  private readonly authorizeToolCall?: RequestHandlerOptions["authorizeToolCall"];

  get maxToolRounds(): number {
    return this.toolRoundLimit;
  }

  set maxToolRounds(value: number) {
    if (value === 0 || value === Number.POSITIVE_INFINITY) {
      this.toolRoundLimit = Number.POSITIVE_INFINITY;
    } else if (Number.isFinite(value)) {
      this.toolRoundLimit = Math.max(1, Math.floor(value));
    } else {
      this.toolRoundLimit = 16;
    }
  }

  constructor(
    private readonly toolsAPI: ToolsAPI,
    options: RequestHandlerOptions = {},
  ) {
    this.endpoint = options.endpoint ?? "https://api.openai.com/v1/chat/completions";
    this.apiKey = options.apiKey ?? "";
    this.fetcher = (options.fetch ?? globalThis.fetch).bind(globalThis);
    this.maxToolRounds = options.maxToolRounds ?? 16;
    this.authorizeToolCall = options.authorizeToolCall;
  }

  get headers(): Record<string, string> {
    return {
      Authorization: `Bearer ${this.apiKey}`,
      "Content-Type": "application/json",
    };
  }

  /**
   * Sends one completion request. For streaming requests, provide a callback to receive
   * content and tool-call deltas; returning false stops reading the response stream.
   */
  async sendChatRequest(options: ChatRequestOptions, onDelta?: StreamCallback): Promise<ChatResponse> {
    if (!this.apiKey) throw new Error("API key is not set.");

    const shouldStream = options.stream === true && !!onDelta;
    const tools = this.toOpenAITools(options.tools ?? this.toolsAPI.getToolsForLLM());
    const requestBody = {
      model: options.model,
      messages: options.messages,
      max_completion_tokens: options.max_completion_tokens,
      tools,
      tool_choice: options.tool_choice,
      stream: shouldStream,
    };
    const send = (body: Record<string, unknown>): Promise<Response> =>
      this.fetcher(this.endpoint, {
        method: "POST",
        headers: this.headers,
        signal: options.signal,
        body: JSON.stringify(body),
      });

    let response = await send(requestBody);
    if (!response.ok) {
      const detail = await readProviderError(response, this.apiKey);
      if (shouldRetryWithReasoningEffortNone(response.status, detail, tools.length)) {
        response = await send({ ...requestBody, reasoning_effort: "none" });
        if (!response.ok) {
          const status = `Chat completion failed (${response.status}${response.statusText ? ` ${response.statusText}` : ""})`;
          const retryDetail = await readProviderError(response, this.apiKey);
          throw new Error(retryDetail ? `${status}: ${retryDetail}` : `${status}.`);
        }
      } else {
        const status = `Chat completion failed (${response.status}${response.statusText ? ` ${response.statusText}` : ""})`;
        throw new Error(detail ? `${status}: ${detail}` : `${status}.`);
      }
    }

    if (shouldStream) return RequestHandler.handleStreamingResponse(response, onDelta, [this.apiKey]);

    const payload = (await response.json()) as ChatCompletionPayload;
    const message = payload.choices?.[0]?.message;
    if (!message) throw new Error("Chat completion response did not contain a message.");
    return message;
  }

  /**
   * Continues completion requests until the model responds with text or the tool-round
   * limit is reached. The provided messages array is never mutated.
   */
  async request(options: ChatRequestOptions, onDelta?: StreamCallback): Promise<ChatResponse> {
    const messages = [...options.messages];
    const tools = (options.tools ?? this.toolsAPI.getToolsForLLM()).filter(tool =>
      options.allowedToolNames ? options.allowedToolNames.includes(tool.function.name) : true,
    );

    for (let round = 0; round <= this.maxToolRounds; round++) {
      const response = await this.sendChatRequest({ ...options, messages, tools }, onDelta);
      const toolCalls = response.tool_calls ?? [];
      if (toolCalls.length === 0) return response;
      if (round === this.maxToolRounds) {
        throw new Error(`Tool-call limit (${this.maxToolRounds}) reached without a final response.`);
      }

      messages.push({
        role: "assistant",
        content: response.content ?? null,
        tool_calls: toolCalls,
      });
      messages.push(
        ...(await this.executeToolCalls(toolCalls, options.allowedToolNames, options.onToolActivity)),
      );
    }

    throw new Error("Unable to complete chat request.");
  }

  static async handleStreamingResponse(
    response: Response,
    onDelta: StreamCallback,
    secrets: readonly string[] = [],
  ): Promise<ChatResponse> {
    if (!response.body) throw new Error("Streaming is not supported because the response body is empty.");

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const toolCalls: ToolCall[] = [];
    let buffer = "";
    let content = "";

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          const data = line.match(/^data:\s?(.*)$/)?.[1];
          if (!data) continue;
          if (data === "[DONE]") return RequestHandler.completedStream(content, toolCalls);

          let payload: unknown;
          try {
            payload = JSON.parse(data) as unknown;
          } catch {
            continue;
          }

          const providerError = providerErrorMessage(payload);
          if (providerError) {
            throw new Error(
              `Chat completion stream failed: ${sanitizeChatErrorMessage(providerError, secrets)}`,
            );
          }
          if (!isObjectRecord(payload)) continue;
          const delta = (payload as { choices?: Array<{ delta?: ChatDelta }> }).choices?.[0]?.delta;
          if (!delta) continue;

          if (delta.content) content += delta.content;
          RequestHandler.mergeToolCallDeltas(toolCalls, delta.tool_calls);
          if (onDelta(delta) === false) {
            await reader.cancel();
            return RequestHandler.completedStream(content, toolCalls);
          }
        }
      }
    } finally {
      reader.releaseLock();
    }

    return RequestHandler.completedStream(content, toolCalls);
  }

  private async executeToolCalls(
    toolCalls: ToolCall[],
    allowedToolNames?: readonly string[],
    onToolActivity?: ChatRequestOptions["onToolActivity"],
  ): Promise<ToolResult[]> {
    const results: ToolResult[] = [];
    // Run sequentially so interactive approval prompts never overlap.
    for (const toolCall of toolCalls) {
      results.push(await this.executeToolCall(toolCall, allowedToolNames, onToolActivity));
    }
    return results;
  }

  private async executeToolCall(
    toolCall: ToolCall,
    allowedToolNames?: readonly string[],
    onToolActivity?: ChatRequestOptions["onToolActivity"],
  ): Promise<ToolResult> {
    const toolCallId = toolCall.id;
    const name = toolCall.function?.name;
    if (!toolCallId || !name) {
      return this.toolResult(toolCallId ?? "unknown", name ?? "unknown", {
        error: "The model returned a tool call without an id or name.",
      });
    }

    let args: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(toolCall.function.arguments || "{}");
      if (!RequestHandler.isRecord(parsed)) throw new Error("Tool arguments must be a JSON object.");
      args = parsed;
    } catch (error) {
      return this.toolResult(toolCallId, name, {
        error: `Invalid tool arguments: ${error instanceof Error ? error.message : String(error)}`,
      });
    }

    try {
      const tool = this.toolsAPI.parseToolCall(toolCall);
      if (!tool) return this.toolResult(toolCallId, name, { error: `Unknown tool: ${name}` });
      if (allowedToolNames && !allowedToolNames.includes(name)) {
        return this.toolResult(toolCallId, name, {
          error: `Tool is not in this request's allowlist: ${name}`,
        });
      }
      validateToolArguments(tool.definition.function.parameters, args);
      const activityText = tool.getActivityText(args).trim().replace(/\s+/g, " ").slice(0, 160);
      if (activityText) onToolActivity?.(activityText, name, getToolDisplayName(tool));
      if (!this.authorizeToolCall) {
        return this.toolResult(toolCallId, name, {
          error: `Tool execution blocked: no authorization callback is configured for ${name}.`,
        });
      }
      if (!(await this.authorizeToolCall(tool, args))) {
        return this.toolResult(toolCallId, name, { error: `Tool call was not authorized: ${name}` });
      }
      const result = await this.toolsAPI.executeTool(tool, args);
      return this.toolResult(toolCallId, name, { result: result ?? null });
    } catch (error) {
      return this.toolResult(toolCallId, name, {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private toOpenAITools(tools: ToolDefinition[]): ToolDefinition[] {
    return tools.map(tool => ({ ...tool, type: "function" }));
  }

  private toolResult(toolCallId: string, name: string, content: unknown): ToolResult {
    return {
      role: "tool",
      tool_call_id: toolCallId,
      name,
      content: JSON.stringify(content),
    };
  }

  private static completedStream(content: string, toolCalls: ToolCall[]): ChatResponse {
    return toolCalls.length > 0
      ? { role: "assistant", content: content || null, tool_calls: toolCalls }
      : { role: "assistant", content };
  }

  private static mergeToolCallDeltas(toolCalls: ToolCall[], deltas?: ToolCallDelta[]): void {
    for (const delta of deltas ?? []) {
      const index = delta.index;
      if (index === undefined) continue;
      const existing = toolCalls[index] ?? {
        id: "",
        type: "function",
        function: { name: "", arguments: "" },
      };
      existing.id = delta.id ?? existing.id;
      existing.type = delta.type ?? existing.type;
      existing.function.name = delta.function.name ?? existing.function.name;
      existing.function.arguments += delta.function.arguments ?? "";
      toolCalls[index] = existing;
    }
  }

  private static isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }
}
