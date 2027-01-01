"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// scripts/test-optimization.ts
var import_strict = __toESM(require("node:assert/strict"), 1);
var import_node_crypto3 = require("node:crypto");
var import_promises5 = require("node:fs/promises");
var import_node_os = require("node:os");
var import_node_path3 = require("node:path");
var import_promises6 = require("node:timers/promises");
var import_node_test = require("node:test");

// src/tools.ts
var import_node_child_process = require("node:child_process");
var import_node_crypto = require("node:crypto");
var import_node_fs = require("node:fs");

// src/youtube.ts
function videoId(input) {
  try {
    const url = new URL(input);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.port) return null;
    const id = url.hostname === "youtu.be" ? url.pathname.match(/^\/([^/]+)\/?$/)?.[1] : ["youtube.com", "www.youtube.com", "m.youtube.com"].includes(url.hostname) ? url.pathname === "/watch" ? url.searchParams.get("v") : url.pathname.match(/^\/shorts\/([^/]+)\/?$/)?.[1] : null;
    return id && /^[\w-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

// src/tools.ts
var Failure = class extends Error {
  constructor(message, detail) {
    super(message);
    this.detail = detail;
  }
  detail;
};
function clean(value) {
  return value.replace(/https?:\/\/\S+/gi, "[URL]").replace(/[A-Z]:[\\/][^\r\n]*/gi, "[\uD30C\uC77C \uACBD\uB85C]").trim().slice(-1800);
}
function run(exe, args, signal, onLine, cwd) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = (0, import_node_child_process.spawn)(exe, args, { windowsHide: true, cwd, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let pending = "";
    const stop = () => {
      if (!child.pid) return;
      const killer = (0, import_node_child_process.spawn)("taskkill.exe", ["/pid", String(child.pid), "/t", "/f"], { windowsHide: true, stdio: "ignore" });
      killer.on("error", () => child.kill());
      killer.on("close", (code) => {
        if (code && child.exitCode === null) child.kill();
      });
    };
    signal.addEventListener("abort", stop, { once: true });
    child.stdout.setEncoding("utf8").on("data", (chunk) => {
      if (!onLine) {
        if (stdout.length + chunk.length > 8e6) {
          stop();
          return;
        }
        stdout += chunk;
        return;
      }
      pending += chunk;
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() ?? "";
      if (pending.length > 65536) pending = "";
      lines.forEach(onLine);
    });
    child.stderr.setEncoding("utf8").on("data", (chunk) => {
      stderr = (stderr + chunk).slice(-6e3);
    });
    child.once("error", () => reject(new Failure("\uC2E4\uD589 \uB3C4\uAD6C\uB97C \uC5F4 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.")));
    child.once("close", (code) => {
      signal.removeEventListener("abort", stop);
      if (signal.aborted) reject(signal.reason);
      else if (code === 0) resolve(stdout);
      else reject(new Failure("\uBBF8\uB514\uC5B4 \uB3C4\uAD6C\uAC00 \uC791\uC5C5\uC744 \uC644\uB8CC\uD558\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4.", clean(stderr) || "\uC885\uB8CC \uCF54\uB4DC " + code));
    });
  });
}
function canonical(url) {
  const id = videoId(url);
  if (!id) throw new Failure("\uC9C0\uC6D0\uB418\uB294 \uB2E8\uC77C YouTube \uC601\uC0C1 \uB9C1\uD06C\uB97C \uC785\uB825\uD558\uC138\uC694.");
  return { id, url: "https://www.youtube.com/watch?v=" + id };
}
function compareVersions(a, b) {
  const left = a.split(".").map(Number), right = b.split(".").map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference) return difference;
  }
  return 0;
}
async function digest(file, signal) {
  const hash = (0, import_node_crypto.createHash)("sha256");
  for await (const chunk of (0, import_node_fs.createReadStream)(file, { signal })) hash.update(chunk);
  return hash.digest("hex");
}

