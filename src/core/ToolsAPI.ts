export type ToolArgumentSchema<TSchema = unknown> = {
  type?: "string" | "number" | "integer" | "boolean" | "array" | "object" | "null";
  description?: string;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  minimum?: number;
  maximum?: number;
  minItems?: number;
  maxItems?: number;
  trim?: boolean;
  properties?: {
    [K in keyof TSchema & string]?: ToolArgumentSchema<TSchema[K]>;
  };
  required?: (keyof TSchema & string)[];
  items?: ToolArgumentSchema<TSchema extends Array<infer TItem> ? TItem : unknown>;
  enum?: readonly TSchema[];
  default?: TSchema;
  additionalProperties?:
    boolean | ToolArgumentSchema<TSchema extends Record<string, unknown> ? TSchema[keyof TSchema] : unknown>;
  nullable?: boolean;
  oneOf?: ToolArgumentSchema<TSchema>[];
  anyOf?: ToolArgumentSchema<TSchema>[];
  allOf?: ToolArgumentSchema<TSchema>[];
};

export type ToolCallback<
  TArgs extends Record<string, unknown> = Record<string, unknown>,
  TResult = unknown,
> = (args: TArgs) => TResult | Promise<TResult>;

export type ToolDefinition<TArgs extends Record<string, unknown> = Record<string, unknown>> = {
  type?: "function";
  function: {
    name: string;
    description?: string;
    parameters?: ToolArgumentSchema<TArgs>;
  };
};

export type Tool<TArgs extends Record<string, unknown> = Record<string, unknown>, TResult = unknown> = {
  /** Plain-language title shown when reviewing or tracking an action. */
  displayName?: string;
  definition: ToolDefinition<TArgs>;
  getActivityText: (args: TArgs) => string;
  execute: ToolCallback<TArgs, TResult>;
};

export type ToolCallFunction = {
  name: string;
  arguments: string;
};

export type ToolCall = {
  index?: number;
  id?: string;
  type?: "function";
  function: {
    name?: string;
    arguments: string;
  };
};

export type ToolCallDelta = ToolCall;

export type ToolResult = {
  role: "tool";
  tool_call_id: string;
  name: string;
  content: string;
};

export type ToolEntry = Tool<Record<string, unknown>, unknown>;

export function getToolDisplayName(tool: ToolEntry): string {
  const singleLine = (value: string) =>
    value
      .replaceAll(String.fromCharCode(13), " ")
      .replaceAll(String.fromCharCode(10), " ")
      .replaceAll(String.fromCharCode(9), " ")
      .trim();
  const displayName = singleLine(tool.displayName ?? "");
  if (displayName) return displayName.slice(0, 100);
  const description = singleLine(tool.definition.function.description ?? "");
  return description ? description.slice(0, 100) : "Assistant action";
}

/**
 * Error indicating that a registered tool's arguments violate its declared schema.
 *
 * Validation errors include a JSON-style path to the failing value, such as
 * `$.query` or `$[0]`, so callers can report a useful message without executing
 * the tool callback.
 *
 * @see validateToolArguments
 * @see ToolsAPI.executeTool
 */
export class ToolArgumentValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ToolArgumentValidationError";
  }
}

type RuntimeToolArgumentSchema = {
  type?: ToolArgumentSchema["type"];
  description?: string;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  minimum?: number;
  maximum?: number;
  minItems?: number;
  maxItems?: number;
  trim?: boolean;
  properties?: Record<string, RuntimeToolArgumentSchema>;
  required?: string[];
  items?: RuntimeToolArgumentSchema;
  enum?: readonly unknown[];
  additionalProperties?: boolean | RuntimeToolArgumentSchema;
  nullable?: boolean;
  oneOf?: RuntimeToolArgumentSchema[];
  anyOf?: RuntimeToolArgumentSchema[];
  allOf?: RuntimeToolArgumentSchema[];
};

export function validateToolArguments(schema: unknown, value: unknown): void {
  if (isRecord(schema)) validateSchema(schema as RuntimeToolArgumentSchema, value, "$");
}

