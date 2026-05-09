"use strict";

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fsp = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");

const SERVER_PATH = path.join(__dirname, "..", "server.js");

let serverProc;
let baseUrl;
let vaultDir;

async function waitForServer(url, timeoutMs = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${url}/api/health`);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Server did not start within ${timeoutMs}ms`);
}

before(async () => {
  vaultDir = await fsp.mkdtemp(path.join(os.tmpdir(), "browsidian-test-"));
  const port = 35000 + Math.floor(Math.random() * 5000);
  baseUrl = `http://127.0.0.1:${port}`;
  serverProc = spawn(process.execPath, [SERVER_PATH, "--vault", vaultDir, "--port", String(port)], {
    stdio: ["ignore", "pipe", "pipe"]
  });
  serverProc.stderr.on("data", (chunk) => process.stderr.write(`[server] ${chunk}`));
  await waitForServer(baseUrl);
});

after(async () => {
  if (serverProc && !serverProc.killed) {
    serverProc.kill();
    await new Promise((resolve) => serverProc.once("exit", resolve));
  }
  if (vaultDir) await fsp.rm(vaultDir, { recursive: true, force: true });
});

async function pathExists(p) {
  try {
    await fsp.stat(p);
    return true;
  } catch {
    return false;
  }
}

async function putJson(url, payload) {
  return await fetch(url, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
}

async function postJson(url, payload) {
  return await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
}

test("/api/health returns ok", async () => {
  const r = await fetch(`${baseUrl}/api/health`);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true });
});

test("/api/config exposes vault basename and a semver-shaped version", async () => {
  const r = await fetch(`${baseUrl}/api/config`);
  assert.equal(r.status, 200);
  const data = await r.json();
  assert.equal(data.vault, path.basename(vaultDir));
  assert.match(data.version, /^\d+\.\d+\.\d+/);
});

test("/api/write creates a UTF-8 file", async () => {
  const r = await putJson(`${baseUrl}/api/write`, { path: "utf8.md", content: "# hello" });
  assert.equal(r.status, 200);
  const onDisk = await fsp.readFile(path.join(vaultDir, "utf8.md"), "utf8");
  assert.equal(onDisk, "# hello");
});

test("/api/write base64 stores binary byte-perfect", async () => {
  const original = Buffer.from(Array.from({ length: 256 }, (_, i) => i));
  const r = await putJson(`${baseUrl}/api/write`, {
    path: "binary.dat",
    content: original.toString("base64"),
    encoding: "base64"
  });
  assert.equal(r.status, 200);
  const onDisk = await fsp.readFile(path.join(vaultDir, "binary.dat"));
  assert.deepEqual(Array.from(onDisk), Array.from(original));
});

test("/api/write rejects path traversal", async () => {
  const r = await putJson(`${baseUrl}/api/write`, { path: "../escape.md", content: "x" });
  assert.equal(r.status, 400);
  assert.equal(await pathExists(path.join(path.dirname(vaultDir), "escape.md")), false);
});

test("/api/write rejects malformed payloads", async () => {
  const noPath = await putJson(`${baseUrl}/api/write`, { content: "x" });
  assert.equal(noPath.status, 400);
  const noContent = await putJson(`${baseUrl}/api/write`, { path: "x.md" });
  assert.equal(noContent.status, 400);
});

test("/api/read fetches a UTF-8 file", async () => {
  await fsp.writeFile(path.join(vaultDir, "read.md"), "abc", "utf8");
  const r = await fetch(`${baseUrl}/api/read?path=read.md`);
  assert.equal(r.status, 200);
  const data = await r.json();
  assert.equal(data.content, "abc");
});

test("/api/file streams raw bytes with the right Content-Type", async () => {
  const bytes = Buffer.from("\x89PNG\r\n\x1a\n");
  await fsp.writeFile(path.join(vaultDir, "img.png"), bytes);
  const r = await fetch(`${baseUrl}/api/file?path=img.png`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "image/png");
  const data = Buffer.from(await r.arrayBuffer());
  assert.deepEqual(Array.from(data), Array.from(bytes));
});

test("/api/file picks Content-Type for new image formats", async () => {
  await fsp.writeFile(path.join(vaultDir, "x.gif"), Buffer.from("GIF89a"));
  await fsp.writeFile(path.join(vaultDir, "x.webp"), Buffer.from("RIFF\0\0\0\0WEBP"));
  const gif = await fetch(`${baseUrl}/api/file?path=x.gif`);
  const webp = await fetch(`${baseUrl}/api/file?path=x.webp`);
  assert.equal(gif.headers.get("content-type"), "image/gif");
  assert.equal(webp.headers.get("content-type"), "image/webp");
});

test("/api/file blocks path traversal", async () => {
  const r = await fetch(`${baseUrl}/api/file?path=${encodeURIComponent("../escape.png")}`);
  assert.equal(r.status, 400);
});

test("/api/file 500s on a missing file", async () => {
  const r = await fetch(`${baseUrl}/api/file?path=does-not-exist.png`);
  assert.equal(r.status, 500);
});

test("base64 upload + /api/file roundtrip is byte-perfect", async () => {
  const random = Buffer.alloc(2048);
  for (let i = 0; i < random.length; i++) random[i] = (i * 17) & 0xff;
  const up = await putJson(`${baseUrl}/api/write`, {
    path: "roundtrip.bin",
    content: random.toString("base64"),
    encoding: "base64"
  });
  assert.equal(up.status, 200);
  const down = await fetch(`${baseUrl}/api/file?path=roundtrip.bin`);
  assert.equal(down.status, 200);
  const got = Buffer.from(await down.arrayBuffer());
  assert.deepEqual(Array.from(got), Array.from(random));
});

