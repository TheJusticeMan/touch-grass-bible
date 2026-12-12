import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createHash } from "node:crypto";
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createTranslationCatalog } from "../../scripts/data/translation-catalog.mjs";
import { buildElectronMcpToolsModule } from "../../scripts/electron/shared.mjs";
import { createMcpServerController } from "./mcp-server.js";

const activeControllers = [];
const temporaryDirectories = [];

afterEach(async () => {
  await Promise.all(activeControllers.splice(0).map(controller => controller.stop()));
  await Promise.all(
    temporaryDirectories.splice(0).map(directory => rm(directory, { recursive: true, force: true })),
  );
});

async function startTestServer() {
  const userDataDirectory = await mkdtemp(path.join(tmpdir(), "touch-grass-bible-mcp-"));
  temporaryDirectories.push(userDataDirectory);
  const assetsDirectory = path.join(userDataDirectory, "assets");
  await cp(path.join(process.cwd(), "data", "translations"), path.join(assetsDirectory, "translations"), {
    recursive: true,
  });
  const translationSource = path.join(process.cwd(), "data", "translations");
  const metadata = JSON.parse(await readFile(path.join(translationSource, "metadata.json"), "utf8"));
  const translationFiles = (await readdir(translationSource)).filter(
    file => file.endsWith(".json") && file !== "metadata.json",
  );
  const records = await Promise.all(
    translationFiles.map(async file => {
      const content = await readFile(path.join(translationSource, file));
      return {
        file,
        bytes: content.byteLength,
        sha256: createHash("sha256").update(content).digest("hex"),
      };
    }),
  );
  const catalog = createTranslationCatalog(metadata, records);
  await writeFile(
    path.join(assetsDirectory, "translations", "catalog.json"),
    JSON.stringify(catalog, null, 2),
  );
  await cp(
    path.join(process.cwd(), "data", "parsed-nave.json"),
    path.join(assetsDirectory, "parsed-nave.json"),
  );
  await writeFile(
    path.join(assetsDirectory, "crossrefs.json"),
    JSON.stringify({
      "John.3.16": [
        ["Rom.5.8", 10],
        ["1John.4.9", 5],
        ["John.3.16-John.3.17", 4],
      ],
    }),
  );
  const mcpToolsPath = path.join(userDataDirectory, "mcpTools.mjs");
  buildElectronMcpToolsModule(mcpToolsPath);
  const controller = createMcpServerController({
    assetsDirectory,
    userDataDirectory,
    port: 0,
    mcpToolsPath,
  });
  activeControllers.push(controller);
  return { controller, connection: await controller.start() };
}

describe("Electron MCP server", () => {
  it("serves Bible tools over authenticated Streamable HTTP", async () => {
    const { connection } = await startTestServer();
    const client = new Client({ name: "touch-grass-bible-test", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL(connection.endpoint), {
      requestInit: { headers: { Authorization: `Bearer ${connection.token}` } },
    });

    try {
      await client.connect(transport);
      const { tools } = await client.listTools();
      expect(tools.map(tool => tool.name)).toEqual([
        "bible_list_translations",
        "bible_get_verse",
        "bible_get_chapter",
        "bible_get_passage",
        "bible_compare_translations",
        "bible_get_cross_references",
        "bible_search_topics",
        "bible_get_topic",
        "bible_search",
      ]);

      const translationListResult = await client.callTool({
        name: "bible_list_translations",
        arguments: {},
      });
      const translationList = JSON.parse(translationListResult.content[0].text);
      expect(translationList.some(translation => translation.code === "KJV")).toBe(true);

      const verseResult = await client.callTool({
        name: "bible_get_verse",
        arguments: { book: "John", chapter: 3, verse: 16 },
      });
      const verse = JSON.parse(verseResult.content[0].text);
      expect(verse.reference).toBe("JOHN 3:16");
      expect(verse.text).toContain("For God so loved the world");

      const chapterResult = await client.callTool({
        name: "bible_get_chapter",
        arguments: { book: "John", chapter: 3 },
      });
      const chapter = JSON.parse(chapterResult.content[0].text);
      expect(chapter.verses).toContainEqual({ verse: 16, text: verse.text });

      const passageResult = await client.callTool({
        name: "bible_get_passage",
        arguments: { book: "John", chapter: 3, startVerse: 16, endVerse: 17, contextVerses: 1 },
      });
      const passage = JSON.parse(passageResult.content[0].text);
      expect(passage.reference).toBe("JOHN 3:16-17");
      expect(passage.passage[0].text).toBe(verse.text);
      expect(passage.contextBefore[0].reference).toBe("JOHN 3:15");

      const comparisonResult = await client.callTool({
        name: "bible_compare_translations",
        arguments: { book: "John", chapter: 3, startVerse: 16, translations: ["KJV", "WEB"] },
      });
      const comparison = JSON.parse(comparisonResult.content[0].text);
      expect(comparison.translations.map(item => item.translation)).toEqual(["KJV", "WEB"]);

      const crossReferencesResult = await client.callTool({
        name: "bible_get_cross_references",
        arguments: { osis: "John.3.16", limit: 5 },
      });
      const crossReferences = JSON.parse(crossReferencesResult.content[0].text);
      expect(crossReferences.source).toContain("Treasury of Scripture Knowledge");
      expect(crossReferences.references.length).toBeGreaterThan(0);
      expect(crossReferences.references.find(reference => reference.isRange)).toMatchObject({
        reference: "John 3:16–17",
        osis: "John.3.16-John.3.17",
        startOsis: "John.3.16",
        endOsis: "John.3.17",
        text: expect.stringContaining("For God so loved the world"),
      });

      const topicSearchResult = await client.callTool({
        name: "bible_search_topics",
        arguments: { query: "forgiveness", limit: 5 },
      });
      const topicSearch = JSON.parse(topicSearchResult.content[0].text);
      expect(topicSearch.topics.length).toBeGreaterThan(0);
      const topicResult = await client.callTool({
        name: "bible_get_topic",
        arguments: { topicId: topicSearch.topics[0].id },
      });
      expect(JSON.parse(topicResult.content[0].text).id).toBe(topicSearch.topics[0].id);

      const searchResult = await client.callTool({
        name: "bible_search",
        arguments: { query: "In the beginning", limit: 2 },
      });
      const search = JSON.parse(searchResult.content[0].text);
      expect(search.matches).toHaveLength(2);
      expect(search.matches[0]).toMatchObject({ book: "GENESIS", chapter: 1, verse: 1 });
    } finally {
      await client.close();
    }
  });

  it("requires the bearer token and keeps it stable across restarts", async () => {
    const { controller, connection } = await startTestServer();
    const response = await fetch(connection.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    expect(response.status).toBe(401);

    await controller.stop();
    const restarted = await controller.start();
    expect(restarted.token).toBe(connection.token);
    expect(restarted.endpoint).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/);
  });
});
