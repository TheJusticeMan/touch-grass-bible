const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const fsSync = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const localStudyToolsPath = path.join(__dirname, "core", "studyTools.mjs");
const sharedStudyToolsPath = fsSync.existsSync(localStudyToolsPath)
  ? localStudyToolsPath
  : path.join(__dirname, "..", "core", "studyTools.mjs");

const DEFAULT_PORT = 39271;
const HOST = "127.0.0.1";
const MAX_REQUEST_BYTES = 1024 * 1024;
const MAX_SESSIONS = 8;
const MCP_ROUTE = "/mcp";

function textResult(value) {
  return { content: [{ type: "text", text: JSON.stringify(value, null, 2) }] };
}

function errorResult(error) {
  return {
    isError: true,
    content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }],
  };
}

function localOrigin(origin) {
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    return parsed.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
  } catch {
    return false;
  }
}

function isAuthorized(request, token) {
  const supplied = Buffer.from(request.headers.authorization ?? "");
  const expected = Buffer.from(`Bearer ${token}`);
  return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
}

async function readRequestBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_REQUEST_BYTES) throw new Error("MCP request body is too large.");
    chunks.push(chunk);
  }
  if (size === 0) return undefined;
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function buildNaveNodes(topics) {
  const nodes = [];
  const visit = (topic, parentPath = [], parentId = null) => {
    const topicPath = [...parentPath, topic.title];
    const id = topicPath.join(" > ");
    const node = {
      id,
      title: topic.title,
      fullTitle: id,
      path: topicPath,
      depth: parentPath.length,
      parentId,
      childIds: [],
      verses: Array.isArray(topic.verses) ? [...topic.verses] : [],
      relatedTopics: Array.isArray(topic.relatedTopics) ? [...topic.relatedTopics] : [],
    };
    nodes.push(node);
    node.childIds = (Array.isArray(topic.subtopics) ? topic.subtopics : []).map(
      child => visit(child, topicPath, id).id,
    );
    return node;
  };
  (Array.isArray(topics) ? topics : []).forEach(topic => visit(topic));
  return nodes;
}

async function loadOrCreateToken(tokenPath) {
  await fs.mkdir(path.dirname(tokenPath), { recursive: true });
  try {
    const existing = (await fs.readFile(tokenPath, "utf8")).trim();
    if (/^[a-f0-9]{64}$/i.test(existing)) return existing;
    throw new Error(`Invalid MCP token file: ${tokenPath}`);
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }

  const token = crypto.randomBytes(32).toString("hex");
  try {
    await fs.writeFile(tokenPath, token, { encoding: "utf8", flag: "wx", mode: 0o600 });
    return token;
  } catch (error) {
    if (error?.code !== "EEXIST") throw error;
    const existing = (await fs.readFile(tokenPath, "utf8")).trim();
    if (!/^[a-f0-9]{64}$/i.test(existing)) throw new Error(`Invalid MCP token file: ${tokenPath}`);
    return existing;
  }
}

