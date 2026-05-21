const http = require("http");
const fs = require("fs");
const path = require("path");
const { exec } = require("child_process");

const host = "127.0.0.1";
const port = 5173;
const root = path.join(__dirname, "dist");
const indexFile = path.join(root, "index.html");
const logFile = path.join(__dirname, "local-server.log");
const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".webp": "image/webp",
};

function safeResolve(urlPath) {
  const cleanPath = decodeURIComponent(urlPath.split("?")[0]).replace(/^\/+/, "");
  const target = path.normalize(path.join(root, cleanPath));
  if (!target.startsWith(root)) {
    return null;
  }
  return target;
}

function sendFile(res, filePath) {
  fs.readFile(filePath, (error, content) => {
    if (error) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }

    const contentType = mimeTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": contentType });
    res.end(content);
  });
}

const server = http.createServer((req, res) => {
  const target = safeResolve(req.url || "/");
  if (!target) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Forbidden");
    return;
  }

  fs.stat(target, (error, stat) => {
    if (!error && stat.isFile()) {
      sendFile(res, target);
      return;
    }

    sendFile(res, indexFile);
  });
});

function log(message) {
  const line = `[${new Date().toISOString()}] ${message}\n`;
  fs.appendFileSync(logFile, line);
  console.log(message);
}

process.on("uncaughtException", (error) => {
  log(`Uncaught exception: ${error.stack || error.message}`);
  process.exit(1);
});

process.on("unhandledRejection", (error) => {
  log(`Unhandled rejection: ${error && error.stack ? error.stack : error}`);
  process.exit(1);
});

server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    log(`Port ${port} is already in use. Opening the existing page.`);
    exec(`start "" "http://${host}:${port}/"`);
    return;
  }

  log(`Server error: ${error.stack || error.message}`);
  process.exit(1);
});

server.listen(port, host, () => {
  const url = `http://${host}:${port}/`;
  log(`Mind Map Workbench is running at ${url}`);
  exec(`start "" "${url}"`);
});