// src/analysis-cache.ts
var AnalysisCache = class {
  constructor(analyze, now = () => performance.now()) {
    this.analyze = analyze;
    this.now = now;
  }
  analyze;
  now;
  entries = /* @__PURE__ */ new Map();
  version;
  async get(url, version, signal, refresh = false) {
    signal.throwIfAborted();
    const { id, url: target } = canonical(url);
    if (this.version !== version) {
      this.entries.clear();
      this.version = version;
    }
    const entry = this.entries.get(id);
    this.entries.delete(id);
    if (!refresh && entry && entry.expires > this.now()) {
      this.entries.set(id, entry);
      return { analysis: entry.value, cached: true };
    }
    const analysis = await this.analyze(target, signal);
    signal.throwIfAborted();
    if (version && version === this.version) {
      if (this.entries.size >= 32) this.entries.delete(this.entries.keys().next().value);
      this.entries.set(id, { value: analysis, expires: this.now() + 5 * 6e4 });
    }
    return { analysis, cached: false };
  }
};

// src/local-work.ts
var import_promises = require("node:fs/promises");
var import_node_path = require("node:path");
async function ensureWorkDirectory(path) {
  await (0, import_promises.mkdir)(path, { recursive: true });
  const info = await (0, import_promises.lstat)(path);
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error("Invalid application work directory");
}
async function cleanWorkDirectories(root, names) {
  const info = await (0, import_promises.lstat)(root).catch(() => void 0);
  if (!info?.isDirectory() || info.isSymbolicLink()) return;
  const entries = await (0, import_promises.readdir)(root, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (entry.isDirectory() && !entry.isSymbolicLink() && names.test(entry.name)) {
      await (0, import_promises.rm)((0, import_node_path.join)(root, entry.name), { recursive: true, force: true, maxRetries: 2 }).catch(() => {
      });
    }
  }
}

// src/media.ts
var import_promises2 = require("node:fs/promises");
var videoQualities = ["2160", "1440", "1080", "720", "480", "360"];
var qualities = { mp3: ["128", "192", "256", "320"], mp4: ["best", "original", ...videoQualities] };
async function freeSpace(folder, bytes = 0) {
  const disk = await (0, import_promises2.statfs)(folder);
  const minimum = 256 * 1024 * 1024 + bytes;
  if (disk.bavail * disk.bsize < minimum) {
    throw new Failure("\uC800\uC7A5 \uACF5\uAC04\uC774 \uBD80\uC871\uD569\uB2C8\uB2E4. \uC774 \uC791\uC5C5\uC5D0\uB294 \uC5EC\uC720 \uACF5\uAC04\uC774 \uC57D " + Math.ceil(minimum / 1048576) + " MiB \uD544\uC694\uD569\uB2C8\uB2E4.");
  }
}

// src/releases.ts
var import_node_crypto2 = require("node:crypto");
var import_node_fs2 = require("node:fs");
var import_node_stream = require("node:stream");
var import_promises4 = require("node:stream/promises");

