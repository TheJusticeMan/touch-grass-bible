import { describe, expect, it, vi } from "vitest";
import { ToolsAPI, type Tool } from "./ToolsAPI";

describe("ToolsAPI", () => {
  it("validates arguments against the registered parameter schema before execution", async () => {
    const api = new ToolsAPI();
    const execute = vi.fn((args: { reference: string }) => args.reference);
    const tool: Tool<{ reference: string }, string> = {
      definition: {
        function: {
          name: "lookup_verse",
          parameters: {
            type: "object" as const,
            properties: { reference: { type: "string" as const } },
            required: ["reference"],
            additionalProperties: false,
          },
        },
      },
      getActivityText: args => `Reading ${args.reference}`,
      execute,
    };
    api.registerTool(tool);

    await expect(api.executeTool(tool, {} as { reference: string })).rejects.toThrow(/reference.*required/i);
    await expect(
      api.executeTool(tool, { reference: 123 } as unknown as { reference: string }),
    ).rejects.toThrow(/reference.*string/i);
    await expect(
      api.executeTool(tool, { reference: "John 3:16", extra: true } as unknown as { reference: string }),
    ).rejects.toThrow(/extra.*not allowed/i);
    expect(execute).not.toHaveBeenCalled();
    await expect(api.executeTool(tool, { reference: "John 3:16" })).resolves.toBe("John 3:16");
  });

  it("rejects duplicate registered names", () => {
    const api = new ToolsAPI();
    api.registerTool({
      definition: { function: { name: "same" } },
      getActivityText: () => "Running the first tool",
      execute: () => "first",
    });

    expect(() =>
      api.registerTool({
        definition: { function: { name: "same" } },
        getActivityText: () => "Running the second tool",
        execute: () => "second",
      }),
    ).toThrow(/already registered/i);
  });

  it("validates string, number, and array constraints", async () => {
    const api = new ToolsAPI();
    const tool: Tool<{ query: string; limit: number; codes: string[] }, string> = {
      definition: {
        function: {
          name: "constrained",
          parameters: {
            type: "object",
            properties: {
              query: { type: "string", trim: true, minLength: 1, maxLength: 20 },
              limit: { type: "integer", minimum: 1, maximum: 10 },
              codes: { type: "array", minItems: 2, maxItems: 3, items: { type: "string" } },
            },
            required: ["query", "limit", "codes"],
          },
        },
      },
      getActivityText: args => `Searching ${args.query}`,
      execute: () => "ok",
    };
    api.registerTool(tool);

    await expect(api.executeTool(tool, { query: "  ", limit: 1, codes: ["KJV", "WEB"] })).rejects.toThrow(
      /at least 1 characters/i,
    );
    await expect(api.executeTool(tool, { query: "John", limit: 11, codes: ["KJV", "WEB"] })).rejects.toThrow(
      /at most 10/i,
    );
    await expect(api.executeTool(tool, { query: "John", limit: 1, codes: ["KJV"] })).rejects.toThrow(
      /at least 2 items/i,
    );
  });

  it("names plugin tools by owner so trust grants cannot transfer to another plugin", async () => {
    const api = new ToolsAPI();
    const tool = {
      definition: { function: { name: "read" } },
      getActivityText: () => "Reading",
      execute: () => "ok",
    };
    api.registerTool(tool, "trusted-plugin");

    expect(api.getToolIdentifier(tool)).toBe("trusted-plugin:read");
    api.unregisterTool(tool);
    expect(api.getToolIdentifier(tool)).toBe("read");
    await expect(api.executeTool(tool, {})).rejects.toThrow(/no longer registered/i);
  });
});
