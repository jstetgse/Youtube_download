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

// desktop/src/releases.ts
var releases_exports = {};
__export(releases_exports, {
  assetNames: () => assetNames,
  checkAppRelease: () => checkAppRelease,
  checkYtRelease: () => checkYtRelease,
  downloadApp: () => downloadApp,
  downloadVerified: () => downloadVerified,
  installYt: () => installYt,
  parseManifest: () => parseManifest,
  releasePage: () => releasePage
});
module.exports = __toCommonJS(releases_exports);
var import_node_crypto = require("node:crypto");
var import_node_fs = require("node:fs");
var import_promises = require("node:fs/promises");
var import_node_path = require("node:path");
var import_node_stream = require("node:stream");
var import_promises2 = require("node:stream/promises");

// desktop/src/tools.ts
var import_node_child_process = require("node:child_process");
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
function compareVersions(a, b) {
  const left = a.split(".").map(Number), right = b.split(".").map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

// desktop/src/release-key.ts
var releasePublicKey = "MCowBQYDK2VwAyEASv+YTfr2e+hFrGuPsuUZ7aV+wi3PiRdTZqbqFB8F2o8=";

// desktop/src/releases.ts
var appRepo = "jstetgse/Media-Downloader-Releases";
var ytRepo = "yt-dlp/yt-dlp";
var appVersion = /^(?:0|[1-9]\d{0,2})\.(?:0|[1-9]\d{0,2})\.(?:0|[1-9]\d{0,4})$/;
var ytVersion = /^\d{4}\.\d{2}\.\d{2}(?:\.\d{1,3})?$/;
var hashPattern = /^[a-f0-9]{64}$/;
var assetNames = { installed: "Media-Downloader-WPF-Setup.exe", portable: "Media-Downloader-Portable.exe" };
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
async function read(url, signal, max, asset = false) {
  const response = await get(url, signal, asset);
  const reader = response.body.getReader();
  const chunks = [];
  let bytes = 0;
  try {
    for (; ; ) {
      const { value, done } = await reader.read();
      if (done) return Buffer.concat(chunks, bytes);
      bytes += value.byteLength;
      if (bytes > max) throw new Failure("\uC5C5\uB370\uC774\uD2B8 \uC815\uBCF4\uC758 \uD06C\uAE30\uAC00 \uD5C8\uC6A9 \uBC94\uC704\uB97C \uBC97\uC5B4\uB0AC\uC2B5\uB2C8\uB2E4.");
      chunks.push(Buffer.from(value));
    }
  } finally {
    await reader.cancel().catch(() => {
    });
  }
}
async function latest(repo, signal) {
  const release = JSON.parse((await read("https://api.github.com/repos/" + repo + "/releases/latest", signal, 512e3)).toString());
  if (release?.draft !== false || release.prerelease !== false || !Array.isArray(release.assets) || typeof release.tag_name !== "string") {
    throw new Failure("\uC548\uC815 \uB9B4\uB9AC\uC2A4 \uC815\uBCF4\uB97C \uC77D\uC744 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
  }
  return release;
}
var releaseAsset = (repo, tag, name) => "https://github.com/" + repo + "/releases/download/" + encodeURIComponent(tag) + "/" + encodeURIComponent(name);
function parseManifest(data, signature, version, key = releasePublicKey) {
  if (signature.byteLength !== 64 || !(0, import_node_crypto.verify)(null, data, (0, import_node_crypto.createPublicKey)({ key: Buffer.from(key, "base64"), format: "der", type: "spki" }), signature)) {
    throw new Failure("\uC5C5\uB370\uC774\uD2B8 \uB9E4\uB2C8\uD398\uC2A4\uD2B8 \uC11C\uBA85\uC774 \uC62C\uBC14\uB974\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.");
  }
  const manifest = JSON.parse(data.toString("utf8"));
  if (!manifest || manifest.schema !== 1 || !appVersion.test(version) || manifest.version !== version || typeof manifest.notes !== "string" || manifest.notes.length > 8e3) throw new Failure("\uC5C5\uB370\uC774\uD2B8 \uBC84\uC804 \uC815\uBCF4\uB97C \uAC80\uC99D\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
  for (const kind of ["installed", "portable"]) {
    const file = manifest.assets?.[kind];
    if (!file || file.name !== assetNames[kind] || !Number.isSafeInteger(file.bytes) || file.bytes <= 0 || file.bytes > 1e9 || typeof file.sha256 !== "string" || !hashPattern.test(file.sha256)) {
      throw new Failure("\uC5C5\uB370\uC774\uD2B8 \uD30C\uC77C \uC815\uBCF4\uB97C \uAC80\uC99D\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
    }
  }
  return manifest;
}
async function checkAppRelease(current, signal) {
  const release = await latest(appRepo, signal);
  const version = release.tag_name.slice(1);
  if (!release.tag_name.startsWith("v") || !appVersion.test(version)) throw new Failure("\uD504\uB85C\uADF8\uB7A8 \uC548\uC815 \uBC84\uC804\uC744 \uD655\uC778\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
  if (compareVersions(version, current) <= 0) return { version };
  const readAsset = (name, max) => read(releaseAsset(appRepo, release.tag_name, name), signal, max, true);
  const [data, signature] = await Promise.all([readAsset("update.json", 32e3), readAsset("update.json.sig", 64)]);
  const manifest = parseManifest(data, signature, version);
  for (const file of Object.values(manifest.assets)) {
    if (!release.assets.some((asset) => asset.name === file.name && asset.size === file.bytes)) {
      throw new Failure("\uACF5\uAC1C \uB9B4\uB9AC\uC2A4\uC640 \uC11C\uBA85\uB41C \uD30C\uC77C \uC815\uBCF4\uAC00 \uC77C\uCE58\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.");
    }
  }
  return { version, manifest };
}
async function checkYtRelease(signal) {
  const release = await latest(ytRepo, signal);
  const version = release.tag_name;
  const bytes = release.assets.find((asset) => asset.name === "yt-dlp.exe")?.size;
  if (!ytVersion.test(version) || !bytes || !Number.isSafeInteger(bytes) || bytes < 0 || bytes > 8e7) {
    throw new Failure("\uACF5\uC2DD yt-dlp \uC548\uC815 \uBC84\uC804\uC744 \uD655\uC778\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
  }
  return { version, bytes };
}
async function downloadVerified(url, path, file, signal, progress) {
  const response = await get(url, signal, true);
  const body = response.body;
  const hash = (0, import_node_crypto.createHash)("sha256");
  let offset = 0;
  progress(0);
  await (0, import_promises2.pipeline)(import_node_stream.Readable.fromWeb(body), async function* (source) {
    for await (const chunk of source) {
      offset += chunk.length;
      if (offset > file.bytes) throw new Failure("\uC5C5\uB370\uC774\uD2B8 \uD30C\uC77C\uC774 \uC2B9\uC778\uB41C \uD06C\uAE30\uB97C \uCD08\uACFC\uD588\uC2B5\uB2C8\uB2E4.");
      hash.update(chunk);
      progress(Math.min(99, Math.floor(100 * offset / file.bytes)));
      yield chunk;
    }
  }, (0, import_node_fs.createWriteStream)(path, { flags: "wx" }), { signal });
  if (offset !== file.bytes || hash.digest("hex") !== file.sha256) {
    throw new Failure("\uC5C5\uB370\uC774\uD2B8 \uD30C\uC77C\uC758 \uD06C\uAE30 \uB610\uB294 SHA-256\uC774 \uC77C\uCE58\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.");
  }
  progress(100);
}
async function downloadApp(version, file, path, signal, progress) {
  await downloadVerified(releaseAsset(appRepo, "v" + version, file.name), path, file, signal, progress);
}
async function installYt(release, folder, signal, progress) {
  const name = "yt-dlp.exe";
  const sums = (await read(releaseAsset(ytRepo, release.version, "SHA2-256SUMS"), signal, 32e3, true)).toString();
  const expected = sums.match(/^([a-f0-9]{64})\s+\*?yt-dlp\.exe\s*$/im)?.[1]?.toLowerCase();
  if (!expected) throw new Failure("yt-dlp \uACF5\uC2DD SHA-256\uC744 \uD655\uC778\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
  await (0, import_promises.mkdir)(folder, { recursive: true });
  const stage = await (0, import_promises.mkdtemp)((0, import_node_path.join)(folder, ".yt-"));
  const dest = (0, import_node_path.join)(folder, release.version);
  try {
    const candidate = (0, import_node_path.join)(stage, name);
    await downloadVerified(
      releaseAsset(ytRepo, release.version, name),
      candidate,
      { name, bytes: release.bytes, sha256: expected },
      signal,
      progress
    );
    if ((await run(candidate, ["--version"], AbortSignal.any([signal, AbortSignal.timeout(5e3)]))).trim() !== release.version) {
      throw new Failure("\uC0C8 yt-dlp \uBC84\uC804 \uC2E4\uD589 \uAC80\uC0AC\uC5D0 \uC2E4\uD328\uD588\uC2B5\uB2C8\uB2E4.");
    }
    await (0, import_promises.writeFile)((0, import_node_path.join)(stage, "sha256"), expected, { flag: "wx" });
    signal.throwIfAborted();
    await (0, import_promises.rm)(dest, { recursive: true, force: true });
    await (0, import_promises.rename)(stage, dest);
    return (0, import_node_path.join)(dest, name);
  } finally {
    await (0, import_promises.rm)(stage, { recursive: true, force: true }).catch(() => {
    });
  }
}
var releasePage = "https://github.com/" + appRepo + "/releases/latest";
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  assetNames,
  checkAppRelease,
  checkYtRelease,
  downloadApp,
  downloadVerified,
  installYt,
  parseManifest,
  releasePage
});