function validateSchema(schema: RuntimeToolArgumentSchema, value: unknown, path: string): void {
  const fail = (message: string): never => {
    throw new ToolArgumentValidationError(`${path} ${message}`);
  };

  if (value === null && schema.nullable) return;

  const typeMatches = (() => {
    switch (schema.type) {
      case "string":
        return typeof value === "string";
      case "number":
        return typeof value === "number" && Number.isFinite(value);
      case "integer":
        return typeof value === "number" && Number.isInteger(value);
      case "boolean":
        return typeof value === "boolean";
      case "array":
        return Array.isArray(value);
      case "object":
        return isRecord(value);
      case "null":
        return value === null;
      default:
        return true;
    }
  })();
  if (!typeMatches) fail(`must be ${schema.type}`);

  if (typeof value === "string") {
    const checkedValue = schema.trim ? value.trim() : value;
    if (schema.minLength !== undefined && checkedValue.length < schema.minLength) {
      fail(`must contain at least ${schema.minLength} characters`);
    }
    if (schema.maxLength !== undefined && checkedValue.length > schema.maxLength) {
      fail(`must contain at most ${schema.maxLength} characters`);
    }
    // eslint-disable-next-line security/detect-non-literal-regexp
    if (schema.pattern && !new RegExp(schema.pattern).test(checkedValue)) {
      fail("does not match the required format");
    }
  }

  if (typeof value === "number") {
    if (schema.minimum !== undefined && value < schema.minimum) {
      fail(`must be at least ${schema.minimum}`);
    }
    if (schema.maximum !== undefined && value > schema.maximum) {
      fail(`must be at most ${schema.maximum}`);
    }
  }

  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      fail(`must contain at least ${schema.minItems} items`);
    }
    if (schema.maxItems !== undefined && value.length > schema.maxItems) {
      fail(`must contain at most ${schema.maxItems} items`);
    }
  }

  if (schema.enum && !schema.enum.some(item => deepEqual(item, value))) {
    fail(`must be one of the allowed enum values`);
  }

  if (Array.isArray(value) && schema.items) {
    value.forEach((item, index) => validateSchema(schema.items!, item, `${path}[${index}]`));
  }

  if (isRecord(value)) {
    for (const key of schema.required ?? []) {
      if (!Object.prototype.hasOwnProperty.call(value, key)) {
        throw new ToolArgumentValidationError(`${path}.${key} is required`);
      }
    }

    const properties = schema.properties ?? {};
    for (const [key, propertySchema] of Object.entries(properties)) {
      if (Object.prototype.hasOwnProperty.call(value, key)) {
        validateSchema(propertySchema, value[key], `${path}.${key}`);
      }
    }

    for (const [key, propertyValue] of Object.entries(value)) {
      if (Object.prototype.hasOwnProperty.call(properties, key)) continue;
      if (schema.additionalProperties === false) {
        throw new ToolArgumentValidationError(`${path}.${key} is not allowed`);
      }
      if (schema.additionalProperties && typeof schema.additionalProperties === "object") {
        validateSchema(schema.additionalProperties, propertyValue, `${path}.${key}`);
      }
    }
  }

  for (const [keyword, branches] of [
    ["anyOf", schema.anyOf],
    ["oneOf", schema.oneOf],
  ] as const) {
    if (!branches) continue;
    const matching = branches.filter(branch => {
      try {
        validateSchema(branch, value, path);
        return true;
      } catch {
        return false;
      }
    }).length;
    if (keyword === "anyOf" && matching === 0) fail("does not match any allowed schema");
    if (keyword === "oneOf" && matching !== 1) fail("must match exactly one allowed schema");
  }

  for (const branch of schema.allOf ?? []) validateSchema(branch, value, path);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function deepEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((item, index) => deepEqual(item, right[index]));
  }
  if (isRecord(left) && isRecord(right)) {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    return (
      leftKeys.length === rightKeys.length &&
      leftKeys.every(
        key => Object.prototype.hasOwnProperty.call(right, key) && deepEqual(left[key], right[key]),
      )
    );
  }
  return false;
}

/**
 * Registry and guarded execution boundary for app- and plugin-provided tools.
 *
 * `ToolsAPI` enforces unique registered function names, exposes tool definitions
 * to consumers, maps tools to optional owner IDs, and validates arguments before
 * calling `execute`. A tool must still be registered at execution time; stale or
 * unknown calls are not run.
 *
 * @remarks
 * Owner IDs qualify identifiers returned by `getToolIdentifier()` but incoming
 * call parsing resolves by the registered function name. This registry does not
 * itself implement user approval or provider-specific policy; those decisions
 * belong to the caller. Unregister tools when their owning plugin unloads.
 *
 * @see ToolEntry
 * @see ToolArgumentValidationError
 * @see validateToolArguments
 */
export class ToolsAPI {
  tools = new Set<ToolEntry>();
  private readonly owners = new WeakMap<ToolEntry, string>();

  registerTool<TArgs extends Record<string, unknown>, TResult>(tool: Tool<TArgs, TResult>, ownerId?: string) {
    const existing = Array.from(this.tools).find(
      registered => registered.definition.function.name === tool.definition.function.name,
    );
    if (existing && existing !== tool) {
      throw new Error(`Tool "${tool.definition.function.name}" is already registered.`);
    }
    this.tools.add(tool as ToolEntry);
    if (ownerId) this.owners.set(tool as ToolEntry, ownerId);
  }

  unregisterTool(tool: ToolEntry) {
    this.tools.delete(tool);
    this.owners.delete(tool);
  }

  getToolIdentifier(tool: ToolEntry): string {
    const name = tool.definition.function.name;
    const ownerId = this.owners.get(tool);
    return ownerId ? `${ownerId}:${name}` : name;
  }

  getTools(): ToolEntry[] {
    return Array.from(this.tools);
  }

  getToolsForLLM(): ToolDefinition[] {
    return Array.from(this.tools).map(tool => tool.definition);
  }

  parseToolCall(toolCall: ToolCall): ToolEntry | undefined {
    const name = toolCall.function?.name;
    if (!name) return undefined;
    return Array.from(this.tools).find(tool => tool.definition.function.name === name);
  }

  executeTool<TArgs extends Record<string, unknown>, TResult>(
    tool: Tool<TArgs, TResult>,
    args: TArgs,
  ): Promise<TResult> {
    return Promise.resolve().then(() => {
      if (!this.tools.has(tool as ToolEntry)) {
        throw new Error(`Tool "${tool.definition.function.name}" is no longer registered.`);
      }
      if (!isRecord(args)) throw new ToolArgumentValidationError("$ must be an object");
      validateToolArguments(tool.definition.function.parameters, args);
      return tool.execute(args);
    });
  }

  parseAndExecuteTool(toolCall: ToolCall, args: Record<string, unknown>): Promise<unknown> | undefined {
    const tool = this.parseToolCall(toolCall);
    if (!tool) return undefined;
    return this.executeTool(tool, args);
  }
}
