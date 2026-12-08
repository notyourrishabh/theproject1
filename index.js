"use strict";

const fs = require("fs");
const http = require("http");
const path = require("path");

const {
  DEFAULT_OUTPUT_FILE_NAME,
  ROLE_PRESETS,
  browseDirectory,
  buildOrganizedIndex,
  getQuickLocations,
  loadSettings,
  normalizeTiers,
  organizeAddedDocuments,
  saveSettings,
} = require("./organizer");

const APP_DIR = __dirname;
const FRONTEND_DIR = path.join(APP_DIR, "frontend");
const DEFAULT_PORT = 3000;
const MAX_BODY_BYTES = 15 * 1024 * 1024;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

/**
 * Serves a static file safely from the frontend directory with no-cache headers
 * so edits in frontend/ appear immediately on browser refresh.
 * @param {http.ServerResponse} res
 * @param {string} pathname
 * @returns {boolean}
 */
function serveFrontendAsset(res, pathname) {
  const relativePath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const resolvedPath = path.resolve(FRONTEND_DIR, relativePath);
  if (!resolvedPath.startsWith(`${FRONTEND_DIR}${path.sep}`)) {
    return false;
  }

  let stats;
  try {
    stats = fs.statSync(resolvedPath);
  } catch {
    return false;
  }

  if (!stats.isFile()) {
    return false;
  }

  const ext = path.extname(resolvedPath).toLowerCase();
  const contentType = MIME_TYPES[ext] || "application/octet-stream";
  const content = fs.readFileSync(resolvedPath);

  res.writeHead(200, {
    "Content-Type": contentType,
    "Cache-Control": "no-store",
  });
  res.end(content);
  return true;
}

/**
 * Sends a JSON HTTP response with proper status code and content type.
 * @param {http.ServerResponse} res
 * @param {number} statusCode
 * @param {object} payload
 */
function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

/**
 * Reads and parses a JSON request body safely with a size limit.
 * @param {http.IncomingMessage} req
 * @returns {Promise<object>}
 */
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;

    req.on("data", (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        req.destroy();
        reject(new Error("Request body too large."));
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new Error("Invalid JSON request body."));
      }
    });

    req.on("error", (err) => reject(err));
  });
}

/**
 * Handles all local API and UI requests.
 * @param {http.IncomingMessage} req
 * @param {http.ServerResponse} res
 * @param {string} defaultDir
 */
async function handleRequest(req, res, defaultDir) {
  const url = new URL(req.url || "/", "http://127.0.0.1");
  const pathname = url.pathname;

  try {
    if (req.method === "GET" && !pathname.startsWith("/api/")) {
      if (serveFrontendAsset(res, pathname)) {
        return;
      }
    }

    if (req.method === "GET" && pathname === "/api/init") {
      sendJson(res, 200, {
        defaultDir,
        presets: ROLE_PRESETS,
        quickLocations: getQuickLocations(defaultDir),
        savedSettings: loadSettings(APP_DIR),
      });
      return;
    }

    if (req.method === "GET" && pathname === "/api/browse") {
      const requestedDir = url.searchParams.get("dir") || defaultDir;
      sendJson(res, 200, browseDirectory(requestedDir));
      return;
    }

    if (req.method === "POST" && pathname === "/api/scan") {
      const body = await readJsonBody(req);
      const indexData = buildOrganizedIndex(body.targetDir || defaultDir, {
        role: body.role,
        tiers: body.useCustomTiers ? body.tiers : undefined,
        recursive: body.recursive,
        overrides: body.overrides,
        excludedPaths: body.excludedPaths,
      });
      sendJson(res, 200, indexData);
      return;
    }

    if (req.method === "POST" && pathname === "/api/analyze-files") {
      const body = await readJsonBody(req);
      const indexData = organizeAddedDocuments(body.files, {
        role: body.role,
        tiers: body.useCustomTiers ? body.tiers : undefined,
        overrides: body.overrides,
        excludedPaths: body.excludedPaths,
        label: body.label || "Added Documents",
      });
      sendJson(res, 200, indexData);
      return;
    }

    if (req.method === "POST" && pathname === "/api/settings") {
      const body = await readJsonBody(req);
      const existing = loadSettings(APP_DIR);
      const role = typeof body.role === "string" && body.role.trim()
        ? body.role.trim()
        : (existing.role || "auto");
      const settingsPath = saveSettings(APP_DIR, {
        ...existing,
        role,
        tiers: normalizeTiers(body.tiers),
        overrides: body.overrides && typeof body.overrides === "object" ? body.overrides : {},
        excludedPaths: Array.isArray(body.excludedPaths) ? body.excludedPaths : [],
      });
      sendJson(res, 200, { settingsPath });
      return;
    }

    if (req.method === "POST" && pathname === "/api/save-index") {
      const body = await readJsonBody(req);
      const requestedDir = body.targetDir && body.targetDir !== "Added Documents"
        ? body.targetDir
        : defaultDir;
      const resolvedDir = path.resolve(requestedDir);
      if (!fs.statSync(resolvedDir).isDirectory()) {
        throw new Error(`Target is not a directory: ${resolvedDir}`);
      }
      if (!body.indexData || typeof body.indexData !== "object") {
        throw new Error("Missing indexData payload.");
      }

      const outputPath = path.join(resolvedDir, DEFAULT_OUTPUT_FILE_NAME);
      fs.writeFileSync(outputPath, `${JSON.stringify(body.indexData, null, 2)}\n`, "utf8");
      sendJson(res, 200, { outputPath });
      return;
    }

    sendJson(res, 404, { error: "Route not found." });
  } catch (error) {
    sendJson(res, 400, { error: error.message });
  }
}

/**
 * Starts the local web interface server, incrementing the port if busy.
 * @param {string} defaultDir
 * @param {number} port
 */
function startServer(defaultDir, port) {
  const server = http.createServer((req, res) => {
    handleRequest(req, res, defaultDir);
  });

  server.on("error", (err) => {
    if (err.code === "EADDRINUSE" && port < DEFAULT_PORT + 20) {
      startServer(defaultDir, port + 1);
      return;
    }
    console.error(`Failed to start server: ${err.message}`);
    process.exitCode = 1;
  });

  server.listen(port, "127.0.0.1", () => {
    console.log(`Smart Document & File Organizer is running.`);
    console.log(`Open this link in your browser: http://127.0.0.1:${port}`);
    console.log(`Read-only guarantee: original files and folders are never modified.`);
  });
}

/**
 * Runs headless CLI mode when `--cli` is passed.
 * @param {string} targetDir
 */
function runCli(targetDir) {
  const settings = loadSettings(APP_DIR);
  const organizedIndex = buildOrganizedIndex(targetDir, settings);
  const outputPath = path.join(targetDir, DEFAULT_OUTPUT_FILE_NAME);
  fs.writeFileSync(outputPath, `${JSON.stringify(organizedIndex, null, 2)}\n`, "utf8");
  console.log(
    `Organized ${organizedIndex.totalItems} item(s) into ${outputPath} without modifying source files.`
  );
}

function main() {
  const targetDir = process.cwd();
  if (process.argv.includes("--cli")) {
    try {
      runCli(targetDir);
    } catch (error) {
      console.error(`Failed to organize directory: ${error.message}`);
      process.exitCode = 1;
    }
    return;
  }

  startServer(targetDir, DEFAULT_PORT);
}

main();