async function createToolRuntime(assetsDirectory, userDataDirectory, sessions) {
  const [{ McpServer }, { StreamableHTTPServerTransport }, { z }, studyTools] = await Promise.all([
    import("@modelcontextprotocol/sdk/server/mcp.js"),
    import("@modelcontextprotocol/sdk/server/streamableHttp.js"),
    import("zod"),
    import(pathToFileURL(sharedStudyToolsPath).href),
  ]);
  const {
    getNaveTopic,
    getPassageFromBible,
    rankCrossReferences,
    resolveAvailableTranslation,
    searchNaveTopics,
  } = studyTools;
  const token = await loadOrCreateToken(path.join(userDataDirectory, "mcp-server-token"));
  const metadataPath = path.join(assetsDirectory, "translations", "metadata.json");
  const metadata = JSON.parse(await fs.readFile(metadataPath, "utf8"));
  const [crossReferences, naveTopics] = await Promise.all([
    fs.readFile(path.join(assetsDirectory, "crossrefs.json"), "utf8").then(JSON.parse),
    fs.readFile(path.join(assetsDirectory, "parsed-nave.json"), "utf8").then(JSON.parse),
  ]);
  const naveNodes = buildNaveNodes(naveTopics);
  const translationCache = new Map();

  async function loadTranslation(code = "KJV") {
    const requested = String(code).trim().toUpperCase();
    const entry = Object.entries(metadata).find(
      ([key, info]) =>
        key.toUpperCase() === requested || String(info?.shortname ?? "").toUpperCase() === requested,
    );
    if (!entry) throw new Error(`Translation not found: ${code}`);
    const [filename, info] = entry;
    if (!translationCache.has(filename)) {
      const filePath = path.join(assetsDirectory, "translations", `${filename}.json`);
      translationCache.set(filename, JSON.parse(await fs.readFile(filePath, "utf8")));
    }
    return { code: filename, info, bible: translationCache.get(filename) };
  }

  function findBook(bible, requestedBook) {
    const normalized = String(requestedBook).trim().toLowerCase();
    const book = Object.keys(bible).find(candidate => candidate.toLowerCase() === normalized);
    if (!book) throw new Error(`Book not found: ${requestedBook}`);
    return book;
  }

  function registerTools(server) {
    const readOnly = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
    const runTool = async operation => {
      try {
        return textResult(await operation());
      } catch (error) {
        return errorResult(error);
      }
    };

    server.registerTool(
      "bible_list_translations",
      {
        description: "List Bible translations bundled with this local Touch Grass Bible installation.",
        inputSchema: {},
        annotations: readOnly,
      },
      () =>
        runTool(async () =>
          Object.entries(metadata).map(([code, info]) => ({
            code,
            shortname: info?.shortname ?? code,
            name: info?.name ?? code,
            lang: info?.lang ?? null,
            copyright: info?.copyright_statement ?? null,
          })),
        ),
    );

    server.registerTool(
      "bible_get_verse",
      {
        description: "Get one verse from a bundled translation. Book names are case-insensitive.",
        inputSchema: {
          book: z.string().min(1).max(80),
          chapter: z.number().int().positive(),
          verse: z.number().int().positive(),
          translation: z.string().min(1).max(40).optional(),
        },
        annotations: readOnly,
      },
      args =>
        runTool(async () => {
          const { code, bible } = await loadTranslation(args.translation);
          const book = findBook(bible, args.book);
          const text = bible[book]?.[args.chapter]?.[args.verse];
          if (typeof text !== "string") {
            throw new Error(`Verse not found: ${book} ${args.chapter}:${args.verse} (${code})`);
          }
          return {
            reference: `${book} ${args.chapter}:${args.verse}`,
            translation: code,
            text,
          };
        }),
    );

    server.registerTool(
      "bible_get_chapter",
      {
        description: "Get all available verses in a chapter from a bundled translation.",
        inputSchema: {
          book: z.string().min(1).max(80),
          chapter: z.number().int().positive(),
          translation: z.string().min(1).max(40).optional(),
        },
        annotations: readOnly,
      },
      args =>
        runTool(async () => {
          const { code, bible } = await loadTranslation(args.translation);
          const book = findBook(bible, args.book);
          const verses = bible[book]?.[args.chapter];
          if (!Array.isArray(verses)) {
            throw new Error(`Chapter not found: ${book} ${args.chapter} (${code})`);
          }
          return {
            reference: `${book} ${args.chapter}`,
            translation: code,
            verses: verses.flatMap((text, index) =>
              index > 0 && typeof text === "string" ? [{ verse: index, text }] : [],
            ),
          };
        }),
    );

    server.registerTool(
      "bible_get_passage",
      {
        description:
          "Get an exact verse range plus a separately labeled window of nearby verses from one bundled translation.",
        inputSchema: {
          book: z.string().min(1).max(80),
          chapter: z.number().int().positive(),
          startVerse: z.number().int().positive(),
          endVerse: z.number().int().positive().optional(),
          contextVerses: z.number().int().min(0).max(10).optional(),
          translation: z.string().min(1).max(40).optional(),
        },
        annotations: readOnly,
      },
      args =>
        runTool(async () => {
          const code = resolveAvailableTranslation(args.translation, "KJV", Object.keys(metadata));
          const { bible } = await loadTranslation(code);
          return getPassageFromBible(bible, args, code);
        }),
    );

    server.registerTool(
      "bible_compare_translations",
      {
        description: "Compare the same passage without blending wording from different translations.",
        inputSchema: {
          book: z.string().min(1).max(80),
          chapter: z.number().int().positive(),
          startVerse: z.number().int().positive(),
          endVerse: z.number().int().positive().optional(),
          contextVerses: z.number().int().min(0).max(10).optional(),
          translations: z.array(z.string().min(1).max(40)).min(2).max(5),
        },
        annotations: readOnly,
      },
      args =>
        runTool(async () => {
          const codes = args.translations.map(code =>
            resolveAvailableTranslation(code, "KJV", Object.keys(metadata)),
          );
          if (new Set(codes).size !== codes.length) {
            throw new Error("Choose each translation only once.");
          }
          const translations = await Promise.all(
            codes.map(async code => {
              const { bible } = await loadTranslation(code);
              return getPassageFromBible(bible, args, code);
            }),
          );
          return { reference: translations[0].reference, translations };
        }),
    );

    server.registerTool(
      "bible_get_cross_references",
      {
        description:
          "Return TSK+ cross-reference suggestions for an OSIS reference (for example, John.3.16); these are study leads, not proof of an explicit link.",
        inputSchema: {
          osis: z.string().regex(/^[A-Za-z0-9]+\.[1-9][0-9]*\.[1-9][0-9]*$/),
          limit: z.number().int().min(1).max(50).optional(),
        },
        annotations: readOnly,
      },
      args =>
        runTool(async () => ({
          source: "Treasury of Scripture Knowledge (TSK+)",
          osis: args.osis,
          references: rankCrossReferences(crossReferences, args.osis, args.limit ?? 20),
        })),
    );

    server.registerTool(
      "bible_search_topics",
      {
        description: "Search topic titles and related-topic labels in Nave's Topical Bible.",
        inputSchema: {
          query: z.string().trim().min(1).max(200),
          limit: z.number().int().min(1).max(50).optional(),
        },
        annotations: readOnly,
      },
      args =>
        runTool(async () => ({
          source: "Nave's Topical Bible",
          query: args.query.trim(),
          topics: searchNaveTopics(naveNodes, args.query, args.limit ?? 10).map(topic => ({
            id: topic.id,
            title: topic.title,
            path: topic.path,
            verseCount: topic.verses.length,
            relatedTopics: topic.relatedTopics,
          })),
        })),
    );

    server.registerTool(
      "bible_get_topic",
      {
        description: "Get one Nave's Topical Bible topic by its exact id from bible_search_topics.",
        inputSchema: { topicId: z.string().trim().min(1).max(300) },
        annotations: readOnly,
      },
      args =>
        runTool(async () => {
          const topic = getNaveTopic(naveNodes, args.topicId);
          if (!topic) throw new Error(`Nave topic not found: ${args.topicId}`);
          return {
            source: "Nave's Topical Bible",
            id: topic.id,
            title: topic.title,
            path: topic.path,
            depth: topic.depth,
            verses: topic.verses.slice(0, 100),
            relatedTopics: topic.relatedTopics,
            subtopics: topic.childIds
              .map(id => {
                const child = getNaveTopic(naveNodes, id);
                return child ? { id: child.id, title: child.title } : null;
              })
              .filter(Boolean),
          };
        }),
    );

    server.registerTool(
      "bible_search",
      {
        description: "Search bundled Bible text for a phrase and return up to 50 matching verses.",
        inputSchema: {
          query: z.string().trim().min(1).max(200),
          translation: z.string().min(1).max(40).optional(),
          limit: z.number().int().min(1).max(50).optional(),
        },
        annotations: readOnly,
      },
      args =>
        runTool(async () => {
          const { code, bible } = await loadTranslation(args.translation);
          const query = args.query.trim().toLowerCase();
          const limit = args.limit ?? 20;
          const matches = [];
          for (const [book, chapters] of Object.entries(bible)) {
            if (!Array.isArray(chapters)) continue;
            for (let chapter = 1; chapter < chapters.length; chapter += 1) {
              const verses = chapters[chapter];
              if (!Array.isArray(verses)) continue;
              for (let verse = 1; verse < verses.length; verse += 1) {
                const text = verses[verse];
                if (typeof text !== "string" || !text.toLowerCase().includes(query)) continue;
                matches.push({ book, chapter, verse, text });
                if (matches.length >= limit) {
                  return { translation: code, query: args.query.trim(), matches };
                }
              }
            }
          }
          return { translation: code, query: args.query.trim(), matches };
        }),
    );
  }

  async function createSession() {
    let session;
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => crypto.randomUUID(),
      onsessioninitialized: sessionId => sessions.set(sessionId, session),
      onsessionclosed: sessionId => {
        const closed = sessions.get(sessionId);
        sessions.delete(sessionId);
        if (closed) setImmediate(() => void closed.server.close().catch(() => {}));
      },
    });
    const server = new McpServer(
      { name: "touch-grass-bible", version: "1.0.0" },
      { capabilities: { tools: {} } },
    );
    registerTools(server);
    session = { server, transport };
    await server.connect(transport);
    return session;
  }

  return { token, createSession };
}

