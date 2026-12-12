// @touch-grass-bible-required-platform: electron
import { Plugin } from "@touch-grass-bible";

export const manifest = {
  id: "touch-grass-bible-mcp",
  name: "Model Context Protocol Connection",
  description:
    "Connect an AI assistant that supports Model Context Protocol (MCP) to Touch Grass Bible study tools; desktop app only",
  version: "1.0.0",
  requiredPlatform: "electron",
};

const MCP_COMMAND_ID = "touch-grass-bible-mcp-copy-connection";
const MCP_ICON = [["path", { d: "M4 7h16M4 12h16M4 17h16" }]];

export default class TouchGrassBibleMcpPlugin extends Plugin {
  async onload() {
    const platform = this.app.platformBridge;
    if (platform.target !== "electron" || !platform.mcpServer) {
      throw new Error("Touch Grass Bible MCP can only run in the Electron app.");
    }

    this.connection = await platform.mcpServer.start();
    const command = {
      id: MCP_COMMAND_ID,
      name: "Copy MCP Connection Details",
      description:
        "Copy the local address and private access code for an AI assistant that supports Model Context Protocol (MCP)",
      icon: MCP_ICON,
      callback: async () => {
        const configuration = JSON.stringify(
          {
            url: this.connection.endpoint,
            headers: { Authorization: `Bearer ${this.connection.token}` },
          },
          null,
          2,
        );
        try {
          await navigator.clipboard.writeText(configuration);
          this.app.console.log("MCP connection details copied to the clipboard.");
        } catch {
          window.prompt(
            "Paste these details into an AI assistant that supports Model Context Protocol (MCP). Keep the private access code secret",
            configuration,
          );
        }
      },
    };
    this.app.commandPalette.commands.add(command);
    this.registerUnload(() => this.app.commandPalette.commands.delete(MCP_COMMAND_ID));
    this.app.console.log(`Touch Grass Bible MCP is listening at ${this.connection.endpoint}`);
  }

  async onunload() {
    await this.app.platformBridge.mcpServer?.stop();
  }
}
