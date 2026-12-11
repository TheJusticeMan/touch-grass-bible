import liveServer from "live-server";
import { spawn } from "node:child_process";
import { accessSync, constants } from "node:fs";
import path from "node:path";

const host = process.env.HOST || "0.0.0.0";
const port = process.env.PORT ? Number(process.env.PORT) : 3000;
const root = path.resolve("dist");

function isExecutable(candidate) {
  try {
    accessSync(candidate, process.platform === "win32" ? constants.F_OK : constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function findExecutable(command) {
  if (command.includes(path.sep) || (path.sep === "\\" && command.includes("/"))) {
    const resolved = path.resolve(command);
    return isExecutable(resolved) ? resolved : null;
  }

  const extensions =
    process.platform === "win32" ? (process.env.PATHEXT || ".EXE;.CMD;.BAT").split(";") : [""];
  for (const directory of (process.env.PATH || "").split(path.delimiter)) {
    for (const extension of extensions) {
      const hasExtension = extension && command.toLowerCase().endsWith(extension.toLowerCase());
      const name = hasExtension ? command : `${command}${extension}`;
      const candidate = path.join(directory, name);
      if (isExecutable(candidate)) return candidate;
    }
  }
  return null;
}

function findChrome() {
  const explicit = process.env.CHROME_BIN?.trim();
  if (explicit) {
    const configured = findExecutable(explicit);
    if (configured) return configured;
    console.warn(`CHROME_BIN does not point to an executable: ${explicit}`);
  }

  if (process.platform === "darwin") {
    const macChrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    if (isExecutable(macChrome)) return macChrome;
  }
  if (process.platform === "win32") {
    for (const base of [
      process.env.PROGRAMFILES,
      process.env["PROGRAMFILES(X86)"],
      process.env.LOCALAPPDATA,
    ]) {
      if (!base) continue;
      const candidate = path.join(base, "Google", "Chrome", "Application", "chrome.exe");
      if (isExecutable(candidate)) return candidate;
    }
  }

  const commands =
    process.platform === "win32"
      ? ["chrome.exe"]
      : ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome"];
  for (const command of commands) {
    const candidate = findExecutable(command);
    if (candidate) return candidate;
  }
  return null;
}

if (!Number.isInteger(port) || port < 0 || port > 65535) {
  throw new Error(`Invalid PORT: ${process.env.PORT}`);
}

liveServer.start({ root, host, port, open: false });

const startupCheck = setInterval(() => {
  const server = liveServer.server;
  if (!server?.listening) return;
  clearInterval(startupCheck);

  const address = server.address();
  const browserHost = host === "0.0.0.0" || host === "::" ? "127.0.0.1" : host;
  const url = `http://${browserHost}:${address.port}/`;
  const chrome = findChrome();
  if (!chrome) {
    console.log(`Chrome executable not visible to this environment; open ${url} in Chrome.`);
    console.log("Set CHROME_BIN to a Chrome executable path to enable automatic launch.");
    return;
  }

  const browser = spawn(chrome, [url], {
    detached: process.platform !== "win32",
    stdio: "ignore",
  });
  browser.once("error", error => {
    console.warn(`Could not launch Chrome (${error.message}); open ${url} manually.`);
  });
  browser.unref();
  console.log(`Launching Chrome at ${url}`);
}, 25);
startupCheck.unref();