function createMcpServerController({ assetsDirectory, userDataDirectory, port = DEFAULT_PORT }) {
  let active = null;

  async function start() {
    if (active) return { ...active.connection };

    const sessions = new Map();
    const { token, createSession } = await createToolRuntime(assetsDirectory, userDataDirectory, sessions);
    const httpServer = http.createServer(async (request, response) => {
      if (request.url?.split("?", 1)[0] !== MCP_ROUTE) {
        response.writeHead(404).end("Not found");
        return;
      }

      const actualPort = httpServer.address()?.port;
      const allowedHost = `127.0.0.1:${actualPort}`;
      if (request.headers.host !== allowedHost || !localOrigin(request.headers.origin)) {
        response.writeHead(403).end("Forbidden");
        return;
      }

      if (request.headers.origin) {
        response.setHeader("Access-Control-Allow-Origin", request.headers.origin);
        response.setHeader("Vary", "Origin");
      }
      if (request.method === "OPTIONS") {
        response.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
        response.setHeader(
          "Access-Control-Allow-Headers",
          "Accept, Authorization, Content-Type, MCP-Protocol-Version, MCP-Session-Id, Last-Event-ID",
        );
        response.writeHead(204).end();
        return;
      }

      if (!isAuthorized(request, token)) {
        response.writeHead(401, { "WWW-Authenticate": "Bearer" }).end("Unauthorized");
        return;
      }

      if (!["GET", "POST", "DELETE"].includes(request.method ?? "")) {
        response.writeHead(405, { Allow: "GET, POST, DELETE, OPTIONS" }).end("Method not allowed");
        return;
      }

      try {
        const body = request.method === "POST" ? await readRequestBody(request) : undefined;
        const sessionId = request.headers["mcp-session-id"];
        let session = sessionId ? sessions.get(sessionId) : undefined;
        if (!session && request.method === "POST" && body?.method === "initialize") {
          if (sessions.size >= MAX_SESSIONS) {
            response.writeHead(429).end("Too many MCP sessions");
            return;
          }
          session = await createSession();
        }
        if (!session) {
          response
            .writeHead(sessionId ? 404 : 400)
            .end(sessionId ? "Session not found" : "MCP session is required");
          return;
        }
        await session.transport.handleRequest(request, response, body);
      } catch (error) {
        if (response.headersSent) {
          response.destroy(error instanceof Error ? error : undefined);
          return;
        }
        const statusCode = error instanceof SyntaxError ? 400 : 500;
        response.writeHead(statusCode, { "Content-Type": "text/plain; charset=utf-8" });
        response.end(error instanceof Error ? error.message : String(error));
      }
    });

    try {
      await new Promise((resolve, reject) => {
        httpServer.once("error", reject);
        httpServer.listen(port, HOST, () => {
          httpServer.off("error", reject);
          resolve();
        });
      });
    } catch (error) {
      throw error;
    }

    const address = httpServer.address();
    if (!address || typeof address === "string") {
      await new Promise(resolve => httpServer.close(resolve));
      throw new Error("Failed to determine the MCP server address.");
    }
    const connection = {
      endpoint: `http://${HOST}:${address.port}${MCP_ROUTE}`,
      token,
    };
    active = { connection, sessions, httpServer };
    return { ...connection };
  }

  async function stop() {
    if (!active) return;
    const current = active;
    active = null;
    const sessions = Array.from(current.sessions.values());
    current.sessions.clear();
    await Promise.all(sessions.map(session => session.server.close().catch(() => {})));
    if (current.httpServer.listening) {
      await new Promise(resolve => current.httpServer.close(resolve));
    }
  }

  function status() {
    return active ? { ...active.connection } : null;
  }

  return { start, stop, status };
}

module.exports = { createMcpServerController };
