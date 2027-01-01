"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/tools.ts
var tools_exports = {};
__export(tools_exports, {
  Failure: () => Failure,
  canonical: () => canonical,
  compareVersions: () => compareVersions,
  digest: () => digest,
  inspect: () => inspect,
  localFile: () => localFile,
  run: () => run,
  updateYt: () => updateYt,
  youtubeArgs: () => youtubeArgs
});
module.exports = __toCommonJS(tools_exports);
var import_node_child_process = require("node:child_process");
var import_node_crypto = require("node:crypto");
var import_node_fs = require("node:fs");
var import_promises = require("node:fs/promises");
var import_node_path = require("node:path");
var import_node_stream = require("node:stream");
var import_promises2 = require("node:stream/promises");

// ../lib/youtube.ts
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
function youtubeArgs(deno) {
  return [
    "--ignore-config",
    "--no-playlist",
    "--no-cache-dir",
    "--no-remote-components",
    "--js-runtimes",
    "deno:" + deno,
    "--socket-timeout",
    "12",
    "--retries",
    "1",
    "--extractor-retries",
    "1"
  ];
}
async function inspect(url, yt, deno, signal) {
  const target = canonical(url);
  const data = JSON.parse(await run(yt, [...youtubeArgs(deno), "--skip-download", "--dump-single-json", "--", target.url], signal));
  if (data.id !== target.id || data.is_live || data.live_status === "is_upcoming" || !Number.isFinite(data.duration)) {
    throw new Failure("\uC7AC\uC0DD \uC2DC\uAC04\uC774 \uD655\uC778\uB418\uB294 \uB2E8\uC77C \uC601\uC0C1\uB9CC \uC9C0\uC6D0\uD569\uB2C8\uB2E4.");
  }
  const formats = Array.isArray(data.formats) ? data.formats : [];
  const videoFormats = formats.filter((item) => item.vcodec && item.vcodec !== "none" && Number.isInteger(item.height) && item.height > 0 && item.height <= 2160);
  const heights = [...new Set(videoFormats.map((item) => item.height))].sort((a, b) => b - a);
  const thumbnail = "https://i.ytimg.com/vi/" + target.id + "/hqdefault.jpg";
  return { video: {
    id: target.id,
    title: String(data.title ?? target.id),
    channel: String(data.channel ?? data.uploader ?? ""),
    duration: data.duration,
    thumbnail,
    heights,
    audio: formats.some((item) => item.acodec && item.acodec !== "none")
  }, formats };
}
async function asset(url) {
  const parsed = new URL(url);
  if (parsed.origin !== "https://github.com" || !parsed.pathname.startsWith("/yt-dlp/yt-dlp/releases/download/")) throw new Failure("\uACF5\uC2DD \uC5C5\uB370\uC774\uD2B8 \uC8FC\uC18C\uAC00 \uC544\uB2D9\uB2C8\uB2E4.");
  const response = await fetch(url, { signal: AbortSignal.timeout(9e4) });
  if (!response.ok || !response.body || !["github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"].includes(new URL(response.url).hostname)) {
    throw new Failure("\uACF5\uC2DD \uC5C5\uB370\uC774\uD2B8 \uD30C\uC77C\uC744 \uBC1B\uC744 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
  }
  return response;
}
async function updateYt(current, folder) {
  const response = await fetch("https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest", {
    signal: AbortSignal.timeout(1e4),
    headers: { accept: "application/vnd.github+json" }
  });
  if (!response.ok) throw new Failure("\uACF5\uC2DD \uB9B4\uB9AC\uC2A4 \uC815\uBCF4\uB97C \uBD88\uB7EC\uC624\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4.");
  const release = await response.json();
  const version = release.tag_name;
  if (typeof version !== "string" || !/^\d{4}\.\d{2}\.\d{2}(?:\.\d+)?$/.test(version)) throw new Failure("\uC548\uC815 \uB9B4\uB9AC\uC2A4 \uBC84\uC804\uC744 \uD655\uC778\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
  if (compareVersions(version, current) <= 0) return { version: current };
  const prefix = "https://github.com/yt-dlp/yt-dlp/releases/download/" + version + "/";
  const sums = await (await asset(prefix + "SHA2-256SUMS")).text();
  const expected = sums.match(/^([a-f0-9]{64})\s+\*?yt-dlp\.exe\s*$/im)?.[1]?.toLowerCase();
  if (!expected) throw new Failure("\uACF5\uC2DD SHA-256\uC744 \uD655\uC778\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
  const dest = (0, import_node_path.join)(folder, version, "yt-dlp.exe");
  const checksum = (0, import_node_path.join)(folder, version, "sha256");
  await (0, import_promises.mkdir)((0, import_node_path.dirname)(dest), { recursive: true });
  const temp = dest + ".partial";
  try {
    const bin = await asset(prefix + "yt-dlp.exe");
    let bytes = 0;
    const hash = (0, import_node_crypto.createHash)("sha256");
    await (0, import_promises2.pipeline)(import_node_stream.Readable.fromWeb(bin.body), async function* (source) {
      for await (const chunk of source) {
        bytes += chunk.length;
        if (bytes > 8e7) throw new Failure("\uC5C5\uB370\uC774\uD2B8 \uD30C\uC77C\uC774 \uB108\uBB34 \uD07D\uB2C8\uB2E4.");
        hash.update(chunk);
        yield chunk;
      }
    }, (0, import_node_fs.createWriteStream)(temp, { flags: "w" }));
    if (hash.digest("hex") !== expected) throw new Failure("\uC5C5\uB370\uC774\uD2B8 \uD30C\uC77C\uC758 SHA-256\uC774 \uC77C\uCE58\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.");
    await (0, import_promises.rm)(dest, { force: true });
    await (0, import_promises.rename)(temp, dest);
    if ((await run(dest, ["--version"], AbortSignal.timeout(1e4))).trim() !== version) {
      throw new Failure("\uC5C5\uB370\uC774\uD2B8 \uBC84\uC804 \uC2E4\uD589 \uAC80\uC0AC\uC5D0 \uC2E4\uD328\uD588\uC2B5\uB2C8\uB2E4.");
    }
    await (0, import_promises.writeFile)(checksum, expected, "utf8");
    return { version, path: dest };
  } catch (error) {
    await (0, import_promises.rm)(temp, { force: true });
    await (0, import_promises.rm)(dest, { force: true });
    await (0, import_promises.rm)(checksum, { force: true });
    throw error;
  }
}
function compareVersions(a, b) {
  const left = a.split(".").map(Number), right = b.split(".").map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference) return difference;
  }
  return 0;
}
async function digest(file) {
  const hash = (0, import_node_crypto.createHash)("sha256");
  for await (const chunk of (0, import_node_fs.createReadStream)(file)) hash.update(chunk);
  return hash.digest("hex");
}
async function localFile(path) {
  if (!/^[a-z]:[\\/]/i.test(path) || !(await (0, import_promises.stat)(path)).isFile()) throw new Failure("\uC77D\uC744 \uC218 \uC788\uB294 \uB85C\uCEEC \uD30C\uC77C\uC744 \uC120\uD0DD\uD558\uC138\uC694.");
  return path;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  Failure,
  canonical,
  compareVersions,
  digest,
  inspect,
  localFile,
  run,
  updateYt,
  youtubeArgs
});