// src/yt-binary.ts
var import_promises3 = require("node:fs/promises");
var import_node_path2 = require("node:path");
var ytVersionPattern = /^\d{4}\.\d{2}\.\d{2}(?:\.\d{1,3})?$/;
var validHash = /^[a-f0-9]{64}$/;
async function versionAt(file, signal) {
  const version = (await run(file, ["--version"], signal)).trim();
  if (!ytVersionPattern.test(version)) throw new Error("Unknown yt-dlp version");
  return version;
}
async function bundledYtVersion(file, signal, receipt = typeof __BUNDLED_YT__ === "undefined" ? null : __BUNDLED_YT__) {
  if (receipt && await digest(file, signal).catch(() => "") === receipt.sha256) return receipt.version;
  return versionAt(file, signal);
}
async function cachedYtVersions(folder) {
  const root = await (0, import_promises3.lstat)(folder).catch(() => void 0);
  if (!root?.isDirectory() || root.isSymbolicLink()) return [];
  const entries = await (0, import_promises3.readdir)(folder, { withFileTypes: true }).catch(() => []);
  return entries.filter((e) => e.isDirectory() && !e.isSymbolicLink() && ytVersionPattern.test(e.name)).map((e) => e.name).sort((a, b) => compareVersions(b, a));
}
async function cachedYtFile(folder, version, signal) {
  if (!ytVersionPattern.test(version)) return;
  const path = (0, import_node_path2.join)(folder, version);
  const file = (0, import_node_path2.join)(path, "yt-dlp.exe");
  const [dir, info] = await Promise.all([(0, import_promises3.lstat)(path), (0, import_promises3.lstat)(file)]);
  if (!dir.isDirectory() || dir.isSymbolicLink() || !info.isFile() || info.isSymbolicLink()) return;
  const sha256 = (await (0, import_promises3.readFile)((0, import_node_path2.join)(path, "sha256"), "utf8")).trim();
  if (!validHash.test(sha256) || await digest(file, signal) !== sha256) return;
  const receiptPath = (0, import_node_path2.join)(path, "verified.json");
  const receipt = await (0, import_promises3.readFile)(receiptPath, "utf8").then(JSON.parse).catch(() => null);
  if (receipt?.version === version && receipt.sha256 === sha256) return file;
  if (await versionAt(file, signal) !== version) return;
  await (0, import_promises3.writeFile)(receiptPath, JSON.stringify({ version, sha256 }), { flag: "wx" }).catch(() => {
  });
  return file;
}
async function pruneCachedYt(folder, current, signal) {
  const older = (await cachedYtVersions(folder)).filter((version) => compareVersions(version, current) < 0);
  for (const version of older) {
    signal.throwIfAborted();
    if (await cachedYtFile(folder, version, signal).catch(() => void 0)) {
      for (const obsolete of older.filter((candidate) => candidate !== version)) {
        signal.throwIfAborted();
        const path = (0, import_node_path2.join)(folder, obsolete);
        const contents = await (0, import_promises3.readdir)(path, { withFileTypes: true }).catch(() => []);
        if (contents.some((item) => item.name === "yt-dlp.exe" && item.isFile()) && contents.every((item) => item.isFile() && ["yt-dlp.exe", "sha256", "verified.json"].includes(item.name))) {
          await (0, import_promises3.rm)(path, { recursive: true, force: true }).catch(() => {
          });
        }
      }
      break;
    }
  }
}
async function recoverCachedYt(folder) {
  const info = await (0, import_promises3.lstat)(folder).catch(() => void 0);
  if (!info?.isDirectory() || info.isSymbolicLink()) return;
  const entries = await (0, import_promises3.readdir)(folder, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.isSymbolicLink() || !/^\.yt-old-[a-z0-9]{6}$/i.test(entry.name)) continue;
    const backup = (0, import_node_path2.join)(folder, entry.name);
    const versions = await cachedYtVersions(backup);
    if (versions.length === 1) {
      const [version] = versions;
      const dest = (0, import_node_path2.join)(folder, version);
      const present = await (0, import_promises3.lstat)(dest).catch(() => void 0);
      if (!present) await (0, import_promises3.rename)((0, import_node_path2.join)(backup, version), dest).catch(() => {
      });
      else {
        const verified = await cachedYtFile(folder, version, AbortSignal.timeout(1500)).catch(() => void 0);
        if (verified) await (0, import_promises3.rm)((0, import_node_path2.join)(backup, version), { recursive: true, force: true }).catch(() => {
        });
      }
    }
    await (0, import_promises3.rmdir)(backup).catch(() => {
    });
  }
}

