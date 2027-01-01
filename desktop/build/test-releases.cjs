"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key2 of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key2) && key2 !== except)
        __defProp(to, key2, { get: () => from[key2], enumerable: !(desc = __getOwnPropDesc(from, key2)) || desc.enumerable });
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

// scripts/test-releases.ts
var import_strict = __toESM(require("node:assert/strict"), 1);
var import_node_crypto3 = require("node:crypto");
var import_promises4 = require("node:fs/promises");
var import_node_os = require("node:os");
var import_node_path2 = require("node:path");
var import_node_test = require("node:test");

// src/releases.ts
var import_node_crypto2 = require("node:crypto");
var import_node_fs2 = require("node:fs");
var import_promises2 = require("node:fs/promises");
var import_node_path = require("node:path");
var import_node_stream = require("node:stream");
var import_promises3 = require("node:stream/promises");

// src/tools.ts
var import_node_child_process = require("node:child_process");
var import_node_crypto = require("node:crypto");
var import_node_fs = require("node:fs");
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
async function digest(file, signal) {
  const hash2 = (0, import_node_crypto.createHash)("sha256");
  for await (const chunk of (0, import_node_fs.createReadStream)(file, { signal })) hash2.update(chunk);
  return hash2.digest("hex");
}

// src/release-key.ts
var releasePublicKey = "MCowBQYDK2VwAyEASv+YTfr2e+hFrGuPsuUZ7aV+wi3PiRdTZqbqFB8F2o8=";

// src/local-work.ts
var import_promises = require("node:fs/promises");
async function ensureWorkDirectory(path) {
  await (0, import_promises.mkdir)(path, { recursive: true });
  const info = await (0, import_promises.lstat)(path);
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error("Invalid application work directory");
}

// src/yt-binary.ts
var ytVersionPattern = /^\d{4}\.\d{2}\.\d{2}(?:\.\d{1,3})?$/;