test("/api/list returns entries we wrote and skips hidden directories", async () => {
  await fsp.writeFile(path.join(vaultDir, "visible.md"), "x");
  await fsp.mkdir(path.join(vaultDir, ".obsidian"), { recursive: true });
  await fsp.mkdir(path.join(vaultDir, ".git"), { recursive: true });
  await fsp.mkdir(path.join(vaultDir, "node_modules"), { recursive: true });
  const r = await fetch(`${baseUrl}/api/list?dir=`);
  assert.equal(r.status, 200);
  const data = await r.json();
  const names = data.entries.map((e) => e.name);
  assert.ok(names.includes("visible.md"));
  for (const hidden of [".obsidian", ".git", "node_modules"]) {
    assert.ok(!names.includes(hidden), `${hidden} should be filtered`);
  }
});

test("/api/mkdir creates a nested directory", async () => {
  const r = await postJson(`${baseUrl}/api/mkdir`, { path: "a/b/c" });
  assert.equal(r.status, 200);
  const stat = await fsp.stat(path.join(vaultDir, "a", "b", "c"));
  assert.ok(stat.isDirectory());
});

test("/api/move renames within the vault", async () => {
  await fsp.writeFile(path.join(vaultDir, "from.md"), "x");
  const r = await postJson(`${baseUrl}/api/move`, { from: "from.md", to: "to.md" });
  assert.equal(r.status, 200);
  assert.equal(await pathExists(path.join(vaultDir, "from.md")), false);
  assert.equal(await pathExists(path.join(vaultDir, "to.md")), true);
});

test("/api/move blocks traversal in either argument", async () => {
  await fsp.writeFile(path.join(vaultDir, "src.md"), "x");
  const escapeFrom = await postJson(`${baseUrl}/api/move`, { from: "../src.md", to: "dst.md" });
  assert.equal(escapeFrom.status, 400);
  const escapeTo = await postJson(`${baseUrl}/api/move`, { from: "src.md", to: "../dst.md" });
  assert.equal(escapeTo.status, 400);
});

test("/api/move 409 when destination already exists", async () => {
  await fsp.writeFile(path.join(vaultDir, "mv-src.md"), "src");
  await fsp.writeFile(path.join(vaultDir, "mv-dst.md"), "dst");
  const r = await postJson(`${baseUrl}/api/move`, { from: "mv-src.md", to: "mv-dst.md" });
  assert.equal(r.status, 409);
  // Source untouched, dest still has original content
  assert.equal(await fsp.readFile(path.join(vaultDir, "mv-src.md"), "utf8"), "src");
  assert.equal(await fsp.readFile(path.join(vaultDir, "mv-dst.md"), "utf8"), "dst");
});

test("/api/read 400 on a directory path", async () => {
  await fsp.mkdir(path.join(vaultDir, "read-dir"), { recursive: true });
  const r = await fetch(`${baseUrl}/api/read?path=read-dir`);
  assert.equal(r.status, 400);
});

test("/api/file 400 on a directory path", async () => {
  await fsp.mkdir(path.join(vaultDir, "file-dir"), { recursive: true });
  const r = await fetch(`${baseUrl}/api/file?path=file-dir`);
  assert.equal(r.status, 400);
});

test("/api/write rejects payloads exceeding the 25 MB limit", async () => {
  // Just over 25 MB of base64. readBody rejects with statusCode 413 AND calls
  // req.destroy() — the socket close races the 413 response, so we accept
  // either the proper 413 or a fetch error (connection reset).
  const huge = "A".repeat(26 * 1024 * 1024);
  let outcome;
  try {
    const r = await putJson(`${baseUrl}/api/write`, {
      path: "huge.bin",
      content: huge,
      encoding: "base64"
    });
    outcome = { http: r.status };
  } catch (err) {
    outcome = { error: String(err && err.message ? err.message : err) };
  }
  if ("http" in outcome) {
    assert.equal(outcome.http, 413);
  } else {
    assert.match(outcome.error, /fetch failed|socket|reset|terminated/i);
  }
  // Important: the file must NOT have been written.
  assert.equal(await pathExists(path.join(vaultDir, "huge.bin")), false);
});

test("/api/list filters .DS_Store files (not just hidden directories)", async () => {
  await fsp.writeFile(path.join(vaultDir, ".DS_Store"), "x");
  await fsp.writeFile(path.join(vaultDir, "kept.md"), "x");
  const r = await fetch(`${baseUrl}/api/list?dir=`);
  const data = await r.json();
  const names = data.entries.map((e) => e.name);
  assert.ok(!names.includes(".DS_Store"));
  assert.ok(names.includes("kept.md"));
});

test("/api/delete removes a file", async () => {
  await fsp.writeFile(path.join(vaultDir, "doomed.md"), "x");
  const r = await postJson(`${baseUrl}/api/delete`, { path: "doomed.md" });
  assert.equal(r.status, 200);
  assert.equal(await pathExists(path.join(vaultDir, "doomed.md")), false);
});

test("unknown /api route returns 404", async () => {
  const r = await fetch(`${baseUrl}/api/nope`);
  assert.equal(r.status, 404);
});
