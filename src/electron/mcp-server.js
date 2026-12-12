const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const fsSync = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const localMcpToolsPath = path.join(__dirname, "plugins", "mcpTools.mjs");
const sharedMcpToolsPath = fsSync.existsSync(localMcpToolsPath)
  ? localMcpToolsPath
  : path.join(__dirname, "..", "..", "dist", "plugins", "mcpTools.mjs");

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
    if (!/^[a-f0-9]{64}$/i.test(existing)) {
      throw new Error(`Invalid MCP token file: ${tokenPath}`, { cause: error });
    }
    return existing;
  }
}

function toZodSchema(schema, z) {
  let result;
  switch (schema?.type) {
    case "string":
      result = z.string();
      if (schema.trim) result = result.trim();
      if (schema.minLength !== undefined) result = result.min(schema.minLength);
      if (schema.maxLength !== undefined) result = result.max(schema.maxLength);
      if (schema.pattern) result = result.regex(new RegExp(schema.pattern));
      break;
    case "integer":
      result = z.number().int();
      if (schema.minimum !== undefined) result = result.min(schema.minimum);
      if (schema.maximum !== undefined) result = result.max(schema.maximum);
      break;
    case "number":
      result = z.number();
      if (schema.minimum !== undefined) result = result.min(schema.minimum);
      if (schema.maximum !== undefined) result = result.max(schema.maximum);
      break;
    case "boolean":
      result = z.boolean();
      break;
    case "array":
      result = z.array(schema.items ? toZodSchema(schema.items, z) : z.unknown());
      if (schema.minItems !== undefined) result = result.min(schema.minItems);
      if (schema.maxItems !== undefined) result = result.max(schema.maxItems);
      break;
    case "object":
      result = z.object(toZodShape(schema, z));
      break;
    case "null":
      result = z.null();
      break;
    default:
      result = z.unknown();
  }

  if (schema?.enum) result = z.enum(schema.enum);
  if (schema?.nullable) result = result.nullable();
  if (schema?.description) result = result.describe(schema.description);
  return result;
}

function toZodShape(schema, z) {
  const properties = schema?.properties ?? {};
  const required = new Set(schema?.required ?? []);
  return Object.fromEntries(
    Object.entries(properties).map(([name, propertySchema]) => {
      const parsed = toZodSchema(propertySchema, z);
      return [name, required.has(name) ? parsed : parsed.optional()];
    }),
  );
}

function registerTools(server, tools, z) {
  const readOnly = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
  for (const tool of tools) {
    const definition = tool.definition.function;
    server.registerTool(
      definition.name,
      {
        description: definition.description,
        inputSchema: toZodShape(definition.parameters, z),
        annotations: readOnly,
      },
      args =>
        Promise.resolve()
          .then(() => tool.execute(args))
          .then(textResult)
          .catch(errorResult),
    );
  }
}

async function createToolRuntime(assetsDirectory, userDataDirectory, sessions, mcpToolsPath) {
  const [
    { McpServer },
    { StreamableHTTPServerTransport },
    { z },
    { createMcpToolSet, createBibleRuntime, parseTranslationCatalog },
  ] = await Promise.all([
    import("@modelcontextprotocol/sdk/server/mcp.js"),
    import("@modelcontextprotocol/sdk/server/streamableHttp.js"),
    import("zod"),
    import(pathToFileURL(mcpToolsPath).href),
  ]);
  const token = await loadOrCreateToken(path.join(userDataDirectory, "mcp-server-token"));
  const [crossReferences, naveTopics] = await Promise.all([
    fs.readFile(path.join(assetsDirectory, "crossrefs.json"), "utf8").then(JSON.parse),
    fs.readFile(path.join(assetsDirectory, "parsed-nave.json"), "utf8").then(JSON.parse),
  ]);
  const translationCatalogPath = path.join(assetsDirectory, "translations", "catalog.json");
  const translationCatalog = parseTranslationCatalog(
    JSON.parse(await fs.readFile(translationCatalogPath, "utf8")),
  );
  const translationCache = new Map();

  async function loadTranslation(code = translationCatalog.defaultTranslation) {
    const requested = String(code).trim().toUpperCase();
    const entry = translationCatalog.translations.find(
      candidate => candidate.id === requested || candidate.shortName.toUpperCase() === requested,
    );
    if (!entry) throw new Error(`Translation not found: ${code}`);
    if (!translationCache.has(entry.id)) {
      const filePath = path.join(assetsDirectory, "translations", entry.asset.path);
      translationCache.set(
        entry.id,
        createBibleRuntime(entry.id, JSON.parse(await fs.readFile(filePath, "utf8"))),
      );
    }
    return { code: entry.id, info: entry, bible: translationCache.get(entry.id) };
  }

  const translationContext = {
    availableTranslations: () => translationCatalog.translations.map(entry => entry.id),
    defaultTranslation: () => translationCatalog.defaultTranslation,
    async loadTranslation(code) {
      const loaded = await loadTranslation(code);
      return { code: loaded.code, bible: loaded.bible };
    },
    listTranslations: () =>
      translationCatalog.translations.map(entry => ({
        code: entry.id,
        shortname: entry.shortName,
        name: entry.name,
        lang: entry.language,
        copyright: entry.rights.statement,
      })),
  };
  const tools = createMcpToolSet({ translations: translationContext, crossReferences, naveTopics });

  async function createSession() {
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
    registerTools(server, tools, z);
    const session = { server, transport };
    await server.connect(transport);
    return session;
  }

  return { token, createSession };
}

function createMcpServerController({
  assetsDirectory,
  userDataDirectory,
  port = DEFAULT_PORT,
  mcpToolsPath = sharedMcpToolsPath,
}) {
  let active = null;

  async function start() {
    if (active) return { ...active.connection };

    const sessions = new Map();
    const { token, createSession } = await createToolRuntime(
      assetsDirectory,
      userDataDirectory,
      sessions,
      mcpToolsPath,
    );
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

    await new Promise((resolve, reject) => {
      httpServer.once("error", reject);
      httpServer.listen(port, HOST, () => {
        httpServer.off("error", reject);
        resolve();
      });
    });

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