// src/releases.ts
var appRepo = "jstetgse/Media-Downloader-Releases";
var ytRepo = "yt-dlp/yt-dlp";
var appVersion = /^(?:0|[1-9]\d{0,2})\.(?:0|[1-9]\d{0,2})\.(?:0|[1-9]\d{0,4})$/;
var ytVersion = /^\d{4}\.\d{2}\.\d{2}(?:\.\d{1,3})?$/;
var hashPattern = /^[a-f0-9]{64}$/;
var assetNames = { installed: "Media-Downloader-WPF-Setup.exe", portable: "Media-Downloader-Portable.exe" };
async function get(url, signal, asset2 = false) {
  const hosts = asset2 ? ["github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"] : ["api.github.com"];
  for (let i = 0; i < 5; i++) {
    const address = new URL(url);
    if (!hosts.includes(address.hostname) || address.protocol !== "https:" || address.port || address.username || address.password) {
      throw new Failure("\uACF5\uC2DD \uC5C5\uB370\uC774\uD2B8 \uC8FC\uC18C\uB97C \uD655\uC778\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
    }
    const response = await fetch(address, {
      signal,
      redirect: "manual",
      headers: asset2 ? void 0 : { Accept: "application/vnd.github+json" }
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
async function read(url, signal, max, asset2 = false) {
  const response = await get(url, signal, asset2);
  const reader = response.body.getReader();
  const chunks = [];
  let bytes2 = 0;
  try {
    for (; ; ) {
      const { value, done } = await reader.read();
      if (done) return Buffer.concat(chunks, bytes2);
      bytes2 += value.byteLength;
      if (bytes2 > max) throw new Failure("\uC5C5\uB370\uC774\uD2B8 \uC815\uBCF4\uC758 \uD06C\uAE30\uAC00 \uD5C8\uC6A9 \uBC94\uC704\uB97C \uBC97\uC5B4\uB0AC\uC2B5\uB2C8\uB2E4.");
      chunks.push(Buffer.from(value));
    }
  } finally {
    await reader.cancel().catch(() => {
    });
  }
}
async function latest(repo, signal) {
  const release2 = JSON.parse((await read("https://api.github.com/repos/" + repo + "/releases/latest", signal, 512e3)).toString());
  if (release2?.draft !== false || release2.prerelease !== false || !Array.isArray(release2.assets) || typeof release2.tag_name !== "string") {
    throw new Failure("\uC548\uC815 \uB9B4\uB9AC\uC2A4 \uC815\uBCF4\uB97C \uC77D\uC744 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
  }
  return release2;
}
var releaseAsset = (repo, tag, name) => "https://github.com/" + repo + "/releases/download/" + encodeURIComponent(tag) + "/" + encodeURIComponent(name);
function parseManifest(data, signature2, version, key2 = releasePublicKey) {
  if (signature2.byteLength !== 64 || !(0, import_node_crypto2.verify)(null, data, (0, import_node_crypto2.createPublicKey)({ key: Buffer.from(key2, "base64"), format: "der", type: "spki" }), signature2)) {
    throw new Failure("\uC5C5\uB370\uC774\uD2B8 \uB9E4\uB2C8\uD398\uC2A4\uD2B8 \uC11C\uBA85\uC774 \uC62C\uBC14\uB974\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.");
  }
  const manifest2 = JSON.parse(data.toString("utf8"));
  if (!manifest2 || manifest2.schema !== 1 || !appVersion.test(version) || manifest2.version !== version || typeof manifest2.notes !== "string" || manifest2.notes.length > 8e3) throw new Failure("\uC5C5\uB370\uC774\uD2B8 \uBC84\uC804 \uC815\uBCF4\uB97C \uAC80\uC99D\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
  for (const kind of ["installed", "portable"]) {
    const file = manifest2.assets?.[kind];
    if (!file || file.name !== assetNames[kind] || !Number.isSafeInteger(file.bytes) || file.bytes <= 0 || file.bytes > 1e9 || typeof file.sha256 !== "string" || !hashPattern.test(file.sha256)) {
      throw new Failure("\uC5C5\uB370\uC774\uD2B8 \uD30C\uC77C \uC815\uBCF4\uB97C \uAC80\uC99D\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
    }
  }
  return manifest2;
}
async function checkAppRelease(current, signal) {
  const release2 = await latest(appRepo, signal);
  const version = release2.tag_name.slice(1);
  if (!release2.tag_name.startsWith("v") || !appVersion.test(version)) throw new Failure("\uD504\uB85C\uADF8\uB7A8 \uC548\uC815 \uBC84\uC804\uC744 \uD655\uC778\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
  if (compareVersions(version, current) <= 0) return { version };
  const readAsset = (name, max) => read(releaseAsset(appRepo, release2.tag_name, name), signal, max, true);
  const [data, signature2] = await Promise.all([readAsset("update.json", 32e3), readAsset("update.json.sig", 64)]);
  const manifest2 = parseManifest(data, signature2, version);
  for (const file of Object.values(manifest2.assets)) {
    if (!release2.assets.some((asset2) => asset2.name === file.name && asset2.size === file.bytes)) {
      throw new Failure("\uACF5\uAC1C \uB9B4\uB9AC\uC2A4\uC640 \uC11C\uBA85\uB41C \uD30C\uC77C \uC815\uBCF4\uAC00 \uC77C\uCE58\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.");
    }
  }
  return { version, manifest: manifest2 };
}
async function checkYtRelease(signal) {
  const release2 = await latest(ytRepo, signal);
  const version = release2.tag_name;
  const bytes2 = release2.assets.find((asset2) => asset2.name === "yt-dlp.exe")?.size;
  if (!ytVersion.test(version) || !bytes2 || !Number.isSafeInteger(bytes2) || bytes2 < 0 || bytes2 > 8e7) {
    throw new Failure("\uACF5\uC2DD yt-dlp \uC548\uC815 \uBC84\uC804\uC744 \uD655\uC778\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
  }
  return { version, bytes: bytes2 };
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
    const hash2 = (0, import_node_crypto2.createHash)("sha256");
    let offset = 0;
    progress(0);
    await (0, import_promises3.pipeline)(import_node_stream.Readable.fromWeb(body), async function* (source) {
      for await (const chunk of source) {
        stage.refresh();
        offset += chunk.length;
        if (offset > file.bytes) throw new Failure("\uC5C5\uB370\uC774\uD2B8 \uD30C\uC77C\uC774 \uC2B9\uC778\uB41C \uD06C\uAE30\uB97C \uCD08\uACFC\uD588\uC2B5\uB2C8\uB2E4.");
        hash2.update(chunk);
        progress(Math.min(99, Math.floor(100 * offset / file.bytes)));
        yield chunk;
      }
    }, (0, import_node_fs2.createWriteStream)(path, { flags: "wx" }), { signal: transfer });
    transfer.throwIfAborted();
    if (offset !== file.bytes || hash2.digest("hex") !== file.sha256) {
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
async function installYt(release2, folder, signal, progress) {
  if (!ytVersionPattern.test(release2.version)) throw new Failure("\uACF5\uC2DD yt-dlp \uBC84\uC804\uC774 \uC62C\uBC14\uB974\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.");
  const name = "yt-dlp.exe";
  const sums = (await read(
    releaseAsset(ytRepo, release2.version, "SHA2-256SUMS"),
    AbortSignal.any([signal, AbortSignal.timeout(1e4)]),
    32e3,
    true
  )).toString();
  const expected = sums.match(/^([a-f0-9]{64})\s+\*?yt-dlp\.exe\s*$/im)?.[1]?.toLowerCase();
  if (!expected) throw new Failure("yt-dlp \uACF5\uC2DD SHA-256\uC744 \uD655\uC778\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
  await ensureWorkDirectory(folder);
  const stage = await (0, import_promises2.mkdtemp)((0, import_node_path.join)(folder, ".yt-"));
  const dest = (0, import_node_path.join)(folder, release2.version);
  try {
    const candidate = (0, import_node_path.join)(stage, name);
    await downloadVerified(
      releaseAsset(ytRepo, release2.version, name),
      candidate,
      { name, bytes: release2.bytes, sha256: expected },
      signal,
      progress,
      { response: 1e4, idle: 3e4, total: 5 * 6e4 }
    );
    if ((await run(candidate, ["--version"], AbortSignal.any([signal, AbortSignal.timeout(5e3)]))).trim() !== release2.version) {
      throw new Failure("\uC0C8 yt-dlp \uBC84\uC804 \uC2E4\uD589 \uAC80\uC0AC\uC5D0 \uC2E4\uD328\uD588\uC2B5\uB2C8\uB2E4.");
    }
    await (0, import_promises2.writeFile)((0, import_node_path.join)(stage, "sha256"), expected, { flag: "wx" });
    await (0, import_promises2.writeFile)((0, import_node_path.join)(stage, "verified.json"), JSON.stringify({ version: release2.version, sha256: expected }), { flag: "wx" });
    signal.throwIfAborted();
    const existing = await (0, import_promises2.lstat)(dest).catch((error) => {
      if (error.code !== "ENOENT") throw error;
      return void 0;
    });
    if (!existing) {
      await (0, import_promises2.rename)(stage, dest);
    } else {
      if (!existing.isDirectory() || existing.isSymbolicLink()) throw new Failure("yt-dlp \uBC84\uC804 \uD3F4\uB354\uB97C \uAC80\uC99D\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
      const previous = (0, import_node_path.join)(dest, name);
      const previousInfo = await (0, import_promises2.lstat)(previous).catch(() => void 0);
      if (previousInfo?.isFile() && !previousInfo.isSymbolicLink() && await digest(previous, signal).catch(() => null) === expected) return previous;
      signal.throwIfAborted();
      const backup = await (0, import_promises2.mkdtemp)((0, import_node_path.join)(folder, ".yt-old-"));
      const saved = (0, import_node_path.join)(backup, release2.version);
      await (0, import_promises2.rename)(dest, saved);
      try {
        await (0, import_promises2.rename)(stage, dest);
      } catch (error) {
        await (0, import_promises2.rename)(saved, dest).catch(() => {
        });
        throw error;
      }
      await (0, import_promises2.rm)(backup, { recursive: true, force: true }).catch(() => {
      });
    }
    return (0, import_node_path.join)(dest, name);
  } finally {
    await (0, import_promises2.rm)(stage, { recursive: true, force: true }).catch(() => {
    });
  }
}
var releasePage = "https://github.com/" + appRepo + "/releases/latest";

// scripts/test-releases.ts
var { publicKey, privateKey } = (0, import_node_crypto3.generateKeyPairSync)("ed25519");
var key = publicKey.export({ format: "der", type: "spki" }).toString("base64");
var bytes = Buffer.from("deterministic test content");
var hash = (0, import_node_crypto3.createHash)("sha256").update(bytes).digest("hex");
var asset = (name) => ({ name, bytes: bytes.length, sha256: hash });
var manifest = {
  schema: 1,
  version: "1.0.5",
  notes: "\uC5C5\uB370\uC774\uD2B8",
  assets: { installed: asset(assetNames.installed), portable: asset(assetNames.portable) }
};
var release = Buffer.from(JSON.stringify(manifest));
var signature = (0, import_node_crypto3.sign)(null, release, privateKey);
var originalFetch = globalThis.fetch;
var scratch = (0, import_promises4.mkdtemp)((0, import_node_path2.join)((0, import_node_os.tmpdir)(), "media-update-tests-"));
(0, import_node_test.after)(async () => (0, import_promises4.rm)(await scratch, { recursive: true, force: true }));
(0, import_node_test.afterEach)(() => {
  globalThis.fetch = originalFetch;
});
(0, import_node_test.test)("authenticates the exact manifest bytes and selected release tag", () => {
  import_strict.default.deepEqual(parseManifest(release, signature, "1.0.5", key), manifest);
  import_strict.default.throws(() => parseManifest(Buffer.concat([release, Buffer.from(" ")]), signature, "1.0.5", key), /서명/);
  import_strict.default.throws(() => parseManifest(release, signature, "1.0.6", key), /버전/);
  import_strict.default.throws(() => parseManifest(release, signature, "1.0.5"), /서명/);
});
(0, import_node_test.test)("handles current release, offline, malformed version, and rejected signature", async () => {
  const current = { tag_name: "v1.0.4", draft: false, prerelease: false, assets: [] };
  const signal = AbortSignal.timeout(5e3);
  globalThis.fetch = async () => Response.json(current);
  import_strict.default.deepEqual(await checkAppRelease("1.0.4", signal), { version: "1.0.4" });
  globalThis.fetch = async () => {
    throw new Error("offline");
  };
  await import_strict.default.rejects(checkAppRelease("1.0.4", signal), /offline/);
  globalThis.fetch = async () => Response.json({ ...current, tag_name: "v1.0.5-beta" });
  await import_strict.default.rejects(checkAppRelease("1.0.4", signal), /안정 버전/);
  globalThis.fetch = async (input) => String(input).endsWith(".sig") ? new Response(new Uint8Array(signature)) : String(input).endsWith("update.json") ? new Response(new Uint8Array(release)) : Response.json({ ...current, tag_name: "v1.0.5" });
  await import_strict.default.rejects(checkAppRelease("1.0.4", signal), /서명/);
});
(0, import_node_test.test)("reports streamed bytes only and rejects a modified payload or redirect", async () => {
  const url = "https://github.com/test/releases/download/file.exe";
  const signal = AbortSignal.timeout(5e3);
  globalThis.fetch = async () => new Response(new Uint8Array(bytes));
  const progress = [];
  await downloadVerified(url, (0, import_node_path2.join)(await scratch, "ok.exe"), asset("ok.exe"), signal, (value) => progress.push(value));
  import_strict.default.equal(progress[0], 0);
  import_strict.default.equal(progress.at(-1), 100);
  await import_strict.default.rejects(downloadVerified(
    url,
    (0, import_node_path2.join)(await scratch, "bad.exe"),
    { ...asset("bad.exe"), sha256: "0".repeat(64) },
    signal,
    () => {
    }
  ), /SHA-256/);
  globalThis.fetch = async () => Response.redirect("https://example.invalid/file.exe");
  await import_strict.default.rejects(downloadVerified(url, (0, import_node_path2.join)(await scratch, "redirect.exe"), asset("file.exe"), signal, () => {
  }), /공식 업데이트 주소/);
});
(0, import_node_test.test)("rejects an incorrect yt-dlp checksum without touching a prior version", async () => {
  const { mkdir: mkdir2, stat, writeFile: writeFile2 } = await import("node:fs/promises");
  const root = (0, import_node_path2.join)(await scratch, "tools");
  const prev = (0, import_node_path2.join)(root, "2026.01.01");
  await mkdir2(prev, { recursive: true });
  await writeFile2((0, import_node_path2.join)(prev, "yt-dlp.exe"), bytes);
  globalThis.fetch = async (input) => {
    if (String(input).endsWith("SHA2-256SUMS")) return new Response("0".repeat(64) + "  yt-dlp.exe\n");
    if (String(input).endsWith("yt-dlp.exe")) return new Response(new Uint8Array(bytes));
    return Response.json({ tag_name: "2026.01.02", draft: false, prerelease: false, assets: [{ name: "yt-dlp.exe", size: bytes.length }] });
  };
  const signal = AbortSignal.timeout(5e3);
  const latest2 = await checkYtRelease(signal);
  await import_strict.default.rejects(installYt(latest2, root, signal, () => {
  }), /SHA-256/);
  import_strict.default.equal((await stat((0, import_node_path2.join)(prev, "yt-dlp.exe"))).size, bytes.length);
});
(0, import_node_test.test)("cancels a running file stream without reporting completion", async () => {
  const controller = new AbortController();
  let cancelled = false;
  globalThis.fetch = async () => new Response(new ReadableStream({
    start(stream) {
      stream.enqueue(Uint8Array.of(1));
    },
    cancel() {
      cancelled = true;
    }
  }));
  const progress = [];
  await import_strict.default.rejects(downloadVerified(
    "https://github.com/test/releases/download/file.exe",
    (0, import_node_path2.join)(await scratch, "cancel.exe"),
    asset("cancel.exe"),
    controller.signal,
    (value) => {
      progress.push(value);
      if (value !== 0) controller.abort();
    }
  ), { name: "AbortError" });
  import_strict.default.ok(cancelled);
  import_strict.default.ok(!progress.includes(100));
});
(0, import_node_test.test)(
  "checks and activates a real Windows yt-dlp executable through staged replacement",
  { skip: !process.env.MEDIA_TEST_YT },
  async () => {
    const binary = process.env.MEDIA_TEST_YT;
    const signal = AbortSignal.timeout(3e4);
    const version = (await run(binary, ["--version"], signal)).trim();
    const contents = await (0, import_promises4.readFile)(binary);
    const hash2 = (0, import_node_crypto3.createHash)("sha256").update(contents).digest("hex");
    globalThis.fetch = async (input) => String(input).endsWith("SHA2-256SUMS") ? new Response(hash2 + "  yt-dlp.exe\n") : new Response(new Uint8Array(contents));
    const dest = await installYt({ version, bytes: contents.length }, (0, import_node_path2.join)(await scratch, "verified-yt"), signal, () => {
    });
    import_strict.default.equal((await run(dest, ["--version"], signal)).trim(), version);
    import_strict.default.equal(await (0, import_promises4.readFile)((0, import_node_path2.join)(dest, "..", "sha256"), "utf8"), hash2);
  }
);
(0, import_node_test.test)(
  "detects a production-signed offer from the distribution API metadata",
  { skip: !process.env.MEDIA_TEST_RELEASE },
  async () => {
    const folder = process.env.MEDIA_TEST_RELEASE;
    const data = await (0, import_promises4.readFile)((0, import_node_path2.join)(folder, "update.json"));
    const signature2 = await (0, import_promises4.readFile)((0, import_node_path2.join)(folder, "update.json.sig"));
    const expected = JSON.parse(data.toString("utf8"));
    globalThis.fetch = async (input) => {
      if (String(input).endsWith("update.json")) return new Response(new Uint8Array(data));
      if (String(input).endsWith("update.json.sig")) return new Response(new Uint8Array(signature2));
      return Response.json({
        tag_name: "v" + expected.version,
        draft: false,
        prerelease: false,
        assets: Object.values(expected.assets).map(({ name, bytes: bytes2 }) => ({ name, size: bytes2 }))
      });
    };
    const result = await checkAppRelease("1.0.3", AbortSignal.timeout(5e3));
    import_strict.default.deepEqual(result.manifest, expected);
  }
);