// src/releases.ts
var appRepo = "jstetgse/Media-Downloader-Releases";
async function get(url, signal, asset = false) {
  const hosts = asset ? ["github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"] : ["api.github.com"];
  for (let i = 0; i < 5; i++) {
    const address = new URL(url);
    if (!hosts.includes(address.hostname) || address.protocol !== "https:" || address.port || address.username || address.password) {
      throw new Failure("\uACF5\uC2DD \uC5C5\uB370\uC774\uD2B8 \uC8FC\uC18C\uB97C \uD655\uC778\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
    }
    const response = await fetch(address, {
      signal,
      redirect: "manual",
      headers: asset ? void 0 : { Accept: "application/vnd.github+json" }
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location) break;
      url = new URL(location, address).href;
    } else {
      if (!response.ok || !response.body) {
        await response.body?.cancel();
        throw new Failure("\uB9B4\uB9AC\uC2A4 \uC11C\uBC84\uC5D0\uC11C \uC5C5\uB370\uC774\uD2B8 \uC815\uBCF4\uB97C \uBC1B\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4.");
      }
      return response;
    }
  }
  throw new Failure("\uC5C5\uB370\uC774\uD2B8 \uC11C\uBC84 \uB9AC\uB514\uB809\uC158\uC744 \uD655\uC778\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
}
async function downloadVerified(url, path, file, signal, progress, limits = { response: 1e4, idle: 3e4, total: 30 * 6e4 }) {
  const timeout = new AbortController();
  const transfer = AbortSignal.any([signal, timeout.signal]);
  const failAfter = (ms, message) => setTimeout(() => timeout.abort(new Failure(message)), ms);
  const total = failAfter(limits.total, "\uC5C5\uB370\uC774\uD2B8 \uB2E4\uC6B4\uB85C\uB4DC \uC804\uCCB4 \uC2DC\uAC04\uC774 \uCD08\uACFC\uB410\uC2B5\uB2C8\uB2E4.");
  let stage = failAfter(limits.response, "\uC5C5\uB370\uC774\uD2B8 \uC11C\uBC84\uC758 \uC751\uB2F5 \uC2DC\uAC04\uC774 \uCD08\uACFC\uB410\uC2B5\uB2C8\uB2E4.");
  try {
    const response = await get(url, transfer, true);
    clearTimeout(stage);
    stage = failAfter(limits.idle, "\uC5C5\uB370\uC774\uD2B8 \uD30C\uC77C \uC218\uC2E0\uC774 \uC911\uB2E8\uB410\uC2B5\uB2C8\uB2E4.");
    const body = response.body;
    const hash = (0, import_node_crypto2.createHash)("sha256");
    let offset = 0;
    progress(0);
    await (0, import_promises4.pipeline)(import_node_stream.Readable.fromWeb(body), async function* (source) {
      for await (const chunk of source) {
        stage.refresh();
        offset += chunk.length;
        if (offset > file.bytes) throw new Failure("\uC5C5\uB370\uC774\uD2B8 \uD30C\uC77C\uC774 \uC2B9\uC778\uB41C \uD06C\uAE30\uB97C \uCD08\uACFC\uD588\uC2B5\uB2C8\uB2E4.");
        hash.update(chunk);
        progress(Math.min(99, Math.floor(100 * offset / file.bytes)));
        yield chunk;
      }
    }, (0, import_node_fs2.createWriteStream)(path, { flags: "wx" }), { signal: transfer });
    transfer.throwIfAborted();
    if (offset !== file.bytes || hash.digest("hex") !== file.sha256) {
      throw new Failure("\uC5C5\uB370\uC774\uD2B8 \uD30C\uC77C\uC758 \uD06C\uAE30 \uB610\uB294 SHA-256\uC774 \uC77C\uCE58\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.");
    }
    progress(100);
  } catch (error) {
    signal.throwIfAborted();
    timeout.signal.throwIfAborted();
    throw error;
  } finally {
    clearTimeout(stage);
    clearTimeout(total);
  }
}
var releasePage = "https://github.com/" + appRepo + "/releases/latest";

// scripts/test-optimization.ts
async function fixture(run2) {
  const root = await (0, import_promises5.mkdtemp)((0, import_node_path3.join)((0, import_node_os.tmpdir)(), "media-optimization-"));
  try {
    await run2(root);
  } finally {
    await (0, import_promises5.rm)(root, { recursive: true, force: true });
  }
}
(0, import_node_test.test)("reuses the same ID, refreshes stale formats and drops entries on version change or expiry", async () => {
  let calls = 0;
  let now = 0;
  const cache = new AnalysisCache(async (url) => {
    calls++;
    return { video: { id: url.slice(-11), title: "", channel: "", duration: 1, heights: [720], audio: true }, formats: [] };
  }, () => now);
  const first = "https://youtu.be/abcdefghijk";
  const same = "https://www.youtube.com/watch?v=abcdefghijk";
  const signal = new AbortController();
  const get2 = (url = first, version = "2026.11.23", refresh = false) => cache.get(url, version, signal.signal, refresh);
  import_strict.default.equal((await get2()).cached, false);
  import_strict.default.equal((await get2(same)).cached, true);
  import_strict.default.equal((await get2(first, "2026.11.23", true)).cached, false);
  now += 300001;
  import_strict.default.equal((await get2()).cached, false);
  import_strict.default.equal((await get2(first, "2026.12.04")).cached, false);
  for (let i = 1; i <= 32; i++) await get2("https://youtu.be/" + String(i).padStart(11, "0"), "2026.12.04");
  import_strict.default.equal((await get2(first, "2026.12.04")).cached, false);
  import_strict.default.equal(calls, 37);
  signal.abort();
  await import_strict.default.rejects(get2(first, "2026.12.04"), { name: "AbortError" });
});
(0, import_node_test.test)("compares immutable bundle receipt digest and restores the previous version after interrupted promotion", () => fixture(async (root) => {
  const bin = (0, import_node_path3.join)(root, "test.exe");
  const contents = "version metadata fixture, should never execute";
  await (0, import_promises5.writeFile)(bin, contents);
  const hash = (0, import_node_crypto3.createHash)("sha256").update(contents).digest("hex");
  const version = "2026.11.23";
  const signal = new AbortController().signal;
  import_strict.default.equal(await bundledYtVersion(bin, signal, { version, sha256: hash }), version);
  await import_strict.default.rejects(bundledYtVersion(bin, signal, { version, sha256: "0".repeat(64) }));
  const backup = (0, import_node_path3.join)(root, ".yt-old-Ab1234", version);
  await (0, import_promises5.mkdir)(backup, { recursive: true });
  await (0, import_promises5.writeFile)((0, import_node_path3.join)(backup, "yt-dlp.exe"), contents);
  await (0, import_promises5.writeFile)((0, import_node_path3.join)(backup, "sha256"), hash);
  await (0, import_promises5.writeFile)((0, import_node_path3.join)(backup, "verified.json"), JSON.stringify({ version, sha256: hash }));
  await recoverCachedYt(root);
  import_strict.default.equal(await (0, import_promises5.readFile)((0, import_node_path3.join)(root, version, "yt-dlp.exe"), "utf8"), contents);
  import_strict.default.equal(await cachedYtFile(root, version, signal), (0, import_node_path3.join)(root, version, "yt-dlp.exe"));
  for (const candidate of ["2026.10.01", "2026.10.02"]) {
    await (0, import_promises5.mkdir)((0, import_node_path3.join)(root, candidate));
    await (0, import_promises5.writeFile)((0, import_node_path3.join)(root, candidate, "yt-dlp.exe"), contents);
    await (0, import_promises5.writeFile)((0, import_node_path3.join)(root, candidate, "sha256"), hash);
    await (0, import_promises5.writeFile)((0, import_node_path3.join)(root, candidate, "verified.json"), JSON.stringify({ version: candidate, sha256: hash }));
  }
  await pruneCachedYt(root, version, signal);
  await (0, import_promises5.access)((0, import_node_path3.join)(root, version));
  await (0, import_promises5.access)((0, import_node_path3.join)(root, "2026.10.02"));
  await import_strict.default.rejects((0, import_promises5.access)((0, import_node_path3.join)(root, "2026.10.01")), { code: "ENOENT" });
}));
(0, import_node_test.test)("keeps working through slow progress and distinguishes no response from body stall", () => fixture(async (root) => {
  const original = globalThis.fetch;
  const url = "https://github.com/test/download";
  const data = Buffer.from("abc");
  const asset = { name: "test.exe", bytes: data.length, sha256: (0, import_node_crypto3.createHash)("sha256").update(data).digest("hex") };
  const signal = new AbortController().signal;
  try {
    globalThis.fetch = async () => new Response(new ReadableStream({
      async start(controller) {
        for (const b of data) {
          await (0, import_promises6.setTimeout)(45);
          controller.enqueue(Uint8Array.of(b));
        }
        controller.close();
      }
    }));
    await downloadVerified(url, (0, import_node_path3.join)(root, "slow"), asset, signal, () => {
    }, { response: 65, idle: 160, total: 1e3 });
    import_strict.default.deepEqual(await (0, import_promises5.readFile)((0, import_node_path3.join)(root, "slow")), data);
    globalThis.fetch = async (_input, init) => {
      await (0, import_promises6.setTimeout)(300, null, { signal: init?.signal ?? void 0 });
      return new Response("");
    };
    await import_strict.default.rejects(downloadVerified(
      url,
      (0, import_node_path3.join)(root, "connect"),
      asset,
      signal,
      () => {
      },
      { response: 40, idle: 500, total: 1e3 }
    ), /응답 시간이/);
    globalThis.fetch = async () => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(data.subarray(0, 1));
      }
    }));
    await import_strict.default.rejects(downloadVerified(
      url,
      (0, import_node_path3.join)(root, "stall"),
      asset,
      signal,
      () => {
      },
      { response: 500, idle: 40, total: 1e3 }
    ), /수신이 중단/);
  } finally {
    globalThis.fetch = original;
  }
}));
(0, import_node_test.test)("reaps app-owned work directories, preserves junctions and detects insufficient space", () => fixture(async (root) => {
  const work = (0, import_node_path3.join)(root, "work");
  const userDir = (0, import_node_path3.join)(root, "personal");
  await ensureWorkDirectory(work);
  await (0, import_promises5.mkdir)(userDir);
  await (0, import_promises5.writeFile)((0, import_node_path3.join)(userDir, "keep"), "original");
  await (0, import_promises5.mkdir)((0, import_node_path3.join)(work, ".app-Ab1234"));
  await (0, import_promises5.mkdir)((0, import_node_path3.join)(work, "notes"));
  await (0, import_promises5.symlink)(userDir, (0, import_node_path3.join)(work, ".app-Cd1234"), process.platform === "win32" ? "junction" : "dir");
  await cleanWorkDirectories(work, /^\.app-[a-z0-9]{6}$/i);
  await import_strict.default.rejects((0, import_promises5.access)((0, import_node_path3.join)(work, ".app-Ab1234")), { code: "ENOENT" });
  import_strict.default.equal(await (0, import_promises5.readFile)((0, import_node_path3.join)(work, ".app-Cd1234", "keep"), "utf8"), "original");
  await (0, import_promises5.access)((0, import_node_path3.join)(work, "notes"));
  await import_strict.default.rejects(ensureWorkDirectory((0, import_node_path3.join)(work, ".app-Cd1234")));
  await import_strict.default.rejects(freeSpace(work, Number.MAX_SAFE_INTEGER), /저장 공간이 부족/);
}));
