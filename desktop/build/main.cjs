"use strict";

// <define:__BUNDLED_YT__>
var define_BUNDLED_YT_default = { version: "2026.11.23", sha256: "622ed48023cac1daa52a3bf3a6ac38f03514de214b5f0fa069389fd0f6d17e5c" };

// src/main.ts
var import_electron4 = require("electron");
var import_node_crypto5 = require("node:crypto");
var import_promises15 = require("node:timers/promises");
var import_node_fs6 = require("node:fs");
var import_promises16 = require("node:fs/promises");
var import_node_path11 = require("node:path");
var import_node_url = require("node:url");

// src/tools.ts
var import_node_child_process = require("node:child_process");
var import_node_crypto = require("node:crypto");
var import_node_fs = require("node:fs");
var import_promises = require("node:fs/promises");

// src/youtube.ts
function videoId(input) {
  try {
    const url = new URL(input);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.port) return null;
    const id2 = url.hostname === "youtu.be" ? url.pathname.match(/^\/([^/]+)\/?$/)?.[1] : ["youtube.com", "www.youtube.com", "m.youtube.com"].includes(url.hostname) ? url.pathname === "/watch" ? url.searchParams.get("v") : url.pathname.match(/^\/shorts\/([^/]+)\/?$/)?.[1] : url.hostname === "music.youtube.com" && url.pathname === "/watch" ? url.searchParams.get("v") : null;
    return id2 && /^[\w-]{11}$/.test(id2) ? id2 : null;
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
  return new Promise((resolve2, reject) => {
    const child = (0, import_node_child_process.spawn)(exe, args, { windowsHide: true, cwd, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let pending2 = "";
    const stop = () => {
      if (!child.pid) return;
      const killer = (0, import_node_child_process.spawn)("taskkill.exe", ["/pid", String(child.pid), "/t", "/f"], { windowsHide: true, stdio: "ignore" });
      killer.on("error", () => child.kill());
      killer.on("close", (code2) => {
        if (code2 && child.exitCode === null) child.kill();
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
      pending2 += chunk;
      const lines = pending2.split(/\r?\n/);
      pending2 = lines.pop() ?? "";
      if (pending2.length > 65536) pending2 = "";
      lines.forEach(onLine);
    });
    child.stderr.setEncoding("utf8").on("data", (chunk) => {
      stderr = (stderr + chunk).slice(-6e3);
    });
    child.once("error", () => reject(new Failure("\uC2E4\uD589 \uB3C4\uAD6C\uB97C \uC5F4 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.")));
    child.once("close", (code2) => {
      signal.removeEventListener("abort", stop);
      if (signal.aborted) reject(signal.reason);
      else if (code2 === 0) resolve2(stdout);
      else reject(new Failure("\uBBF8\uB514\uC5B4 \uB3C4\uAD6C\uAC00 \uC791\uC5C5\uC744 \uC644\uB8CC\uD558\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4.", clean(stderr) || "\uC885\uB8CC \uCF54\uB4DC " + code2));
    });
  });
}
function canonical(url) {
  const id2 = videoId(url);
  if (!id2) throw new Failure("\uC9C0\uC6D0\uB418\uB294 \uB2E8\uC77C YouTube \uC601\uC0C1 \uB9C1\uD06C\uB97C \uC785\uB825\uD558\uC138\uC694.");
  return { id: id2, url: "https://www.youtube.com/watch?v=" + id2 };
}
function youtubeThumbnail(value, id2) {
  if (typeof value !== "string" || value.length > 2048) return;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash) return;
    if (url.hostname === "i.ytimg.com" && url.pathname.startsWith("/vi/" + id2 + "/") && /\.jpg$/i.test(url.pathname)) return url;
    if (url.hostname === "yt3.googleusercontent.com" && !url.search && /^\/[\w-]{20,400}=w\d{1,4}-h\d{1,4}(?:-[a-z0-9]+)*-rj$/i.test(url.pathname)) return url;
  } catch {
  }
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
  const tracks = Array.isArray(data.formats) ? data.formats : [];
  const formats = tracks.filter(
    (track) => !!track && typeof track === "object" && "format_id" in track && typeof track.format_id === "string"
  ).map(({ format_id, height, fps, dynamic_range, ext, vcodec, acodec, language_preference, filesize, filesize_approx }) => ({ format_id, height, fps, dynamic_range, ext, vcodec, acodec, language_preference, filesize, filesize_approx }));
  const videoFormats = formats.filter((item) => item.vcodec && item.vcodec !== "none" && Number.isInteger(item.height) && item.height > 0 && item.height <= 2160);
  const heights = [...new Set(videoFormats.map((item) => item.height))].sort((a, b) => b - a);
  const thumbnail = "https://i.ytimg.com/vi/" + target.id + "/hqdefault.jpg";
  const field2 = (value) => typeof value === "string" && value.trim() ? value.trim().slice(0, 250) : void 0;
  const artists = Array.isArray(data.artists) ? data.artists.map(field2).filter(Boolean).slice(0, 20).join(", ") : "";
  const music = { track: field2(data.track), artist: field2(artists) ?? field2(data.artist), album: field2(data.album) };
  const dimensions = (value) => typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 8192 ? value : void 0;
  const thumbnails = Array.isArray(data.thumbnails) ? data.thumbnails.slice(0, 75).flatMap((value) => {
    if (!value || typeof value !== "object") return [];
    const item = value;
    const url2 = youtubeThumbnail(item.url, target.id);
    return url2 ? [{ url: url2.href, width: dimensions(item.width), height: dimensions(item.height) }] : [];
  }) : [];
  return { music, thumbnails, video: {
    id: target.id,
    title: String(data.title ?? target.id),
    channel: String(data.channel ?? data.uploader ?? ""),
    duration: data.duration,
    thumbnail,
    heights,
    audio: formats.some((item) => item.acodec && item.acodec !== "none")
  }, formats };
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
async function localFile(path) {
  if (!/^[a-z]:[\\/]/i.test(path) || !(await (0, import_promises.stat)(path)).isFile()) throw new Failure("\uC77D\uC744 \uC218 \uC788\uB294 \uB85C\uCEEC \uD30C\uC77C\uC744 \uC120\uD0DD\uD558\uC138\uC694.");
  return path;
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
  peek(id2, version2) {
    if (!version2 || version2 !== this.version) return;
    const entry = this.entries.get(id2);
    if (entry && entry.expires > this.now()) return entry.value.video;
  }
  async get(url, version2, signal, refresh = false) {
    signal.throwIfAborted();
    const { id: id2, url: target } = canonical(url);
    if (this.version !== version2) {
      this.entries.clear();
      this.version = version2;
    }
    const entry = this.entries.get(id2);
    this.entries.delete(id2);
    if (!refresh && entry && entry.expires > this.now()) {
      this.entries.set(id2, entry);
      return { analysis: entry.value, cached: true };
    }
    const analysis = await this.analyze(target, signal);
    signal.throwIfAborted();
    if (version2 && version2 === this.version) {
      if (this.entries.size >= 32) this.entries.delete(this.entries.keys().next().value);
      this.entries.set(id2, { value: analysis, expires: this.now() + 5 * 6e4 });
    }
    return { analysis, cached: false };
  }
};

// src/local-work.ts
var import_promises2 = require("node:fs/promises");
var import_node_path = require("node:path");
async function ensureWorkDirectory(path) {
  await (0, import_promises2.mkdir)(path, { recursive: true });
  const info = await (0, import_promises2.lstat)(path);
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error("Invalid application work directory");
}
async function cleanWorkDirectories(root, names) {
  const info = await (0, import_promises2.lstat)(root).catch(() => void 0);
  if (!info?.isDirectory() || info.isSymbolicLink()) return;
  const entries = await (0, import_promises2.readdir)(root, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (entry.isDirectory() && !entry.isSymbolicLink() && names.test(entry.name)) {
      await (0, import_promises2.rm)((0, import_node_path.join)(root, entry.name), { recursive: true, force: true, maxRetries: 2 }).catch(() => {
      });
    }
  }
}

// src/yt-binary.ts
var import_promises3 = require("node:fs/promises");
var import_node_path2 = require("node:path");
var ytVersionPattern = /^\d{4}\.\d{2}\.\d{2}(?:\.\d{1,3})?$/;
var validHash = /^[a-f0-9]{64}$/;
async function versionAt(file, signal) {
  const version2 = (await run(file, ["--version"], signal)).trim();
  if (!ytVersionPattern.test(version2)) throw new Error("Unknown yt-dlp version");
  return version2;
}
async function bundledYtVersion(file, signal, receipt = typeof define_BUNDLED_YT_default === "undefined" ? null : define_BUNDLED_YT_default) {
  if (receipt && await digest(file, signal).catch(() => "") === receipt.sha256) return receipt.version;
  return versionAt(file, signal);
}
async function cachedYtVersions(folder) {
  const root = await (0, import_promises3.lstat)(folder).catch(() => void 0);
  if (!root?.isDirectory() || root.isSymbolicLink()) return [];
  const entries = await (0, import_promises3.readdir)(folder, { withFileTypes: true }).catch(() => []);
  return entries.filter((e) => e.isDirectory() && !e.isSymbolicLink() && ytVersionPattern.test(e.name)).map((e) => e.name).sort((a, b) => compareVersions(b, a));
}
async function cachedYtFile(folder, version2, signal) {
  if (!ytVersionPattern.test(version2)) return;
  const path = (0, import_node_path2.join)(folder, version2);
  const file = (0, import_node_path2.join)(path, "yt-dlp.exe");
  const [dir, info] = await Promise.all([(0, import_promises3.lstat)(path), (0, import_promises3.lstat)(file)]);
  if (!dir.isDirectory() || dir.isSymbolicLink() || !info.isFile() || info.isSymbolicLink()) return;
  const sha256 = (await (0, import_promises3.readFile)((0, import_node_path2.join)(path, "sha256"), "utf8")).trim();
  if (!validHash.test(sha256) || await digest(file, signal) !== sha256) return;
  const receiptPath = (0, import_node_path2.join)(path, "verified.json");
  const receipt = await (0, import_promises3.readFile)(receiptPath, "utf8").then(JSON.parse).catch(() => null);
  if (receipt?.version === version2 && receipt.sha256 === sha256) return file;
  if (await versionAt(file, signal) !== version2) return;
  await (0, import_promises3.writeFile)(receiptPath, JSON.stringify({ version: version2, sha256 }), { flag: "wx" }).catch(() => {
  });
  return file;
}
async function pruneCachedYt(folder, current, signal) {
  const older = (await cachedYtVersions(folder)).filter((version2) => compareVersions(version2, current) < 0);
  for (const version2 of older) {
    signal.throwIfAborted();
    if (await cachedYtFile(folder, version2, signal).catch(() => void 0)) {
      for (const obsolete of older.filter((candidate) => candidate !== version2)) {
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
      const [version2] = versions;
      const dest = (0, import_node_path2.join)(folder, version2);
      const present = await (0, import_promises3.lstat)(dest).catch(() => void 0);
      if (!present) await (0, import_promises3.rename)((0, import_node_path2.join)(backup, version2), dest).catch(() => {
      });
      else {
        const verified = await cachedYtFile(folder, version2, AbortSignal.timeout(1500)).catch(() => void 0);
        if (verified) await (0, import_promises3.rm)((0, import_node_path2.join)(backup, version2), { recursive: true, force: true }).catch(() => {
        });
      }
    }
    await (0, import_promises3.rmdir)(backup).catch(() => {
    });
  }
}

// src/media.ts
var import_node_fs2 = require("node:fs");
var import_promises5 = require("node:fs/promises");
var import_node_path4 = require("node:path");

// src/mp4.ts
var import_promises4 = require("node:fs/promises");
var import_node_path3 = require("node:path");
var safeInput = ["-protocol_whitelist", "file", "-format_whitelist", "mov,matroska,webm,avi,mpegts,mpeg,flv,ogg,mp3,wav,aac,flac,asf"];
var hasVideo = (track) => Boolean(track.vcodec && track.vcodec !== "none");
var hasAudio = (track) => Boolean(track.acodec && track.acodec !== "none");
var mp4Video = (codec = "") => /^(?:avc[13]|h264|hev1|hvc1|hevc|av01|av1|vp09|vp9)(?:\.|$)/.test(codec);
function selectTracks(formats, height) {
  const valid = formats.filter((track) => /^[a-zA-Z0-9_-]{1,64}$/.test(track.format_id));
  const videos = valid.filter((track) => hasVideo(track) && track.height === height);
  const best = videos.at(-1);
  if (!best) throw new Failure("\uC120\uD0DD\uD55C \uC601\uC0C1 \uD654\uC9C8\uC744 \uC0AC\uC6A9\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
  const peers = videos.filter((track) => track.fps === best.fps && (track.dynamic_range ?? "SDR") === (best.dynamic_range ?? "SDR"));
  const matching = peers.filter((track) => mp4Video(track.vcodec));
  const video = matching.findLast((track) => track.ext === "mp4") ?? matching.at(-1) ?? best;
  if (hasAudio(video)) return [video.format_id];
  const audios = valid.filter((track) => hasAudio(track) && !hasVideo(track));
  const defaultAudio = audios.at(-1);
  if (defaultAudio) {
    const audio = audios.findLast((track) => track.ext === "m4a" && /^mp4a(?:\.|$)/.test(track.acodec ?? "") && track.language_preference === defaultAudio.language_preference) ?? defaultAudio;
    return [video.format_id, audio.format_id];
  }
  return [(peers.findLast(hasAudio) ?? video).format_id];
}
function receiveProgress(line, report, ids) {
  if (!line.startsWith("MDPROGRESS|")) return;
  const [, id2, percent, speed, eta] = line.split("|");
  const parsed = Number.parseFloat(percent);
  const index = ids?.indexOf(id2) ?? 0;
  const total = ids?.length ?? 1;
  report({
    phase: "receiving",
    progress: Number.isFinite(parsed) && index >= 0 ? (index * 100 + parsed) / total : null,
    eta: index === total - 1 && /^\d+$/.test(eta) ? Number(eta) : null,
    speed: /^\s*[\d.]+\s*[KMGTP]?i?B\/s\s*$/i.test(speed) ? speed.trim() : ""
  });
}
var downloadProgress = [
  "--progress",
  "--newline",
  "--progress-template",
  "download:MDPROGRESS|%(info.format_id)s|%(progress._percent_str)s|%(progress._speed_str)s|%(progress.eta)s"
];
async function receiveMp4(url, ids, bin2, work, report, signal) {
  report({ phase: "receiving", progress: null, eta: null, speed: "" });
  await run(
    bin2.yt,
    [
      ...youtubeArgs(bin2.deno),
      "--ffmpeg-location",
      bin2.ffmpeg,
      ...downloadProgress,
      "--fixup",
      "never",
      "-f",
      ids.join(","),
      "-o",
      "track-%(format_id)s.%(ext)s",
      "--",
      canonical(url).url
    ],
    signal,
    (line) => receiveProgress(line, report, ids),
    work
  );
  const files = await (0, import_promises4.readdir)(work);
  return ids.map((id2) => {
    const matches = files.filter((file) => file.startsWith("track-" + id2 + ".") && /^[\w-]+\.(mp4|m4a|mkv|webm|opus|aac|mp3|ts|ogg|mov|flac)$/.test(file));
    if (matches.length !== 1) throw new Failure("\uBC1B\uC740 \uBBF8\uB514\uC5B4 \uC2A4\uD2B8\uB9BC\uC744 \uD655\uC778\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
    return (0, import_node_path3.join)(work, matches[0]);
  });
}
async function probe(file, bin2, signal) {
  return JSON.parse(await run(bin2.ffprobe, ["-v", "error", ...safeInput, "-show_streams", "-show_format", "-of", "json", file], signal));
}
function processingProgress(report, duration) {
  const start2 = Date.now();
  return (line) => {
    if (!line.startsWith("out_time_us=")) return;
    const position = Number(line.slice(12)) / 1e6;
    if (position > 0 && duration > 0) {
      const elapsed = (Date.now() - start2) / 1e3;
      report({
        progress: Math.min(99, position / duration * 100),
        eta: elapsed >= 2 ? Math.max(0, Math.round((duration - position) * elapsed / position)) : null,
        speed: elapsed > 0.3 ? (position / elapsed).toFixed(1) + "\xD7" : ""
      });
    }
  };
}
var gpuEncoders = ["h264_nvenc", "h264_qsv", "h264_amf"];
var gpuNames = { h264_nvenc: "NVIDIA NVENC", h264_qsv: "Intel Quick Sync", h264_amf: "AMD AMF" };
var gpuCache = /* @__PURE__ */ new Map();
function videoEncoder(encoder) {
  return ["-c:v", encoder, "-pix_fmt", "yuv420p", ...encoder === "libx264" ? ["-preset", "veryfast", "-threads:v", "2"] : []];
}
async function availableGpu(bin2, video, hdr, signal) {
  signal.throwIfAborted();
  const info = await (0, import_promises4.stat)(bin2.ffmpeg);
  const fps = video.r_frame_rate && /^[1-9]\d{0,6}\/[1-9]\d{0,6}$/.test(video.r_frame_rate) ? video.r_frame_rate : "60";
  const key = JSON.stringify([
    bin2.ffmpeg,
    info.size,
    info.mtimeMs,
    video.width,
    video.height,
    fps,
    video.codec_name,
    video.pix_fmt,
    video.field_order,
    hdr,
    video.color_space,
    video.color_primaries,
    video.color_transfer,
    video.color_range,
    "h264/yuv420p"
  ]);
  const cached = gpuCache.get(key);
  if (cached) return { encoder: cached, key };
  for (const encoder of gpuEncoders) {
    try {
      await run(
        bin2.ffmpeg,
        [
          "-nostdin",
          "-v",
          "error",
          "-f",
          "lavfi",
          "-i",
          "color=s=" + video.width + "x" + video.height + ":r=" + fps,
          "-frames:v",
          "2",
          ...videoEncoder(encoder),
          "-f",
          "null",
          "-"
        ],
        AbortSignal.any([signal, AbortSignal.timeout(4500)])
      );
      if (gpuCache.size >= 32) gpuCache.delete(gpuCache.keys().next().value);
      gpuCache.set(key, encoder);
      return { encoder, key };
    } catch {
      signal.throwIfAborted();
    }
  }
  return void 0;
}
var hdrFilters = "zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=2,zscale=t=bt709:m=bt709:r=limited,format=yuv420p";
var isKnownColor = (value) => Boolean(value && !["unknown", "unspecified", "reserved"].includes(value));
async function makeYoutubeMp4(files, options, bin2, work, report, signal, expectedHeight, durationHint = 0, onOutput) {
  report({ phase: "probing", progress: null, eta: null, speed: "" });
  const [source, separateAudio] = await Promise.all(files.map((file) => probe(file, bin2, signal)));
  const video = source.streams.find((stream) => stream.codec_type === "video" && !stream.disposition?.attached_pic);
  const audio = (separateAudio ?? source).streams.find((stream) => stream.codec_type === "audio");
  if (!video || separateAudio && !audio || expectedHeight !== void 0 && video.height !== expectedHeight) {
    throw new Failure("\uC120\uD0DD\uD55C \uD574\uC0C1\uB3C4 \uB610\uB294 \uC74C\uC6D0 \uC2A4\uD2B8\uB9BC\uC744 \uD655\uC778\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
  }
  const hdr = ["smpte2084", "arib-std-b67"].includes(video.color_transfer ?? "");
  const dolby = video.side_data_list?.some((data) => /dovi|dolby vision/i.test(data.side_data_type));
  const compatible = options.mode === "compatible";
  const encodeVideo = compatible && (video.codec_name !== "h264" || video.pix_fmt !== "yuv420p" || hdr || dolby);
  const outputQuality = (stream, highRange) => {
    if (!stream.height || !onOutput) return;
    const parseRate = (rate) => {
      const [a, b] = (rate ?? "").split("/").map(Number);
      const fps = a / (b ?? 1);
      return Number.isFinite(fps) && fps > 0 ? fps : void 0;
    };
    onOutput({ height: stream.height, fps: parseRate(stream.avg_frame_rate) ?? parseRate(stream.r_frame_rate), hdr: highRange });
  };
  const encodeAudio = Boolean(audio && (compatible ? audio.codec_name !== "aac" : !["aac", "alac", "mp3", "opus", "ac3", "eac3"].includes(audio.codec_name)));
  if (!compatible && !mp4Video(video.codec_name)) {
    throw new Failure("\uC6D0\uBCF8 \uC601\uC0C1 \uCF54\uB371\uC744 MP4\uC5D0 \uBCF4\uC874\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4. \uD638\uD658\uC131 \uC6B0\uC120 \uBAA8\uB4DC\uB97C \uC120\uD0DD\uD558\uC138\uC694.");
  }
  if (encodeVideo && (!video.width || !video.height || video.width % 2 || video.height % 2)) {
    throw new Failure("\uD574\uC0C1\uB3C4\uB97C \uADF8\uB300\uB85C \uC720\uC9C0\uD558\uBA74\uC11C H.264 8\uBE44\uD2B8\uB85C \uBCC0\uD658\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
  }
  if (encodeVideo && (hdr && (!isKnownColor(video.color_primaries) || !isKnownColor(video.color_space)) || dolby && !hdr)) {
    throw new Failure("HDR \uC0C9\uC0C1 \uC815\uBCF4\uB97C \uD574\uC11D\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4. \uC6D0\uBCF8 \uC720\uC9C0 \uBAA8\uB4DC\uB97C \uC120\uD0DD\uD558\uC138\uC694.");
  }
  if (files.length === 1 && !encodeVideo && !encodeAudio && /\.mp4$/i.test(files[0]) && source.format?.format_name?.split(",").includes("mp4") && source.streams.every((stream) => stream === video || stream === audio)) {
    outputQuality(video, hdr || Boolean(dolby));
    return files[0];
  }
  const result = (0, import_node_path3.join)(work, "result.mp4");
  const duration = Number(source.format?.duration ?? durationHint);
  const phase = encodeVideo ? encodeAudio ? "encoding_both" : "encoding_video" : encodeAudio ? "encoding_audio" : "merging";
  const hdrNotice = encodeVideo && hdr ? "HDR\uC744 SDR\uB85C \uBCC0\uD658\uD569\uB2C8\uB2E4." : "";
  let notice = hdrNotice;
  let gpu;
  let gpuKey;
  if (encodeVideo && options.gpu) {
    report({ phase: "checking_gpu", notice: hdrNotice });
    const available = await availableGpu(bin2, video, hdr, signal);
    gpu = available?.encoder;
    gpuKey = available?.key;
    const gpuNotice = gpu ? gpuNames[gpu] + "\uB85C \uC778\uCF54\uB529\uD569\uB2C8\uB2E4." : "\uC0AC\uC6A9 \uAC00\uB2A5\uD55C GPU \uC778\uCF54\uB354\uAC00 \uC5C6\uC5B4 CPU\uB85C \uCC98\uB9AC\uD569\uB2C8\uB2E4.";
    notice = [hdrNotice, gpuNotice].filter(Boolean).join(" ");
  }
  const mux = async (encoder) => {
    report({ phase, progress: 0, eta: null, speed: "", notice });
    const maps = ["-map", "0:" + video.index, ...audio ? ["-map", (separateAudio ? "1:" : "0:") + audio.index] : []];
    const codecs = encodeVideo || encodeAudio ? [...encodeVideo ? [
      ...videoEncoder(encoder ?? "libx264"),
      "-fps_mode",
      "passthrough",
      ...hdr ? ["-vf", hdrFilters, "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", "-color_range", "tv"] : []
    ] : ["-c:v", "copy"], ...audio ? ["-c:a", encodeAudio ? "aac" : "copy"] : []] : ["-c", "copy"];
    await run(
      bin2.ffmpeg,
      [
        "-nostdin",
        "-v",
        "error",
        "-filter_threads",
        "1",
        ...files.flatMap((file) => [...safeInput, "-i", file]),
        ...maps,
        ...codecs,
        "-progress",
        "pipe:1",
        "-nostats",
        result
      ],
      signal,
      processingProgress(report, duration),
      work
    );
  };
  try {
    await mux(gpu);
  } catch (error) {
    signal.throwIfAborted();
    if (!gpu) {
      if (!compatible) throw new Failure(
        "\uC601\uC0C1 \uC6D0\uBCF8\uC744 \uC720\uC9C0\uD55C MP4\uB97C \uB9CC\uB4E4 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4. \uD638\uD658\uC131 \uC6B0\uC120 \uBAA8\uB4DC\uB97C \uC120\uD0DD\uD558\uC138\uC694.",
        error instanceof Failure ? error.detail : void 0
      );
      throw error;
    }
    if (gpuKey) gpuCache.delete(gpuKey);
    await (0, import_promises4.rm)(result, { force: true });
    notice = [hdrNotice, "GPU \uC778\uCF54\uB529\uC5D0 \uC2E4\uD328\uD574 CPU\uB85C \uB2E4\uC2DC \uCC98\uB9AC\uD569\uB2C8\uB2E4."].filter(Boolean).join(" ");
    await mux();
  }
  signal.throwIfAborted();
  if (!(await (0, import_promises4.stat)(result)).size) throw new Failure("\uC0DD\uC131\uB41C \uD30C\uC77C\uC774 \uBE44\uC5B4 \uC788\uC2B5\uB2C8\uB2E4.");
  if (!encodeVideo) {
    const output = (await probe(result, bin2, signal)).streams.find((stream) => stream.codec_type === "video");
    const fields = ["codec_name", "width", "height", "pix_fmt", "color_transfer", "color_primaries", "color_space", "color_range"];
    if (!output || fields.some((field2) => isKnownColor(String(video[field2] ?? "")) && output[field2] !== video[field2]) || dolby && !output.side_data_list?.some((data) => /dovi|dolby vision/i.test(data.side_data_type))) {
      throw new Failure("\uC6D0\uBCF8 \uC601\uC0C1\uC758 \uCF54\uB371 \uB610\uB294 \uC0C9\uC0C1 \uC815\uBCF4\uB97C \uBCF4\uC874\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4. \uD638\uD658\uC131 \uC6B0\uC120 \uBAA8\uB4DC\uB97C \uC120\uD0DD\uD558\uC138\uC694.");
    }
    outputQuality(output, hdr || Boolean(dolby));
  } else {
    outputQuality(video, false);
  }
  return result;
}

// src/media.ts
var videoQualities = ["2160", "1440", "1080", "720", "480", "360"];
var qualities = { mp3: ["128", "192", "256", "320"], mp4: ["best", "original", ...videoQualities] };
function safeName(name) {
  const stem = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim().replace(/[. ]+$/, "").slice(0, 120).replace(/[. ]+$/, "");
  if (!stem) return "\uBBF8\uB514\uC5B4";
  return /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i.test(stem) ? "_" + stem : stem;
}
async function freeSpace(folder, bytes = 0) {
  const disk = await (0, import_promises5.statfs)(folder);
  const minimum = 256 * 1024 * 1024 + bytes;
  if (disk.bavail * disk.bsize < minimum) {
    throw new Failure("\uC800\uC7A5 \uACF5\uAC04\uC774 \uBD80\uC871\uD569\uB2C8\uB2E4. \uC774 \uC791\uC5C5\uC5D0\uB294 \uC5EC\uC720 \uACF5\uAC04\uC774 \uC57D " + Math.ceil(minimum / 1048576) + " MiB \uD544\uC694\uD569\uB2C8\uB2E4.");
  }
}
async function mediaSpace(work, output, sourceBytes, resultBytes) {
  await freeSpace(work, sourceBytes + resultBytes);
  if (output) {
    const [source, target] = await Promise.all([(0, import_promises5.stat)(work), (0, import_promises5.stat)(output)]);
    if (source.dev !== target.dev) await freeSpace(output, resultBytes);
  }
}
async function render(input, bin2, work, report, signal, options = {}) {
  let file = input.input;
  let duration = 0;
  if (input.source === "youtube") {
    report({ phase: "analyzing", progress: null, eta: null, speed: "" });
    const load2 = (refresh = false) => {
      const deadline = AbortSignal.any([signal, AbortSignal.timeout(35e3)]);
      return options.analysis?.(input.input, deadline, refresh) ?? inspect(input.input, bin2.yt, bin2.deno, deadline).then((analysis) => ({ analysis, cached: false }));
    };
    const entry = await load2();
    options.onVideo?.(entry.analysis.video);
    duration = entry.analysis.video.duration;
    if (input.format === "mp4") {
      const receive = async (analysis, destination) => {
        const height = input.quality === "best" ? analysis.video.heights[0] : Number(input.quality);
        const ids = selectTracks(analysis.formats, height);
        const sizes = ids.map((id2) => {
          const format = analysis.formats.find((track) => track.format_id === id2);
          return format?.filesize ?? format?.filesize_approx;
        });
        if (sizes.every((size) => typeof size === "number" && Number.isSafeInteger(size) && size > 0)) {
          const total = sizes.reduce((sum, size) => sum + size, 0);
          if (Number.isSafeInteger(total * 2)) await mediaSpace(destination, options.outputFolder, total, total);
        }
        const files = await receiveMp4(input.input, ids, bin2, destination, report, signal);
        return { files, height, destination, duration: analysis.video.duration };
      };
      const received = await receive(entry.analysis, work).catch(async (error) => {
        signal.throwIfAborted();
        if (!entry.cached || !(error instanceof Failure) || !(/선택한 영상 화질을 사용할 수 없습니다/.test(error.message) || /requested format is not available/i.test(error.detail ?? ""))) throw error;
        report({ phase: "analyzing", progress: null, eta: null, speed: "" });
        const { analysis } = await load2(true);
        options.onVideo?.(analysis.video);
        const retry = await (0, import_promises5.mkdtemp)((0, import_node_path4.join)(work, "refresh-"));
        return receive(analysis, retry);
      });
      return makeYoutubeMp4(received.files, input, bin2, received.destination, report, signal, received.height, received.duration, options.onOutput);
    }
    const audioEntry = !entry.analysis.video.audio && entry.cached ? await load2(true) : entry;
    if (!audioEntry.analysis.video.audio) throw new Failure("\uC624\uB514\uC624 \uC2A4\uD2B8\uB9BC\uC774 \uC5C6\uC2B5\uB2C8\uB2E4.");
    options.onMusic?.(audioEntry.analysis);
    report({ phase: "receiving", progress: null, eta: null, speed: "" });
    await run(
      bin2.yt,
      [
        ...youtubeArgs(bin2.deno),
        "--ffmpeg-location",
        bin2.ffmpeg,
        ...downloadProgress,
        "-f",
        "bestaudio/best",
        "-o",
        "source.%(ext)s",
        "--",
        canonical(input.input).url
      ],
      signal,
      (line) => receiveProgress(line, report),
      work
    );
    const sources = (await (0, import_promises5.readdir)(work)).filter((entry2) => /^source\.(mkv|webm|m4a|mp4|opus|aac|mp3)$/.test(entry2));
    if (sources.length !== 1) throw new Failure("\uBC1B\uC740 \uBBF8\uB514\uC5B4 \uD30C\uC77C\uC744 \uD655\uC778\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
    file = (0, import_node_path4.join)(work, sources[0]);
  }
  report({ phase: "probing", progress: null, eta: null, speed: "" });
  const probe2 = JSON.parse(await run(bin2.ffprobe, [
    "-v",
    "error",
    ...safeInput,
    "-show_entries",
    "stream=codec_type,codec_name,height,pix_fmt:stream_disposition=attached_pic:format=duration",
    "-of",
    "json",
    file
  ], signal));
  const audio = probe2.streams?.find((stream) => stream.codec_type === "audio");
  const video = probe2.streams?.find((stream) => stream.codec_type === "video" && !stream.disposition?.attached_pic);
  if (input.format === "mp3" && !audio) throw new Failure("\uC624\uB514\uC624 \uD2B8\uB799\uC774 \uC5C6\uC2B5\uB2C8\uB2E4.");
  if (input.format === "mp4" && !video) throw new Failure("\uC601\uC0C1 \uD2B8\uB799\uC774 \uC5C6\uC2B5\uB2C8\uB2E4.");
  duration = Number(probe2.format?.duration ?? duration);
  if (video && input.source === "youtube" && input.format === "mp3" && duration > 0) options.onMusicVideo?.(file, duration);
  if (input.format === "mp3" && Number.isFinite(duration) && duration > 0) {
    await mediaSpace(work, options.outputFolder, 0, Math.ceil(duration * Number(input.quality) * 125) + 65536);
  }
  const result = (0, import_node_path4.join)(work, "result." + input.format);
  const vf = input.quality === "original" ? "pad=ceil(iw/2)*2:ceil(ih/2)*2" : "scale=-2:'max(2,trunc(min(ih," + input.quality + ")/2)*2)'";
  const args = input.format === "mp3" ? ["-map", "0:a:0", "-vn", "-c:a", "libmp3lame", "-b:a", input.quality + "k"] : ["-map", "0:V:0", "-map", "0:a:0?", "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-vf", vf, "-c:a", "aac"];
  report({ phase: input.format === "mp3" ? "encoding_audio" : "converting", progress: 0, eta: null, speed: "" });
  await run(
    bin2.ffmpeg,
    [
      "-nostdin",
      "-v",
      "error",
      "-filter_threads",
      "1",
      "-threads",
      "2",
      ...safeInput,
      "-i",
      file,
      ...args,
      "-threads",
      "2",
      "-map_metadata",
      "-1",
      "-map_chapters",
      "-1",
      "-progress",
      "pipe:1",
      "-nostats",
      result
    ],
    signal,
    processingProgress(report, duration),
    work
  );
  signal.throwIfAborted();
  if (!(await (0, import_promises5.stat)(result)).size) throw new Failure("\uC0DD\uC131\uB41C \uD30C\uC77C\uC774 \uBE44\uC5B4 \uC788\uC2B5\uB2C8\uB2E4.");
  return result;
}
async function publish(file, folder, stem, format, signal) {
  for (let n = 0; n < 1e4; n++) {
    const name = safeName(stem) + (n ? " (" + n + ")" : "") + "." + format;
    const path = (0, import_node_path4.join)(folder, name);
    signal.throwIfAborted();
    try {
      try {
        await (0, import_promises5.link)(file, path);
      } catch (error) {
        if (!["EXDEV", "EPERM", "EACCES", "ENOTSUP", "EOPNOTSUPP", "ENOSYS", "EINVAL"].includes(error.code ?? "")) throw error;
        signal.throwIfAborted();
        await freeSpace(folder, (await (0, import_promises5.stat)(file)).size);
        await (0, import_promises5.copyFile)(file, path, import_node_fs2.constants.COPYFILE_EXCL);
      }
    } catch (error) {
      if (error.code === "EEXIST") continue;
      throw error;
    }
    if (signal.aborted) {
      await (0, import_promises5.rm)(path, { force: true });
      signal.throwIfAborted();
    }
    return { name, path };
  }
  throw new Failure("\uC0AC\uC6A9\uD560 \uC218 \uC788\uB294 \uD30C\uC77C \uC774\uB984\uC744 \uCC3E\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4.");
}

// src/updater.ts
var import_electron = require("electron");
var import_node_child_process2 = require("node:child_process");
var import_node_fs4 = require("node:fs");
var import_promises8 = require("node:fs/promises");
var import_node_path6 = require("node:path");

// src/releases.ts
var import_node_crypto2 = require("node:crypto");
var import_node_fs3 = require("node:fs");
var import_promises6 = require("node:fs/promises");
var import_node_path5 = require("node:path");
var import_node_stream = require("node:stream");
var import_promises7 = require("node:stream/promises");

// src/release-key.ts
var releasePublicKey = "MCowBQYDK2VwAyEASv+YTfr2e+hFrGuPsuUZ7aV+wi3PiRdTZqbqFB8F2o8=";

// src/releases.ts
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
function parseManifest(data, signature, version2, key = releasePublicKey) {
  if (signature.byteLength !== 64 || !(0, import_node_crypto2.verify)(null, data, (0, import_node_crypto2.createPublicKey)({ key: Buffer.from(key, "base64"), format: "der", type: "spki" }), signature)) {
    throw new Failure("\uC5C5\uB370\uC774\uD2B8 \uB9E4\uB2C8\uD398\uC2A4\uD2B8 \uC11C\uBA85\uC774 \uC62C\uBC14\uB974\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.");
  }
  const manifest = JSON.parse(data.toString("utf8"));
  if (!manifest || manifest.schema !== 1 || !appVersion.test(version2) || manifest.version !== version2 || typeof manifest.notes !== "string" || manifest.notes.length > 8e3) throw new Failure("\uC5C5\uB370\uC774\uD2B8 \uBC84\uC804 \uC815\uBCF4\uB97C \uAC80\uC99D\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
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
  const version2 = release.tag_name.slice(1);
  if (!release.tag_name.startsWith("v") || !appVersion.test(version2)) throw new Failure("\uD504\uB85C\uADF8\uB7A8 \uC548\uC815 \uBC84\uC804\uC744 \uD655\uC778\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
  if (compareVersions(version2, current) <= 0) return { version: version2 };
  const readAsset = (name, max) => read(releaseAsset(appRepo, release.tag_name, name), signal, max, true);
  const [data, signature] = await Promise.all([readAsset("update.json", 32e3), readAsset("update.json.sig", 64)]);
  const manifest = parseManifest(data, signature, version2);
  for (const file of Object.values(manifest.assets)) {
    if (!release.assets.some((asset) => asset.name === file.name && asset.size === file.bytes)) {
      throw new Failure("\uACF5\uAC1C \uB9B4\uB9AC\uC2A4\uC640 \uC11C\uBA85\uB41C \uD30C\uC77C \uC815\uBCF4\uAC00 \uC77C\uCE58\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.");
    }
  }
  return { version: version2, manifest };
}
async function checkYtRelease(signal) {
  const release = await latest(ytRepo, signal);
  const version2 = release.tag_name;
  const bytes = release.assets.find((asset) => asset.name === "yt-dlp.exe")?.size;
  if (!ytVersion.test(version2) || !bytes || !Number.isSafeInteger(bytes) || bytes < 0 || bytes > 8e7) {
    throw new Failure("\uACF5\uC2DD yt-dlp \uC548\uC815 \uBC84\uC804\uC744 \uD655\uC778\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
  }
  return { version: version2, bytes };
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
    await (0, import_promises7.pipeline)(import_node_stream.Readable.fromWeb(body), async function* (source) {
      for await (const chunk of source) {
        stage.refresh();
        offset += chunk.length;
        if (offset > file.bytes) throw new Failure("\uC5C5\uB370\uC774\uD2B8 \uD30C\uC77C\uC774 \uC2B9\uC778\uB41C \uD06C\uAE30\uB97C \uCD08\uACFC\uD588\uC2B5\uB2C8\uB2E4.");
        hash.update(chunk);
        progress(Math.min(99, Math.floor(100 * offset / file.bytes)));
        yield chunk;
      }
    }, (0, import_node_fs3.createWriteStream)(path, { flags: "wx" }), { signal: transfer });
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
async function downloadApp(version2, file, path, signal, progress) {
  await downloadVerified(releaseAsset(appRepo, "v" + version2, file.name), path, file, signal, progress);
}
async function installYt(release, folder, signal, progress) {
  if (!ytVersionPattern.test(release.version)) throw new Failure("\uACF5\uC2DD yt-dlp \uBC84\uC804\uC774 \uC62C\uBC14\uB974\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.");
  const name = "yt-dlp.exe";
  const sums = (await read(
    releaseAsset(ytRepo, release.version, "SHA2-256SUMS"),
    AbortSignal.any([signal, AbortSignal.timeout(1e4)]),
    32e3,
    true
  )).toString();
  const expected = sums.match(/^([a-f0-9]{64})\s+\*?yt-dlp\.exe\s*$/im)?.[1]?.toLowerCase();
  if (!expected) throw new Failure("yt-dlp \uACF5\uC2DD SHA-256\uC744 \uD655\uC778\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
  await ensureWorkDirectory(folder);
  const stage = await (0, import_promises6.mkdtemp)((0, import_node_path5.join)(folder, ".yt-"));
  const dest = (0, import_node_path5.join)(folder, release.version);
  try {
    const candidate = (0, import_node_path5.join)(stage, name);
    await downloadVerified(
      releaseAsset(ytRepo, release.version, name),
      candidate,
      { name, bytes: release.bytes, sha256: expected },
      signal,
      progress,
      { response: 1e4, idle: 3e4, total: 5 * 6e4 }
    );
    if ((await run(candidate, ["--version"], AbortSignal.any([signal, AbortSignal.timeout(5e3)]))).trim() !== release.version) {
      throw new Failure("\uC0C8 yt-dlp \uBC84\uC804 \uC2E4\uD589 \uAC80\uC0AC\uC5D0 \uC2E4\uD328\uD588\uC2B5\uB2C8\uB2E4.");
    }
    await (0, import_promises6.writeFile)((0, import_node_path5.join)(stage, "sha256"), expected, { flag: "wx" });
    await (0, import_promises6.writeFile)((0, import_node_path5.join)(stage, "verified.json"), JSON.stringify({ version: release.version, sha256: expected }), { flag: "wx" });
    signal.throwIfAborted();
    const existing = await (0, import_promises6.lstat)(dest).catch((error) => {
      if (error.code !== "ENOENT") throw error;
      return void 0;
    });
    if (!existing) {
      await (0, import_promises6.rename)(stage, dest);
    } else {
      if (!existing.isDirectory() || existing.isSymbolicLink()) throw new Failure("yt-dlp \uBC84\uC804 \uD3F4\uB354\uB97C \uAC80\uC99D\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
      const previous = (0, import_node_path5.join)(dest, name);
      const previousInfo = await (0, import_promises6.lstat)(previous).catch(() => void 0);
      if (previousInfo?.isFile() && !previousInfo.isSymbolicLink() && await digest(previous, signal).catch(() => null) === expected) return previous;
      signal.throwIfAborted();
      const backup = await (0, import_promises6.mkdtemp)((0, import_node_path5.join)(folder, ".yt-old-"));
      const saved = (0, import_node_path5.join)(backup, release.version);
      await (0, import_promises6.rename)(dest, saved);
      try {
        await (0, import_promises6.rename)(stage, dest);
      } catch (error) {
        await (0, import_promises6.rename)(saved, dest).catch(() => {
        });
        throw error;
      }
      await (0, import_promises6.rm)(backup, { recursive: true, force: true }).catch(() => {
      });
    }
    return (0, import_node_path5.join)(dest, name);
  } finally {
    await (0, import_promises6.rm)(stage, { recursive: true, force: true }).catch(() => {
    });
  }
}
var releasePage = "https://github.com/" + appRepo + "/releases/latest";

// src/updater.ts
async function distribution() {
  if (process.env.PORTABLE_EXECUTABLE_FILE) return "portable";
  if (!import_electron.app.isPackaged || process.platform !== "win32") return "manual";
  const actual = (await (0, import_promises8.realpath)(process.execPath)).toLowerCase();
  const deadline = AbortSignal.timeout(3e3);
  const registry = (0, import_node_path6.join)(process.env.SystemRoot ?? "C:\\Windows", "System32", "reg.exe");
  const entries = await Promise.all(["HKCU", "HKLM"].map(async (hive) => {
    const result = await run(registry, [
      "query",
      hive + "\\Software\\MediaDownloader\\DesktopInstaller",
      "/v",
      "InstallFolder",
      "/reg:64"
    ], deadline).catch(() => "");
    const folder = result.match(/^\s*InstallFolder\s+REG_SZ\s+(.+)$/im)?.[1]?.trim();
    return folder ? (await (0, import_promises8.realpath)((0, import_node_path6.join)(folder, "Media Downloader.exe")).catch(() => "")).toLowerCase() : "";
  }));
  return entries.includes(actual) ? "installed" : "manual";
}
var Updater = class {
  constructor(bin2, settings2, changed) {
    this.bin = bin2;
    this.settings = settings2;
    this.changed = changed;
    this.folder = (0, import_node_path6.join)(import_electron.app.getPath("userData"), "updates");
    this.staging = (0, import_node_path6.join)(import_electron.app.getPath("userData"), "app-updates");
    this.state = {
      theme: settings2.theme,
      versions: { \uC571: import_electron.app.getVersion() },
      message: "\uD504\uB85C\uADF8\uB7A8\uC744 \uC900\uBE44\uD558\uACE0 \uC788\uC2B5\uB2C8\uB2E4.",
      progress: null,
      busy: false,
      canSkip: false
    };
  }
  bin;
  settings;
  changed;
  state;
  stop;
  offerFile;
  folder;
  staging;
  statusFile = (0, import_node_path6.join)(import_electron.app.getPath("userData"), "update-status.json");
  snapshot() {
    return { ...this.state, theme: this.settings.theme };
  }
  report(value) {
    this.state = { ...this.state, ...value };
    this.changed(this.snapshot());
  }
  skip() {
    this.stop?.abort();
  }
  dismiss() {
    this.report({ offer: void 0 });
    this.offerFile = void 0;
  }
  async cleanStaging() {
    try {
      const saved = JSON.parse(await (0, import_promises8.readFile)(this.statusFile, "utf8"));
      this.report({
        checkedAt: typeof saved.checkedAt === "string" && Number.isFinite(Date.parse(saved.checkedAt)) ? saved.checkedAt : void 0,
        latestApp: typeof saved.latestApp === "string" && /^\d{1,5}(?:\.\d{1,5}){2}$/.test(saved.latestApp) ? saved.latestApp : void 0,
        latestYt: typeof saved.latestYt === "string" && /^\d{4}\.\d{2}\.\d{2}(?:\.\d{1,3})?$/.test(saved.latestYt) ? saved.latestYt : void 0
      });
    } catch {
    }
    await Promise.all([
      recoverCachedYt(this.folder).then(() => cleanWorkDirectories(this.folder, /^\.yt-[a-z0-9]{6}$/i)),
      cleanWorkDirectories(this.staging, /^\.app-[a-z0-9]{6}$/i)
    ]);
  }
  async saveCheck() {
    const { checkedAt, latestApp, latestYt } = this.state;
    const temporary = this.statusFile + ".partial";
    await (0, import_promises8.writeFile)(temporary, JSON.stringify({ checkedAt, latestApp, latestYt }), "utf8");
    await (0, import_promises8.rename)(temporary, this.statusFile);
  }
  async check(manual, refreshTools, outcome) {
    if (this.stop) throw new Failure("\uC5C5\uB370\uC774\uD2B8\uB97C \uD655\uC778\uD558\uACE0 \uC788\uC2B5\uB2C8\uB2E4.");
    const controller = this.stop = new AbortController();
    const signal = controller.signal;
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(5e3)]);
    this.dismiss();
    this.report({
      busy: true,
      canSkip: true,
      progress: null,
      notice: outcome === "failed" ? "\uD504\uB85C\uADF8\uB7A8 \uC5C5\uB370\uC774\uD2B8\uAC00 \uC644\uB8CC\uB418\uC9C0 \uC54A\uC544 \uC774\uC804 \uBC84\uC804\uC73C\uB85C \uC2E4\uD589\uD588\uC2B5\uB2C8\uB2E4." : outcome === "success" ? "\uD504\uB85C\uADF8\uB7A8 \uC5C5\uB370\uC774\uD2B8\uB97C \uC644\uB8CC\uD588\uC2B5\uB2C8\uB2E4." : void 0,
      message: "\uCD5C\uC2E0 \uBC84\uC804\uACFC \uC2E4\uD589 \uB3C4\uAD6C\uB97C \uD655\uC778\uD558\uACE0 \uC788\uC2B5\uB2C8\uB2E4."
    });
    const probe2 = async (file, arg) => (await run(file, [arg], deadline).catch(() => "\uC2E4\uD589\uD560 \uC218 \uC5C6\uC74C")).split(/\r?\n/)[0];
    try {
      const [appRelease, ytRelease, versions] = await Promise.all([
        manual || this.settings.checkAppUpdates && outcome !== "failed" ? checkAppRelease(import_electron.app.getVersion(), deadline).catch(() => null) : void 0,
        manual || this.settings.autoUpdateYt ? checkYtRelease(deadline).catch(() => null) : void 0,
        Promise.all([
          refreshTools(deadline).catch(() => "\uC2E4\uD589\uD560 \uC218 \uC5C6\uC74C"),
          probe2(this.bin.ffmpeg, "-version"),
          probe2(this.bin.ffprobe, "-version"),
          probe2(this.bin.deno, "--version")
        ])
      ]);
      const result = { \uC571: import_electron.app.getVersion(), "yt-dlp": versions[0], FFmpeg: versions[1], FFprobe: versions[2], Deno: versions[3] };
      this.report({
        versions: result,
        latestApp: appRelease?.version ?? this.state.latestApp,
        latestYt: ytRelease?.version ?? this.state.latestYt,
        checkedAt: appRelease !== void 0 || ytRelease !== void 0 ? (/* @__PURE__ */ new Date()).toISOString() : this.state.checkedAt
      });
      if (appRelease !== void 0 || ytRelease !== void 0) await this.saveCheck().catch(() => {
      });
      signal.throwIfAborted();
      if (ytRelease && (result["yt-dlp"] === "\uC2E4\uD589\uD560 \uC218 \uC5C6\uC74C" || compareVersions(ytRelease.version, result["yt-dlp"]) > 0)) {
        this.report({ message: "yt-dlp \uC5C5\uB370\uC774\uD2B8\uB97C \uB2E4\uC6B4\uB85C\uB4DC\uD558\uACE0 \uC788\uC2B5\uB2C8\uB2E4." });
        try {
          await ensureWorkDirectory(this.folder);
          await freeSpace(this.folder, ytRelease.bytes);
          this.bin.yt = await installYt(ytRelease, this.folder, signal, (progress) => this.report({ progress }));
          this.bin.ytVersion = ytRelease.version;
          this.report({ versions: { ...result, "yt-dlp": ytRelease.version }, notice: "yt-dlp\uB97C \uC5C5\uB370\uC774\uD2B8\uD588\uC2B5\uB2C8\uB2E4." });
          await pruneCachedYt(this.folder, ytRelease.version, AbortSignal.timeout(3e3)).catch(() => {
          });
        } catch (error) {
          this.report({ notice: error instanceof Failure ? error.message : "yt-dlp \uC5C5\uB370\uC774\uD2B8\uB97C \uC644\uB8CC\uD558\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4. \uAE30\uC874 \uBC84\uC804\uC73C\uB85C \uACC4\uC18D\uD569\uB2C8\uB2E4." });
        }
      }
      signal.throwIfAborted();
      if (appRelease?.manifest) {
        const mode = await distribution().catch(() => "manual");
        signal.throwIfAborted();
        const { manifest } = appRelease;
        this.offerFile = manifest.assets[mode === "portable" ? "portable" : "installed"];
        this.report({ offer: { version: manifest.version, notes: manifest.notes, bytes: this.offerFile.bytes, mode } });
      }
      if (!this.state.notice) this.report({ notice: appRelease === null || ytRelease === null ? "\uC77C\uBD80 \uCD5C\uC2E0 \uBC84\uC804\uC744 \uD655\uC778\uD558\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4. \uAE30\uC874 \uBC84\uC804\uC73C\uB85C \uACC4\uC18D\uD569\uB2C8\uB2E4." : this.state.offer ? void 0 : "\uC0AC\uC6A9 \uAC00\uB2A5\uD55C \uC5C5\uB370\uC774\uD2B8\uAC00 \uC5C6\uC2B5\uB2C8\uB2E4." });
    } catch (error) {
      this.report({ notice: signal.aborted ? "\uC5C5\uB370\uC774\uD2B8 \uD655\uC778\uC744 \uAC74\uB108\uB6F0\uC5C8\uC2B5\uB2C8\uB2E4." : "\uC5C5\uB370\uC774\uD2B8\uB97C \uD655\uC778\uD558\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4. \uAE30\uC874 \uBC84\uC804\uC73C\uB85C \uACC4\uC18D\uD569\uB2C8\uB2E4." });
    } finally {
      this.stop = void 0;
      this.report({ busy: false, canSkip: false, progress: null, message: "Media Downloader\uB97C \uC2DC\uC791\uD558\uACE0 \uC788\uC2B5\uB2C8\uB2E4." });
    }
  }
  async apply(owner, beforeHandoff, exitForInstaller) {
    const { offer } = this.state;
    const file = this.offerFile;
    if (!offer || !file || this.stop) throw new Failure("\uC0AC\uC6A9 \uAC00\uB2A5\uD55C \uC5C5\uB370\uC774\uD2B8\uAC00 \uC5C6\uC2B5\uB2C8\uB2E4.");
    if (offer.mode === "manual") {
      await import_electron.shell.openExternal(releasePage);
      this.dismiss();
      return;
    }
    const controller = this.stop = new AbortController();
    let work;
    let handoff = false;
    try {
      let target;
      if (offer.mode === "portable") {
        const extension = ".exe";
        const destination = await import_electron.dialog.showSaveDialog(owner, {
          title: "\uC0C8 \uD3EC\uD130\uBE14 \uD30C\uC77C \uC800\uC7A5",
          defaultPath: (0, import_node_path6.join)(import_electron.app.getPath("downloads"), "Media-Downloader-Portable-" + offer.version + extension),
          filters: [{ name: "Windows \uC2E4\uD589 \uD30C\uC77C", extensions: ["exe"] }]
        });
        if (destination.canceled || !destination.filePath) {
          this.dismiss();
          return;
        }
        target = destination.filePath;
      }
      this.report({ busy: true, canSkip: true, progress: null, notice: void 0, message: "Media Downloader \uC5C5\uB370\uC774\uD2B8\uB97C \uB2E4\uC6B4\uB85C\uB4DC\uD558\uACE0 \uC788\uC2B5\uB2C8\uB2E4." });
      await ensureWorkDirectory(this.staging);
      if (target) {
        const parent = (0, import_node_path6.dirname)(target);
        const [sourceVolume, targetVolume] = await Promise.all([(0, import_promises8.stat)(this.staging), (0, import_promises8.stat)(parent)]);
        await freeSpace(this.staging, file.bytes * (sourceVolume.dev === targetVolume.dev ? 2 : 1));
        if (sourceVolume.dev !== targetVolume.dev) await freeSpace(parent, file.bytes);
      } else await freeSpace(this.staging, file.bytes);
      work = await (0, import_promises8.mkdtemp)((0, import_node_path6.join)(this.staging, ".app-"));
      const exe = (0, import_node_path6.join)(work, file.name);
      await downloadApp(offer.version, file, exe, controller.signal, (progress) => this.report({ progress }));
      if (target) {
        controller.signal.throwIfAborted();
        await (0, import_promises8.copyFile)(exe, target, import_node_fs4.constants.COPYFILE_EXCL);
        if (controller.signal.aborted) {
          await (0, import_promises8.rm)(target, { force: true });
          controller.signal.throwIfAborted();
        }
        this.report({ notice: "\uC0C8 \uD3EC\uD130\uBE14 \uD30C\uC77C\uC744 \uC800\uC7A5\uD588\uC2B5\uB2C8\uB2E4." });
        this.dismiss();
        import_electron.shell.showItemInFolder(target);
      } else {
        await beforeHandoff();
        if (await digest(exe) !== file.sha256) throw new Failure("\uC124\uCE58 \uD30C\uC77C\uC758 SHA-256\uC744 \uB2E4\uC2DC \uD655\uC778\uD558\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4.");
        controller.signal.throwIfAborted();
        this.report({ canSkip: false, message: "Windows \uC124\uCE58 \uD504\uB85C\uADF8\uB7A8\uC744 \uC2DC\uC791\uD558\uACE0 \uC788\uC2B5\uB2C8\uB2E4." });
        const child = (0, import_node_child_process2.spawn)(exe, ["-passive", "-norestart", "MDUpdateParent=" + process.pid], {
          detached: true,
          stdio: "ignore",
          cwd: work
        });
        await new Promise((resolve2, reject) => {
          child.once("spawn", resolve2);
          child.once("error", reject);
        });
        child.unref();
        handoff = true;
        exitForInstaller();
      }
    } catch (error) {
      this.report({ notice: controller.signal.aborted ? "\uC5C5\uB370\uC774\uD2B8\uB97C \uCDE8\uC18C\uD588\uC2B5\uB2C8\uB2E4." : error instanceof Failure ? error.message : "\uC5C5\uB370\uC774\uD2B8\uB97C \uC644\uB8CC\uD558\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4. \uAE30\uC874 \uBC84\uC804\uC73C\uB85C \uACC4\uC18D\uD569\uB2C8\uB2E4." });
      this.dismiss();
    } finally {
      if (!handoff && work) await (0, import_promises8.rm)(work, { recursive: true, force: true }).catch(() => {
      });
      this.stop = void 0;
      if (!handoff) this.report({ busy: false, canSkip: false, progress: null, message: "Media Downloader\uB97C \uC2DC\uC791\uD558\uACE0 \uC788\uC2B5\uB2C8\uB2E4." });
    }
  }
};

// src/queue.ts
var import_node_child_process3 = require("node:child_process");
var import_node_crypto3 = require("node:crypto");
var import_node_fs5 = require("node:fs");
var import_promises10 = require("node:fs/promises");
var import_node_path7 = require("node:path");
var import_node_util = require("node:util");

// src/music.ts
var import_promises9 = require("node:timers/promises");

// src/cover-crop.ts
var span = 24;
var colorDistance = (a, b) => Math.max(...a.map((value, index) => Math.abs(value - b[index])));
function albumBounds(data, width, height) {
  if (width < 40 || height < 40 || data.length !== width * height * 4) return;
  const pixel = (x, y) => {
    const at = (y * width + x) * 4;
    return [data[at], data[at + 1], data[at + 2]];
  };
  function axis(horizontal) {
    const length = horizontal ? width : height;
    const breadth = horizontal ? height : width;
    const read2 = (coordinate, slice) => {
      const cross = Math.round((slice + 2) * (breadth - 1) / (span + 3));
      return horizontal ? pixel(coordinate, cross) : pixel(cross, coordinate);
    };
    function side(reverse) {
      const at = (index, slice) => read2(reverse ? length - 1 - index : index, slice);
      const min = Math.max(4, Math.ceil(length * 0.035));
      let best;
      for (let edge = min; edge <= Math.floor(length * 0.33); edge++) {
        let agreeing = 0;
        let details = 0;
        let score = 0;
        for (let i = 0; i < span; i++) {
          const outside = at(edge - 2, i);
          const contrast = colorDistance(outside, at(edge + 1, i));
          const transition = colorDistance(at(edge - 1, i), at(edge, i));
          const quiet = Math.max(
            colorDistance(outside, at(edge - 4, i)),
            colorDistance(outside, at(Math.max(0, edge - 8), i))
          );
          if (contrast >= 19 && transition >= 11 && quiet <= Math.max(9, contrast * 0.35)) {
            agreeing++;
            score += transition;
          }
          if (quiet > 24) details++;
        }
        if (agreeing >= 17 && details <= 4 && (!best || score > best.score)) best = { edge, score };
      }
      if (!best) return;
      let busy = 0;
      for (let i = 0; i < span; i++) {
        for (let x = 2; x < best.edge - 3; x++) {
          if (colorDistance(at(x - 1, i), at(x, i)) > 33) {
            busy++;
            break;
          }
        }
      }
      return busy <= 2 ? best.edge : void 0;
    }
    const first = side(false), last = side(true);
    return first !== void 0 && last !== void 0 && Math.abs(first - last) <= Math.max(3, length * 0.035) ? [first, last] : [0, 0];
  }
  const [left, right] = axis(true);
  const [top, bottom] = axis(false);
  const w = width - left - right, h = height - top - bottom;
  if (!(left || top) || w / h < 0.9 || w / h > 1.11) return;
  return { x: left, y: top, width: w, height: h };
}
function boundedRect(value, width, height) {
  if (!value || typeof value !== "object") return;
  const { x, y, width: w, height: h } = value;
  if (![x, y, w, h].every(Number.isSafeInteger) || x < 0 || y < 0 || w < 1 || h < 1 || w > width - x || h > height - y) return;
  return { x, y, width: w, height: h };
}
function squareBounds(width, height) {
  const size = Math.min(width, height);
  return { x: Math.floor((width - size) / 2), y: Math.floor((height - size) / 2), width: size, height: size };
}

// src/music.ts
var mbid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
var imageKey = /^[0-9a-f]{64}$/;
var tagFields = ["title", "artist", "album", "albumArtist", "year", "track", "genre", "composer"];
function musicCover(value) {
  if (!value || typeof value !== "object") return;
  const { key, source, original, width, height, rect, mode } = value;
  if (typeof key !== "string" || !imageKey.test(key) || !["archive", "youtube", "custom", "frame"].includes(source)) return;
  const size = (n) => typeof n === "number" && Number.isSafeInteger(n) && n > 0 && n <= 24e3;
  const origin = original && typeof original.key === "string" && imageKey.test(original.key) && size(original.width) && size(original.height) ? { key: original.key, width: original.width, height: original.height } : void 0;
  return {
    key,
    source,
    original: origin,
    width: size(width) ? width : void 0,
    height: size(height) ? height : void 0,
    rect: origin ? boundedRect(rect, origin.width, origin.height) : void 0,
    mode: mode && ["original", "auto", "square", "manual"].includes(mode) ? mode : void 0
  };
}
function field(value, max = 256) {
  return typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) || void 0 : void 0;
}
function musicOptions(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const { draft, cover, portrait } = value;
  if (cover !== void 0 && cover !== "none" && cover !== "youtube" || portrait !== void 0 && typeof portrait !== "boolean") return;
  if (draft === void 0) return { cover, portrait };
  if (!draft || typeof draft !== "object" || !draft.tags || typeof draft.tags !== "object") return;
  const tags = {};
  for (const key of tagFields) {
    const text2 = field(draft.tags[key]);
    if (text2 && (key !== "year" || /^\d{4}$/.test(text2)) && (key !== "track" || /^\d{1,4}(?:\/\d{1,4})?$/.test(text2))) tags[key] = text2;
  }
  return { cover, portrait, draft: {
    tags,
    cover: musicCover(draft.cover),
    artistId: typeof draft.artistId === "string" && mbid.test(draft.artistId) ? draft.artistId : void 0
  } };
}
function savedMusic(value) {
  if (!value || typeof value !== "object") return;
  const { title, artist, cover, notice } = value;
  return { title: field(title), artist: field(artist), cover: cover === true, notice: field(notice) };
}
var normalized = (value = "") => value.normalize("NFKC").toLowerCase().replace(/[\p{P}\p{S}\s]+/gu, " ").trim();
var artistKey = (value = "") => normalized(value.replace(/\b(?:feat(?:uring)?|ft|and|with|x)\b/gi, " "));
var variant = /\b(?:live|remix(?:ed)?|mix|cover|remaster(?:ed)?|acoustic|instrumental|karaoke|demo|sped up|slowed|edit|re recording)\b|ライヴ|ライブ|リミックス|カバー|リマスター|라이브|리믹스|커버|리마스터/gi;
var version = (value = "") => [...new Set(normalized(value).match(variant) ?? [])].map((word) => /remaster|リマスター|리마스터/.test(word) ? "remaster" : /remix|リミックス|리믹스/.test(word) ? "remix" : /cover|カバー|커버/.test(word) ? "cover" : /live|ライブ|ライヴ|라이브/.test(word) ? "live" : word).sort().join("|");
var releaseVersion = (title) => version((normalized(title).match(/\b(?:remaster(?:ed)?|deluxe|expanded|anniversary|live|remix)\b.*$/i) ?? [])[0]);
var credits = (items = []) => field(items.map((item) => (item.name || item.artist?.name || "") + (item.joinphrase || "")).join(""));
var matchingTitle = (title = "") => normalized(title.replace(/\s*[(\[]\s*(?:official (?:music )?(?:video|audio)|lyrics?|lyric video|visualizer|HD|4K)\s*[)\]]\s*$/gi, ""));
function sourceHint(analysis) {
  const raw = analysis.music;
  const parts = analysis.video.title.split(/\s+[-–—]\s+/);
  const inferred = parts.length === 2 && parts.every((part) => part.trim().length > 0);
  const title = raw?.track ?? (inferred ? parts[1] : void 0);
  const artist = raw?.artist ?? (inferred ? parts[0] : void 0);
  const proven = raw?.track && raw.artist ? { title: raw.track, artist: raw.artist } : {};
  return {
    title: field(title),
    artist: field(artist),
    album: raw?.album,
    proven,
    editionSignal: version(analysis.video.title) || version(title)
  };
}
function recordingCandidates(analysis, search) {
  const { title, artist, editionSignal } = sourceHint(analysis);
  if (!title || !artist) return [];
  return search.recordings.filter((item) => mbid.test(item.id) && item.video !== true && matchingTitle(title) === matchingTitle(item.title) && artistKey(artist) === artistKey(credits(item["artist-credit"])) && Number.isFinite(item.length) && Math.abs(item.length - analysis.video.duration * 1e3) <= 5e3 && editionSignal === version(item.title + " " + (item.disambiguation ?? "")));
}
function matchRecording(analysis, search, candidates = recordingCandidates(analysis, search)) {
  return candidates.length === 1 && search.count <= search.recordings.length ? candidates[0] : void 0;
}
function editionLabel(release, recordingId) {
  const { id: id2, title, date, country, media } = release;
  const medium = media?.find((item) => item.tracks?.some((track2) => track2.recording?.id === recordingId));
  const track = medium?.tracks?.find((item) => item.recording?.id === recordingId) ?? media?.find((item) => item.track?.length)?.track?.[0];
  return {
    id: id2,
    title,
    date,
    country,
    format: medium?.format ?? media?.[0]?.format,
    editionNote: field(release.disambiguation, 96),
    track: track ? /^\d+$/.test(track.number ?? "") ? track.number : track.position ? String(track.position) : void 0 : void 0
  };
}
async function checkedFetch(url, signal, agent, allowed) {
  for (let count = 0; count <= 4; count++) {
    if (url.protocol === "http:" && allowed(url.hostname) && !url.port) url = new URL(url.toString().replace(/^http:/, "https:"));
    if (url.protocol !== "https:" || url.username || url.password || url.port || !allowed(url.hostname)) throw new Error("Unexpected provider address");
    const response = await fetch(url, { signal, redirect: "manual", headers: { "User-Agent": agent } });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    void response.body?.cancel().catch(() => {
    });
    const address = response.headers.get("location");
    if (!address) break;
    url = new URL(address, url);
  }
  throw new Error("Invalid provider redirect");
}
async function boundedBody(response, limit2) {
  if (!response.ok || !response.body || Number(response.headers.get("content-length")) > limit2) {
    void response.body?.cancel().catch(() => {
    });
    throw new Error("Provider response unavailable");
  }
  const reader = response.body.getReader();
  const chunks = [];
  let bytes = 0;
  try {
    for (; ; ) {
      const next = await reader.read();
      if (next.done) return Buffer.concat(chunks, bytes);
      bytes += next.value.length;
      if (bytes > limit2) throw new Error("Provider response too large");
      chunks.push(next.value);
    }
  } finally {
    void reader.cancel().catch(() => {
    });
  }
}
var term = (value) => '"' + value.replace(/["\\]/g, "\\$&") + '"';
var fallback = (analysis, status) => ({ draft: { tags: sourceHint(analysis).proven }, status, editions: [] });
var MusicBrainz = class {
  constructor(agent) {
    this.agent = agent;
  }
  agent;
  next = 0;
  tail = Promise.resolve();
  cache = /* @__PURE__ */ new Map();
  requests = /* @__PURE__ */ new Map();
  async get(entity, params, signal) {
    signal.throwIfAborted();
    const url = new URL("https://musicbrainz.org/ws/2/" + entity);
    url.search = new URLSearchParams({ ...params, fmt: "json" }).toString();
    const key = url.href;
    const cached = this.cache.get(key);
    this.cache.delete(key);
    if (cached && cached.expires > Date.now()) {
      this.cache.set(key, cached);
      return cached.value;
    }
    let shared = this.requests.get(key);
    if (!shared || shared.stop.signal.aborted) {
      const stop = new AbortController();
      const jobSignal = AbortSignal.any([stop.signal, AbortSignal.timeout(8e3)]);
      const fetchValue = async (canRetry = true) => {
        await (0, import_promises9.setTimeout)(Math.max(0, this.next - performance.now()), void 0, { signal: jobSignal });
        this.next = performance.now() + 1050;
        const response = await checkedFetch(url, jobSignal, this.agent, (host) => host === "musicbrainz.org");
        if (response.status === 429 || response.status === 503) {
          const retry = response.headers.get("retry-after");
          const wait = !retry ? 1500 : /^\d+$/.test(retry) ? Number(retry) * 1e3 : Date.parse(retry) - Date.now();
          const waitMs = Number.isFinite(wait) ? Math.max(1100, wait) : 1500;
          this.next = Math.max(this.next, performance.now() + waitMs);
          if (canRetry && waitMs <= 2500) {
            void response.body?.cancel().catch(() => {
            });
            return fetchValue(false);
          }
        }
        const value = JSON.parse((await boundedBody(response, 2 * 1024 * 1024)).toString());
        if (this.cache.size >= 128) this.cache.delete(this.cache.keys().next().value);
        this.cache.set(key, { expires: Date.now() + 864e5, value });
        return value;
      };
      const done = this.tail.then(() => fetchValue());
      this.tail = done.then(() => {
      }, () => {
      });
      shared = { done, stop, clients: 0 };
      this.requests.set(key, shared);
      const entry = shared;
      void done.finally(() => {
        if (this.requests.get(key) === entry) this.requests.delete(key);
      }).catch(() => {
      });
    }
    const request = shared;
    request.clients++;
    let abort = () => {
    };
    try {
      return await Promise.race([request.done, new Promise((_, reject) => {
        abort = () => reject(signal.reason);
        signal.addEventListener("abort", abort, { once: true });
        if (signal.aborted) abort();
      })]);
    } finally {
      signal.removeEventListener("abort", abort);
      if (--request.clients === 0) request.stop.abort();
    }
  }
  async preview(analysis, signal, edition) {
    const input = sourceHint(analysis);
    if (!input.title || !input.artist) return fallback(analysis, "unmatched");
    const expected = Math.round(analysis.video.duration * 1e3);
    const title = input.title.replace(/\s*[(\[]\s*(?:official (?:music )?(?:video|audio)|lyrics?|lyric video|visualizer|HD|4K)\s*[)\]]\s*$/gi, "");
    try {
      const query = "recording:" + term(title) + " AND artist:" + term(input.artist) + " AND dur:[" + Math.max(0, expected - 5e3) + " TO " + (expected + 5e3) + "]";
      const search = await this.get("recording", { query, limit: "25" }, signal);
      const candidates = recordingCandidates(analysis, search);
      const related = /* @__PURE__ */ new Map();
      const conflicting = /* @__PURE__ */ new Set();
      for (const candidate of candidates) {
        for (const release of candidate.releases ?? []) {
          if (!mbid.test(release.id) || release.status !== "Official") continue;
          const previous = related.get(release.id);
          if (previous && previous.recording.id !== candidate.id) conflicting.add(release.id);
          related.set(release.id, { recording: candidate, release });
        }
      }
      for (const id2 of conflicting) related.delete(id2);
      const recording = matchRecording(analysis, search, candidates) ?? (edition ? related.get(edition)?.recording : void 0);
      const relatedEditions = [...related.values()].sort((a, b) => Number(normalized(b.release.title) === normalized(input.album)) - Number(normalized(a.release.title) === normalized(input.album)) || (a.release.date ?? "9999").localeCompare(b.release.date ?? "9999")).slice(0, 60).map(({ recording: recording2, release }) => editionLabel(release, recording2.id));
      if (!recording) return relatedEditions.length ? { ...fallback(analysis, "choose"), editions: relatedEditions } : fallback(analysis, "unmatched");
      const firstCredit = recording["artist-credit"]?.[0]?.artist?.id;
      const draft = {
        tags: { title: field(recording.title), artist: credits(recording["artist-credit"]) },
        artistId: firstCredit && mbid.test(firstCredit) ? firstCredit : void 0
      };
      const explicit = edition && related.get(edition)?.recording.id === recording.id;
      const listing = explicit ? void 0 : await this.get("release", {
        recording: recording.id,
        status: "official",
        inc: "artist-credits+release-groups+media",
        limit: "100"
      }, signal).catch(() => void 0);
      const releases = (listing?.releases ?? recording.releases ?? []).filter((release) => mbid.test(release.id) && release.status === "Official");
      const versionsMatch = (release) => releaseVersion(release.title + " " + (release.disambiguation ?? "")) === releaseVersion(input.album ?? "") && !(release["release-group"]?.["secondary-types"] ?? []).some((type) => /^(live|remix|compilation)$/i.test(type) && !version(input.album ?? ""));
      const named = input.album ? releases.filter((release) => normalized(input.album) === normalized(release.title) && versionsMatch(release)) : [];
      const full = listing && listing["release-count"] <= listing.releases.length;
      const automatic = !full ? void 0 : input.album ? named.length === 1 ? named[0]?.id : void 0 : releases.length === 1 && versionsMatch(releases[0]) ? releases[0].id : void 0;
      const selected = edition ? releases.find((release) => release.id === edition)?.id ?? related.get(edition)?.release.id : automatic;
      const ordered = [...releases].sort((a, b) => (a.date ?? "9999").localeCompare(b.date ?? "9999") || a.id.localeCompare(b.id));
      const editions = [...new Map([...relatedEditions, ...ordered.map((release) => editionLabel(release, recording.id))].map((entry) => [entry.id, entry])).values()];
      const [details, extra] = await Promise.all([
        selected && this.get("release/" + selected, { inc: "recordings+artist-credits+media" }, signal).catch(() => void 0),
        this.get("recording/" + recording.id, { inc: "genres+work-rels+work-level-rels+artist-rels" }, signal).catch(() => void 0)
      ]);
      const genre = [...extra?.genres ?? []].sort((a, b) => b.count - a.count)[0]?.name;
      const composers = extra?.relations?.flatMap((relation) => relation.type === "performance" ? (relation.work?.relations ?? []).filter((item) => item.type === "composer").map((item) => item["target-credit"] || item.artist?.name) : []) ?? [];
      draft.tags.genre = field(genre);
      draft.tags.composer = field([...new Set(composers.filter(Boolean))].join(", "));
      if (details && details.media?.some((medium) => medium.tracks?.some((track) => track.recording?.id === recording.id))) {
        const item = editionLabel(details, recording.id);
        draft.tags.album = field(item.title);
        draft.tags.albumArtist = credits(details["artist-credit"]);
        draft.tags.year = item.date?.match(/^\d{4}/)?.[0];
        draft.tags.track = item.track;
        return { draft, editions: [item, ...editions.filter((entry) => entry.id !== item.id).slice(0, 59)], edition: item.id, status: "matched" };
      }
      return { draft, editions: editions.slice(0, 60), status: editions.length ? "choose" : listing ? "matched" : "unavailable" };
    } catch {
      return fallback(analysis, "unavailable");
    }
  }
};

// src/queue.ts
var limit = 100;
var uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
var idPattern = /^[\w-]{11}$/;
var moveFile = (0, import_node_util.promisify)(import_node_child_process3.execFile);
var code = (error) => error?.code;
var statuses = ["waiting", "running", "done", "failed", "cancelled", "interrupted"];
var live = (row) => row.status === "waiting" || row.status === "running";
var linkUnavailable = ["EXDEV", "EPERM", "EACCES", "ENOTSUP", "EOPNOTSUPP", "ENOSYS", "EINVAL"];
function queueMedia(value) {
  if (!value || typeof value !== "object") return;
  const { title, channel, duration, output, music } = value;
  if (typeof title !== "string" || typeof channel !== "string" || !Number.isFinite(duration) || duration <= 0) return;
  return {
    title: title.slice(0, 512),
    channel: channel.slice(0, 256),
    duration,
    ...music ? { music: savedMusic(music) } : {},
    output: output && Number.isInteger(output.height) && output.height > 0 ? {
      height: output.height,
      fps: typeof output.fps === "number" && Number.isFinite(output.fps) && output.fps > 0 ? output.fps : void 0,
      hdr: output.hdr === true
    } : void 0
  };
}
function trimHistory(rows) {
  const finished = rows.filter((row) => !live(row) && !row.staging);
  const discard = new Set(finished.slice(0, Math.max(0, finished.length - limit)).map((row) => row.id));
  return rows.filter((row) => !discard.has(row.id));
}
function validOptions(input) {
  if (!input || typeof input !== "object") return false;
  const { format, quality, name, mode, gpu, music } = input;
  return (format === "mp3" || format === "mp4") && qualities[format].includes(quality) && quality !== "original" && typeof name === "string" && name.length <= 180 && (mode === void 0 || mode === "original" || mode === "compatible") && (gpu === void 0 || typeof gpu === "boolean") && (music === void 0 || format === "mp3" && musicOptions(music) !== void 0);
}
function validRow(value) {
  if (!value || typeof value !== "object") return false;
  const row = value;
  if (typeof row.id !== "string" || !uuid.test(row.id) || typeof row.videoId !== "string" || !idPattern.test(row.videoId) || typeof row.folder !== "string" || !(0, import_node_path7.isAbsolute)(row.folder) || !validOptions(row.options) || !statuses.includes(row.status) || row.format !== row.options.format || row.quality !== row.options.quality || row.staging !== void 0 && row.staging !== true) return false;
  for (const value2 of [row.title, row.error, row.detail]) if (value2 !== void 0 && typeof value2 !== "string") return false;
  const receipt = row.receipt;
  if (receipt !== void 0 && (!row.staging || !receipt || typeof receipt.name !== "string" || (0, import_node_path7.basename)(receipt.name) !== receipt.name || /[<>:"/\\|?*\x00-\x1f]/.test(receipt.name) || !receipt.name.endsWith("." + row.format) || !Number.isSafeInteger(receipt.bytes) || receipt.bytes <= 0 || typeof receipt.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(receipt.sha256) || typeof receipt.at !== "string" || !Number.isFinite(Date.parse(receipt.at)))) return false;
  const item = row.item;
  return item === void 0 || Boolean(item && item.id === row.id && item.format === row.format && typeof item.name === "string" && (0, import_node_path7.basename)(item.name) === item.name && item.path === (0, import_node_path7.join)(row.folder, item.name) && typeof item.at === "string" && Number.isFinite(Date.parse(item.at)));
}
async function load(path) {
  try {
    if ((await (0, import_promises10.stat)(path)).size > 4 * 1024 * 1024) return null;
    const data = JSON.parse(await (0, import_promises10.readFile)(path, "utf8"));
    if (data?.schema !== 1 || !Number.isSafeInteger(data.revision) || data.revision < 0 || !Array.isArray(data.rows) || data.rows.length > limit * 2 || !data.rows.every(validRow) || new Set(data.rows.map((row) => row.id)).size !== data.rows.length) return null;
    for (const row of data.rows) {
      row.media = queueMedia(row.media);
      if (row.options.music) row.options.music = musicOptions(row.options.music);
      if (row.item?.music) row.item.music = savedMusic(row.item.music);
    }
    return data;
  } catch (error) {
    return code(error) === "ENOENT" ? void 0 : null;
  }
}
async function replace(path, content) {
  const partial = path + ".partial";
  await (0, import_promises10.rm)(partial, { force: true });
  const file = await (0, import_promises10.open)(partial, "wx");
  try {
    await file.writeFile(JSON.stringify(content), "utf8");
    await file.sync();
  } finally {
    await file.close();
  }
  await (0, import_promises10.rename)(partial, path);
}
function stageDir(row) {
  return (0, import_node_path7.join)(row.folder, ".media-downloader-" + row.id);
}
function stageFile(row) {
  return (0, import_node_path7.join)(stageDir(row), "result." + row.format);
}
async function fingerprint(path, signal) {
  const file = await (0, import_promises10.lstat)(path);
  if (!file.isFile() || file.isSymbolicLink() || !file.size) throw new Failure("\uACB0\uACFC \uD30C\uC77C\uC744 \uD655\uC778\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
  const hash = (0, import_node_crypto3.createHash)("sha256");
  for await (const chunk of (0, import_node_fs5.createReadStream)(path, { signal })) hash.update(chunk);
  return { bytes: file.size, sha256: hash.digest("hex") };
}
async function cleanStage(row) {
  const directory = await (0, import_promises10.lstat)(stageDir(row)).catch((error) => {
    if (code(error) === "ENOENT") return void 0;
    throw error;
  });
  if (!directory) return;
  if (!directory.isDirectory() || directory.isSymbolicLink()) throw new Failure("\uC791\uC5C5 \uD3F4\uB354\uC758 \uC704\uCE58\uB97C \uD655\uC778\uD558\uC138\uC694.");
  const file = await (0, import_promises10.lstat)(stageFile(row)).catch((error) => {
    if (code(error) === "ENOENT") return void 0;
    throw error;
  });
  if (file?.isFile() && !file.isSymbolicLink()) await (0, import_promises10.rm)(stageFile(row), { force: true });
  await (0, import_promises10.rmdir)(stageDir(row)).catch((error) => {
    if (!["ENOENT", "ENOTEMPTY", "EEXIST"].includes(code(error) ?? "")) throw error;
  });
}
async function moveWithoutReplacing(source, destination) {
  try {
    await (0, import_promises10.link)(source, destination);
  } catch (error) {
    if (process.platform !== "win32" || !linkUnavailable.includes(code(error) ?? "")) throw error;
    try {
      await moveFile(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "$ErrorActionPreference='Stop'; [IO.File]::Move($env:MD_STAGE_FILE,$env:MD_FINAL_FILE)"
        ],
        { windowsHide: true, env: { ...process.env, MD_STAGE_FILE: source, MD_FINAL_FILE: destination }, timeout: 15e3 }
      );
    } catch (moveError) {
      const [staged, final] = await Promise.all([source, destination].map((path) => (0, import_promises10.lstat)(path).catch(() => void 0)));
      if (staged && final) throw Object.assign(new Error("Destination exists"), { code: "EEXIST" });
      throw moveError;
    }
  }
}
var DownloadQueue = class {
  constructor(path, changed) {
    this.path = path;
    this.changed = changed;
  }
  path;
  changed;
  data = { schema: 1, revision: 0, rows: [] };
  tail = Promise.resolve();
  revision = 0;
  enabled = false;
  issue;
  blocked = false;
  snapshot() {
    const rows = this.data.rows.map(({ id: id2, videoId: videoId2, title, media, format, quality, status, error, detail, item, options }) => ({
      id: id2,
      videoId: videoId2,
      title,
      media,
      format,
      quality,
      status,
      error,
      detail,
      item,
      ...status === "waiting" && options.music ? { music: options.music } : {}
    }));
    return { revision: this.revision, enabled: this.enabled, rows, issue: this.issue, blocked: this.blocked };
  }
  emit() {
    this.revision++;
    this.changed(this.snapshot());
  }
  serial(action) {
    const next = this.tail.then(action);
    this.tail = next.catch(() => {
    });
    return next;
  }
  async store(rows, both = false) {
    if (this.blocked) throw new Failure("\uB300\uAE30\uC5F4 \uD30C\uC77C\uC744 \uBCF5\uAD6C\uD560 \uC218 \uC5C6\uC5B4 \uBCC0\uACBD\uC744 \uC800\uC7A5\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
    const next = { schema: 1, revision: this.data.revision + 1, rows };
    await replace(this.path + ".bak", next);
    this.data = next;
    try {
      await replace(this.path, next);
      this.issue = void 0;
    } catch (error) {
      this.issue = "\uB300\uAE30\uC5F4\uC744 \uBC31\uC5C5\uC5D0 \uC800\uC7A5\uD588\uC2B5\uB2C8\uB2E4. \uAE30\uBCF8 \uB300\uAE30\uC5F4 \uD30C\uC77C\uC758 \uC4F0\uAE30 \uAD8C\uD55C\uC744 \uD655\uC778\uD558\uC138\uC694.";
      if (both) throw error;
    } finally {
      this.emit();
    }
  }
  async initialize(record) {
    const [primary, backup] = await Promise.all([load(this.path), load(this.path + ".bak")]);
    if (!primary && !backup) {
      if (primary === null || backup === null) {
        this.blocked = true;
        this.issue = "\uB300\uAE30\uC5F4 \uD30C\uC77C\uACFC \uBC31\uC5C5\uC744 \uC77D\uC744 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4. \uAE30\uC874 \uD30C\uC77C\uC744 \uBCF4\uC874\uD588\uC2B5\uB2C8\uB2E4.";
      }
      return;
    }
    this.data = primary && (!backup || primary.revision >= backup.revision) ? primary : backup;
    const rows = [];
    for (const row of this.data.rows) {
      rows.push(row.staging ? await this.recover(row, record) : row.status === "running" ? { ...row, status: "interrupted", error: "\uD504\uB85C\uADF8\uB7A8\uC774 \uC885\uB8CC\uB418\uC5B4 \uC791\uC5C5\uC774 \uC911\uB2E8\uB418\uC5C8\uC2B5\uB2C8\uB2E4." } : row);
    }
    if (rows.some((row, index) => row !== this.data.rows[index]) || this.data !== primary || !backup) {
      await this.store(rows).catch(() => {
        this.data = { ...this.data, rows };
        this.issue = "\uBCF5\uAD6C\uD55C \uB300\uAE30\uC5F4\uC744 \uC800\uC7A5\uD558\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4.";
      });
    }
  }
  enable(enabled) {
    if (enabled && this.blocked) throw new Failure("\uB300\uAE30\uC5F4 \uD30C\uC77C \uBCF5\uAD6C\uAC00 \uD544\uC694\uD569\uB2C8\uB2E4.");
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    this.emit();
  }
  stopWithError(message = "\uB300\uAE30\uC5F4\uC5D0 \uBCC0\uACBD \uC0AC\uD56D\uC744 \uC800\uC7A5\uD558\uC9C0 \uBABB\uD574 \uC2E4\uD589\uC744 \uBA48\uCDC4\uC2B5\uB2C8\uB2E4.") {
    this.enabled = false;
    this.issue = message;
    this.emit();
  }
  drain() {
    return this.tail;
  }
  add(value, folder, lookup) {
    return this.serial(async () => {
      if (!value || typeof value.links !== "string" || value.links.length > 65536 || typeof value.start !== "boolean" || !validOptions(value.options)) throw new Failure("\uB9C1\uD06C\uC640 \uB2E4\uC6B4\uB85C\uB4DC \uC635\uC158\uC744 \uD655\uC778\uD558\uC138\uC694.");
      const { format, quality, name, mode, gpu, music } = value.options;
      const options = {
        format,
        quality,
        name,
        mode: format === "mp4" ? mode ?? "original" : void 0,
        gpu: format === "mp4" && mode === "compatible" && gpu === true,
        music: musicOptions(music)
      };
      const rows = [...this.data.rows];
      const result = { added: 0, issues: [] };
      const lines = value.links.split(/\r?\n/);
      if (lines.length > 250) throw new Failure("\uD55C \uBC88\uC5D0 250\uC904\uAE4C\uC9C0 \uD655\uC778\uD560 \uC218 \uC788\uC2B5\uB2C8\uB2E4.");
      for (const [index, line] of lines.entries()) {
        if (!line.trim()) continue;
        const id2 = line.length <= 2048 ? videoId(line.trim()) : null;
        const row = id2 ? {
          id: (0, import_node_crypto3.randomUUID)(),
          videoId: id2,
          title: name || void 0,
          status: "waiting",
          format,
          quality,
          options,
          folder
        } : void 0;
        const saved = row && rows.find((other) => other.status === "done" && other.item && other.folder === folder && this.same(other, row))?.item;
        const error = !row ? "\uC720\uD6A8\uD55C \uB2E8\uC77C YouTube \uC601\uC0C1 \uB9C1\uD06C\uB97C \uC785\uB825\uD558\uC138\uC694." : rows.some((other) => (live(other) || other.staging) && this.same(other, row)) ? "\uC774\uBBF8 \uB4F1\uB85D\uB418\uC5C8\uAC70\uB098 \uC774\uC804 \uACB0\uACFC \uD655\uC778\uC744 \uAE30\uB2E4\uB9AC\uB294 \uC791\uC5C5\uC785\uB2C8\uB2E4." : saved && await (0, import_promises10.lstat)(saved.path).then((file) => file.isFile(), () => false) ? "\uAC19\uC740 \uC635\uC158\uC73C\uB85C \uC800\uC7A5\uD55C \uD30C\uC77C\uC774 \uC774\uBBF8 \uC788\uC2B5\uB2C8\uB2E4." : rows.filter(live).length >= limit || rows.length >= limit * 2 ? "\uB300\uAE30\uC5F4 \uD55C\uB3C4\uC5D0 \uB3C4\uB2EC\uD588\uC2B5\uB2C8\uB2E4. \uC644\uB8CC\uB41C \uD56D\uBAA9\uC744 \uC815\uB9AC\uD558\uAC70\uB098 \uC791\uC5C5\uC774 \uB05D\uB0A0 \uB54C\uAE4C\uC9C0 \uAE30\uB2E4\uB9AC\uC138\uC694." : void 0;
        if (error) result.issues.push({ line: index + 1, error });
        else if (row) {
          row.media = queueMedia(lookup?.(row.videoId));
          rows.push(row);
          result.added++;
        }
      }
      if (result.added) {
        await this.store(rows);
        if (value.start) this.enable(true);
      }
      return result;
    });
  }
  same(first, second) {
    return first.videoId === second.videoId && first.format === second.format && first.quality === second.quality && first.options.mode === second.options.mode && first.options.gpu === second.options.gpu && JSON.stringify(first.options.music) === JSON.stringify(second.options.music);
  }
  musicRow(id2) {
    return this.data.rows.find((row) => row.id === id2 && row.status === "waiting" && row.format === "mp3" && !row.staging);
  }
  musicCovers() {
    return new Set(this.data.rows.filter((row) => row.status !== "done").flatMap((row) => {
      const cover = row.options.music?.draft?.cover;
      return cover ? [cover.key, ...cover.original ? [cover.original.key] : []] : [];
    }));
  }
  editMusic(id2, music) {
    return this.serial(async () => {
      const row = this.musicRow(id2);
      if (!row) throw new Failure("\uB300\uAE30 \uC911\uC778 MP3 \uC791\uC5C5\uB9CC \uC218\uC815\uD560 \uC218 \uC788\uC2B5\uB2C8\uB2E4.");
      const updated = { ...row, options: { ...row.options, music } };
      if (this.data.rows.some((other) => other.id !== id2 && live(other) && this.same(other, updated))) {
        throw new Failure("\uAC19\uC740 \uC635\uC158\uC758 \uC791\uC5C5\uC774 \uC774\uBBF8 \uB300\uAE30\uC5F4\uC5D0 \uC788\uC2B5\uB2C8\uB2E4.");
      }
      await this.store(this.data.rows.map((other) => other.id === id2 ? updated : other));
    });
  }
  edit(id2, action, record) {
    return this.serial(async () => {
      const rows = [...this.data.rows];
      const index = rows.findIndex((row2) => row2.id === id2);
      let row = rows[index];
      if (!row || row.status === "running") throw new Failure("\uC774 \uC791\uC5C5\uC740 \uBCC0\uACBD\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
      if (row.staging) {
        row = await this.recover(row, record);
        rows[index] = row;
        await this.store(rows);
        if (row.staging) throw new Failure("\uC774\uC804 \uACB0\uACFC \uD30C\uC77C\uC744 \uD655\uC778\uD55C \uB4A4 \uB2E4\uC2DC \uC2DC\uB3C4\uD558\uC138\uC694.");
      }
      if (action === "remove") rows.splice(index, 1);
      else if (action === "retry") {
        if (live(row) || row.status === "done") throw new Failure("\uC774\uBBF8 \uB4F1\uB85D\uB418\uC5C8\uAC70\uB098 \uC644\uB8CC\uB41C \uC791\uC5C5\uC785\uB2C8\uB2E4.");
        if (rows.filter(live).length >= limit || rows.some((other) => live(other) && this.same(other, row))) {
          throw new Failure("\uB300\uAE30\uC5F4\uC774 \uAC00\uB4DD \uCC3C\uAC70\uB098 \uAC19\uC740 \uC791\uC5C5\uC774 \uC774\uBBF8 \uB4F1\uB85D\uB418\uC5B4 \uC788\uC2B5\uB2C8\uB2E4.");
        }
        rows.splice(index, 1);
        rows.push({ ...row, media: row.media && { ...row.media, output: void 0 }, status: "waiting", error: void 0, detail: void 0 });
      } else {
        if (row.status !== "waiting") throw new Failure("\uB300\uAE30 \uC911\uC778 \uC791\uC5C5\uB9CC \uC774\uB3D9\uD560 \uC218 \uC788\uC2B5\uB2C8\uB2E4.");
        const offset = action === "up" ? -1 : 1;
        let neighbor = index + offset;
        while (rows[neighbor] && rows[neighbor].status !== "waiting") neighbor += offset;
        if (!rows[neighbor]) return;
        [rows[index], rows[neighbor]] = [rows[neighbor], rows[index]];
      }
      await this.store(rows);
    });
  }
  next(canStart) {
    return this.serial(async () => {
      if (!this.enabled || this.blocked || !canStart() || this.data.rows.some((row2) => row2.status === "running")) return;
      const row = this.data.rows.find((row2) => row2.status === "waiting");
      if (!row) {
        this.enable(false);
        return;
      }
      const running = { ...row, status: "running" };
      await this.store(this.data.rows.map((other) => other.id === row.id ? running : other));
      return running;
    });
  }
  patch(id2, change, both = false) {
    return this.serial(async () => {
      const rows = this.data.rows.map((row) => row.id === id2 ? { ...row, ...change } : row);
      await this.store(trimHistory(rows), both);
    });
  }
  async publish(row, source, title, signal, record, media) {
    signal.throwIfAborted();
    await this.patch(row.id, { title, media, staging: true }, true);
    await (0, import_promises10.mkdir)(stageDir(row));
    const staged = stageFile(row);
    try {
      await (0, import_promises10.link)(source, staged);
    } catch (error) {
      if (!linkUnavailable.includes(code(error) ?? "")) throw error;
      await freeSpace(row.folder, (await (0, import_promises10.stat)(source)).size);
      signal.throwIfAborted();
      await (0, import_promises10.copyFile)(source, staged, import_node_fs5.constants.COPYFILE_EXCL);
    }
    const file = await (0, import_promises10.open)(staged, "r+");
    try {
      await file.sync();
    } finally {
      await file.close();
    }
    const digest2 = await fingerprint(staged, signal);
    for (let n = 0; n < 1e4; n++) {
      const name = safeName(row.options.name || title || row.videoId) + (n ? " (" + n + ")" : "") + "." + row.format;
      const path = (0, import_node_path7.join)(row.folder, name);
      if (await (0, import_promises10.lstat)(path).then(() => true, (error) => {
        if (code(error) === "ENOENT") return false;
        throw error;
      })) continue;
      const receipt = { ...digest2, name, at: (/* @__PURE__ */ new Date()).toISOString() };
      await this.patch(row.id, { receipt }, true);
      signal.throwIfAborted();
      try {
        await moveWithoutReplacing(staged, path);
      } catch (error) {
        if (code(error) === "EEXIST") {
          await this.patch(row.id, { receipt: void 0 }, true);
          continue;
        }
        throw error;
      }
      const item = this.saved({ ...row, media }, receipt);
      let note;
      try {
        await record(item);
        await cleanStage(row);
        await this.patch(row.id, { status: "done", item, receipt: void 0, staging: void 0 });
      } catch {
        note = "\uD30C\uC77C\uC744 \uC800\uC7A5\uD588\uC2B5\uB2C8\uB2E4. \uC791\uC5C5 \uAE30\uB85D\uC740 \uB2E4\uC2DC \uC2E4\uD589\uD560 \uB54C \uD655\uC778\uD569\uB2C8\uB2E4.";
      }
      return { item, note };
    }
    throw new Failure("\uC0AC\uC6A9\uD560 \uC218 \uC788\uB294 \uD30C\uC77C \uC774\uB984\uC744 \uCC3E\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4.");
  }
  saved(row, receipt) {
    return {
      name: receipt.name,
      path: (0, import_node_path7.join)(row.folder, receipt.name),
      at: receipt.at,
      id: row.id,
      format: row.format,
      ...row.media?.music ? { music: row.media.music } : {}
    };
  }
  async recover(row, record) {
    try {
      if (!(await (0, import_promises10.stat)(row.folder)).isDirectory()) throw new Error("Destination unavailable");
      const receipt = row.receipt;
      const item = receipt && this.saved(row, receipt);
      if (item && receipt) {
        const file = await (0, import_promises10.lstat)(item.path).catch((error) => {
          if (code(error) === "ENOENT") return void 0;
          throw error;
        });
        if (file?.isFile() && !file.isSymbolicLink() && file.size === receipt.bytes && (await fingerprint(item.path)).sha256 === receipt.sha256) {
          await record(item);
          await cleanStage(row);
          return { ...row, status: "done", item, receipt: void 0, staging: void 0, error: void 0, detail: void 0 };
        }
      }
      await cleanStage(row);
      return { ...row, status: "interrupted", receipt: void 0, staging: void 0, error: "\uC800\uC7A5\uC774 \uC911\uB2E8\uB418\uC5C8\uC2B5\uB2C8\uB2E4. \uB2E4\uC2DC \uC2DC\uC791\uD558\uB824\uBA74 \uC7AC\uC2DC\uB3C4\uB97C \uC120\uD0DD\uD558\uC138\uC694." };
    } catch {
      return { ...row, status: "interrupted", error: "\uC774\uC804 \uACB0\uACFC\uB97C \uD655\uC778\uD558\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4. \uC800\uC7A5 \uD3F4\uB354\uB97C \uC5F0\uACB0\uD55C \uB4A4 \uC7AC\uC2DC\uB3C4\uD558\uC138\uC694." };
    }
  }
  finish(id2, outcome, record) {
    return this.serial(async () => {
      const row = this.data.rows.find((item) => item.id === id2);
      if (!row || row.status !== "running") return;
      let finished = { ...row, ...outcome };
      if (row.staging && outcome.status !== "done") {
        const recovered = await this.recover(row, record);
        finished = recovered.status === "done" || recovered.staging ? recovered : { ...recovered, ...outcome };
      }
      const rows = this.data.rows.map((item) => item.id === id2 ? finished : item);
      await this.store(trimHistory(rows));
    });
  }
};

// src/music-jobs.ts
var import_electron3 = require("electron");
var import_promises13 = require("node:fs/promises");
var import_node_path10 = require("node:path");
var import_promises14 = require("node:timers/promises");

// src/music-art.ts
var import_electron2 = require("electron");
var import_node_crypto4 = require("node:crypto");
var import_promises11 = require("node:fs/promises");
var import_node_path8 = require("node:path");
var maxSource = 8 * 1024 * 1024;
var maxCover = 1024 * 1024;
var budget = 64 * 1024 * 1024;
var archiveHost = (host) => host === "coverartarchive.org" || host === "archive.org" || host.endsWith(".archive.org");
var commonsHost = (host) => ["commons.wikimedia.org", "upload.wikimedia.org", "www.wikidata.org"].includes(host);
var readPicture = async (path) => {
  const info = await (0, import_promises11.lstat)(path);
  if (!info.isFile() || !info.size || info.size > maxSource) throw new Error("Invalid image file");
  return (0, import_promises11.readFile)(path);
};
function pictureFormat(bytes) {
  if (bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) return "jpg";
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "png";
}
function encodedSize(data) {
  if (pictureFormat(data) === "png" && data.length >= 24) return [data.readUInt32BE(16), data.readUInt32BE(20)];
  if (pictureFormat(data) !== "jpg") return [];
  let at = 2;
  while (at + 4 < data.length && data[at++] === 255) {
    while (at < data.length && data[at] === 255) at++;
    const marker = data[at++];
    if (at + 7 >= data.length || marker === 218 || marker === 217) break;
    const length = data.readUInt16BE(at);
    if (length < 2 || at + length > data.length) break;
    if ([192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker) && length >= 8) {
      return [data.readUInt16BE(at + 5), data.readUInt16BE(at + 3)];
    }
    at += length;
  }
  return [];
}
var MusicArt = class {
  constructor(folder, agent, protectedKeys) {
    this.folder = folder;
    this.agent = agent;
    this.protectedKeys = protectedKeys;
  }
  folder;
  agent;
  protectedKeys;
  keys = /* @__PURE__ */ new Map();
  recent = /* @__PURE__ */ new Map();
  editors = /* @__PURE__ */ new Map();
  loaded;
  tail = Promise.resolve();
  serial(step) {
    const result = this.tail.then(step);
    this.tail = result.then(() => {
    }, () => {
    });
    return result;
  }
  index() {
    return (0, import_node_path8.join)(this.folder, "index.json");
  }
  pins(editor, covers) {
    if (!covers.length) {
      this.editors.delete(editor);
      return;
    }
    this.editors.set(editor, [...new Set(covers.flatMap((cover) => [cover.key, cover.original?.key]).filter((key) => Boolean(key)))]);
    if (this.editors.size > 16) this.editors.delete(this.editors.keys().next().value);
  }
  protect(key) {
    this.recent.delete(key);
    this.recent.set(key, Date.now() + 6e4);
    if (this.recent.size > 64) this.recent.delete(this.recent.keys().next().value);
  }
  loadIndex() {
    return this.loaded ??= this.serial(async () => {
      try {
        if ((await (0, import_promises11.lstat)(this.index())).size > 160 * 1024) return;
        const entries = JSON.parse(await (0, import_promises11.readFile)(this.index(), "utf8"));
        for (const [url, value] of entries.slice(-512)) {
          if (typeof url === "string" && url.length <= 200 && value && imageKey.test(value.key) && ["archive", "youtube"].includes(value.source)) this.keys.set(url, value);
        }
      } catch {
      }
    });
  }
  async saveIndex() {
    const partial = this.index() + ".partial";
    await (0, import_promises11.writeFile)(partial, JSON.stringify([...this.keys]));
    await (0, import_promises11.rename)(partial, this.index());
  }
  async read(key) {
    if (!imageKey.test(key)) return;
    const path = (0, import_node_path8.join)(this.folder, key + ".jpg");
    try {
      const stat9 = await (0, import_promises11.lstat)(path);
      if (!stat9.isFile() || stat9.size > maxSource) return;
      const bytes = await (0, import_promises11.readFile)(path);
      if ((0, import_node_crypto4.createHash)("sha256").update(bytes).digest("hex") !== key) return;
      const now = /* @__PURE__ */ new Date();
      void (0, import_promises11.utimes)(path, now, now).catch(() => {
      });
      return bytes;
    } catch {
      return;
    }
  }
  async prune(incoming, all = false, keep) {
    const pinned = /* @__PURE__ */ new Set([...this.protectedKeys(), ...[...this.editors.values()].flat()]);
    const now = Date.now();
    for (const [key, expiry] of this.recent) {
      if (expiry > now) pinned.add(key);
      else this.recent.delete(key);
    }
    const entries = await Promise.all((await (0, import_promises11.readdir)(this.folder)).filter((name) => /^[a-f0-9]{64}\.jpg$/.test(name)).map(async (name) => {
      const { size, mtimeMs } = await (0, import_promises11.lstat)((0, import_node_path8.join)(this.folder, name));
      return { name, size, mtimeMs };
    }));
    let total = entries.reduce((sum, entry) => sum + entry.size, 0);
    for (const entry of entries.sort((a, b) => a.mtimeMs - b.mtimeMs)) {
      if (!all && total + incoming <= budget) break;
      if (entry.name === keep || pinned.has(entry.name.slice(0, -4))) continue;
      await (0, import_promises11.rm)((0, import_node_path8.join)(this.folder, entry.name));
      total -= entry.size;
    }
    if (total + incoming > budget) throw new Error("Cover cache is full");
  }
  clear() {
    return this.serial(async () => {
      await (0, import_promises11.mkdir)(this.folder, { recursive: true });
      await this.prune(0, true);
      this.keys.clear();
      await this.saveIndex();
    });
  }
  async store(jpg, protect = true) {
    if (!jpg.length || jpg.length > maxSource) throw new Error("Invalid cover size");
    const key = (0, import_node_crypto4.createHash)("sha256").update(jpg).digest("hex");
    return this.serial(async () => {
      await (0, import_promises11.mkdir)(this.folder, { recursive: true });
      const name = key + ".jpg";
      const path = (0, import_node_path8.join)(this.folder, name);
      if (!await this.read(key)) {
        await this.prune(jpg.length, false, name);
        if ((await (0, import_promises11.lstat)(path).catch(() => void 0))?.isFile()) {
          const partial = path + ".partial";
          await (0, import_promises11.writeFile)(partial, jpg, { flag: "wx" });
          try {
            await (0, import_promises11.rename)(partial, path);
          } finally {
            await (0, import_promises11.rm)(partial, { force: true });
          }
        } else await (0, import_promises11.writeFile)(path, jpg, { flag: "wx" });
      }
      if (protect) this.protect(key);
      return key;
    });
  }
  decode(data) {
    const [encodedWidth, encodedHeight] = encodedSize(data);
    if (!encodedWidth || !encodedHeight || encodedWidth * encodedHeight > 24e6 || data.length > maxSource) {
      throw new Error("Unsupported picture");
    }
    const image = import_electron2.nativeImage.createFromBuffer(data);
    const { width, height } = image.getSize();
    if (image.isEmpty() || width * height > 24e6) throw new Error("Invalid picture");
    return image;
  }
  auto(image) {
    const { width, height } = image.getSize();
    if (width === height) return;
    const small = Math.max(width, height) > 256 ? image.resize(width >= height ? { width: 256 } : { height: 256 }) : image;
    const sample = small.getSize();
    const bounds = albumBounds(small.toBitmap(), sample.width, sample.height);
    if (!bounds) return;
    const x = Math.floor(bounds.x * width / sample.width), y = Math.floor(bounds.y * height / sample.height);
    return {
      x,
      y,
      width: Math.ceil((bounds.x + bounds.width) * width / sample.width) - x,
      height: Math.ceil((bounds.y + bounds.height) * height / sample.height) - y
    };
  }
  async prepared(data, source, mode, rect) {
    const image = this.decode(data);
    const { width, height } = image.getSize();
    const crop = mode === "manual" ? boundedRect(rect, width, height) : mode === "square" ? squareBounds(width, height) : mode === "auto" && source !== "archive" ? this.auto(image) : void 0;
    if (mode === "manual" && !crop) throw new Error("Invalid crop rectangle");
    const originalBytes = pictureFormat(data) === "jpg" ? data : image.toJPEG(95);
    const original = { key: await this.store(originalBytes), width, height };
    let result = crop && (crop.width !== width || crop.height !== height) ? image.crop(crop) : image;
    let jpg = result === image ? originalBytes : result.toJPEG(94);
    if (jpg.length > maxCover) jpg = result.toJPEG(90);
    if (jpg.length > maxCover && source !== "archive") {
      const size = result.getSize();
      if (Math.max(size.width, size.height) > 1200) {
        result = result.resize(size.width >= size.height ? { width: 1200, quality: "best" } : { height: 1200, quality: "best" });
        jpg = result.toJPEG(91);
      }
    }
    if (jpg.length > maxCover) throw new Error("Cover exceeds APIC size limit");
    return { key: await this.store(jpg), source, original, ...result.getSize(), rect: crop, mode };
  }
  async crop(cover, mode, rect) {
    const data = await this.read(cover.original?.key ?? cover.key);
    if (!data) throw new Error("Cover is unavailable");
    return this.prepared(data, cover.source, mode, rect);
  }
  custom(path) {
    return readPicture(path).then((data) => this.prepared(data, "custom", "original"));
  }
  async remote(url, source, allowed, signal) {
    await this.loadIndex();
    signal.throwIfAborted();
    const indexKey = "v2:" + source + ":" + (0, import_node_crypto4.createHash)("sha256").update(url.href).digest("hex");
    const known = this.keys.get(indexKey);
    if (known && await this.read(known.key) && (!known.original || await this.read(known.original.key))) {
      this.protect(known.key);
      if (known.original) this.protect(known.original.key);
      return known;
    }
    const data = await boundedBody(await checkedFetch(url, signal, this.agent, allowed), maxSource);
    signal.throwIfAborted();
    const result = await this.prepared(data, source, source === "youtube" ? "auto" : "original");
    await this.serial(async () => {
      if (this.keys.size >= 512) this.keys.delete(this.keys.keys().next().value);
      this.keys.set(indexKey, result);
      await this.saveIndex().catch(() => {
      });
    });
    return result;
  }
  archive(id2, signal) {
    if (!mbid.test(id2)) throw new Error("Invalid release");
    return this.remote(new URL("https://coverartarchive.org/release/" + id2 + "/front-500"), "archive", archiveHost, signal);
  }
  async youtube(analysis, signal) {
    const { id: id2 } = analysis.video;
    if (!/^[\w-]{11}$/.test(id2)) return;
    const areas = (item) => (item.width ?? 0) * (item.height ?? 0);
    const candidates = (analysis.thumbnails ?? []).filter((item) => youtubeThumbnail(item.url, id2));
    const square = candidates.filter((item) => (item.width ?? 0) >= 500 && item.width === item.height);
    const best = candidates.filter((item) => item.width !== item.height && (item.height ?? 0) >= 500);
    const endpoint = "https://i.ytimg.com/vi/" + id2 + "/";
    const urls = [.../* @__PURE__ */ new Set([
      ...square.sort((a, b) => areas(b) - areas(a)).slice(0, 2).map((item) => item.url),
      ...best.sort((a, b) => areas(b) - areas(a)).slice(0, 2).map((item) => item.url),
      endpoint + "maxresdefault.jpg",
      endpoint + "hqdefault.jpg"
    ])];
    let bestImage;
    for (const url of urls) {
      if (signal.aborted) break;
      const attempt = AbortSignal.any([signal, AbortSignal.timeout(2200)]);
      const address = new URL(url);
      const cover = await this.remote(address, "youtube", (host) => host === address.hostname, attempt).catch(() => void 0);
      if (!cover) continue;
      const { width = 0, height = 0 } = cover;
      if (Math.min(width, height) >= 500 && (width === height || cover.rect)) return cover;
      if (!bestImage || Math.min(width, height) > Math.min(bestImage.width ?? 0, bestImage.height ?? 0)) bestImage = cover;
    }
    return bestImage;
  }
  frame(data) {
    return this.prepared(data, "frame", "auto");
  }
};
async function artistPortrait(artistId, mb, signal) {
  if (!mbid.test(artistId)) return;
  const artist = await mb.get("artist/" + artistId, { inc: "url-rels" }, signal);
  const item = artist.relations?.find((relation) => relation.type === "wikidata")?.url?.resource?.match(/^https?:\/\/(?:www\.)?wikidata\.org\/wiki\/(Q\d+)$/)?.[1];
  if (!item) return;
  const get2 = async (address) => JSON.parse((await boundedBody(await checkedFetch(address, signal, mb.agent, commonsHost), 2 * 1024 * 1024)).toString());
  const wikidata = new URL("https://www.wikidata.org/w/api.php");
  wikidata.search = new URLSearchParams({ action: "wbgetclaims", entity: item, property: "P18", format: "json" }).toString();
  const claims = await get2(wikidata);
  const file = claims.claims?.P18?.find((claim) => claim.rank === "preferred") ?? claims.claims?.P18?.find((claim) => claim.rank === "normal");
  const name = file?.mainsnak?.datavalue?.value;
  if (typeof name !== "string" || !/\.(?:jpe?g|png)$/i.test(name)) return;
  const commons = new URL("https://commons.wikimedia.org/w/api.php");
  commons.search = new URLSearchParams({
    action: "query",
    titles: "File:" + name,
    prop: "imageinfo",
    iiprop: "url|extmetadata",
    iiextmetadatafilter: "Artist|LicenseShortName|LicenseUrl|Credit",
    format: "json",
    formatversion: "2"
  }).toString();
  const result = await get2(commons);
  const info = result.query?.pages?.[0]?.imageinfo?.[0];
  const metadata = info?.extmetadata;
  const author = field(metadata?.Artist?.value?.replace(/<[^>]*>/g, ""), 500);
  const license = field(metadata?.LicenseShortName?.value);
  const licenseUrl = field(metadata?.LicenseUrl?.value, 500);
  if (!info || !author || !license || !/^(?:CC BY(?:-SA)? [234]\.0|CC0|Public domain)$/i.test(license)) return;
  if (/^CC BY/i.test(license) && !/^https?:\/\/creativecommons\.org\/(?:licenses|publicdomain)\//.test(licenseUrl ?? "")) return;
  const bytes = await boundedBody(await checkedFetch(new URL(info.url), signal, mb.agent, commonsHost), maxSource);
  const extension = pictureFormat(bytes);
  if (!extension) return;
  const credit = field(metadata?.Credit?.value?.replace(/<[^>]*>/g, ""), 500);
  return { bytes, extension, attribution: [
    "\uC544\uD2F0\uC2A4\uD2B8 \uC0AC\uC9C4",
    "\uD30C\uC77C: " + name,
    "\uC800\uC791\uC790: " + author,
    "\uB77C\uC774\uC120\uC2A4: " + license,
    licenseUrl,
    "\uCD9C\uCC98: " + info.descriptionurl,
    credit && "\uC81C\uACF5: " + credit
  ].filter(Boolean).join("\n") + "\n" };
}

// src/music-tags.ts
var import_promises12 = require("node:fs/promises");
var import_node_path9 = require("node:path");
var id3 = {
  title: "title",
  artist: "artist",
  album: "album",
  albumArtist: "album_artist",
  year: "date",
  track: "track",
  genre: "genre",
  composer: "composer"
};
async function tagMp3(ffmpeg, input, folder, tags, cover, signal) {
  const metadata = Object.entries(tags).flatMap(([key, value]) => value && Object.hasOwn(id3, key) ? ["-metadata", id3[key] + "=" + value] : []);
  if (!metadata.length && !cover) return input;
  const output = (0, import_node_path9.join)(folder, "tagged.mp3");
  const image = (0, import_node_path9.join)(folder, "front-cover.jpg");
  if (cover) await (0, import_promises12.writeFile)(image, cover);
  await run(ffmpeg, [
    "-nostdin",
    "-v",
    "error",
    "-protocol_whitelist",
    "file",
    "-f",
    "mp3",
    "-i",
    input,
    ...cover ? ["-protocol_whitelist", "file", "-f", "mjpeg", "-i", image] : [],
    "-map",
    "0:a:0",
    ...cover ? ["-map", "1:v:0"] : [],
    "-c",
    "copy",
    "-map_metadata",
    "-1",
    "-map_chapters",
    "-1",
    "-id3v2_version",
    "3",
    ...metadata,
    ...cover ? [
      "-disposition:v:0",
      "attached_pic",
      "-metadata:s:v:0",
      "title=Album cover",
      "-metadata:s:v:0",
      "comment=Cover (front)"
    ] : [],
    output
  ], signal, void 0, folder);
  if (!(await (0, import_promises12.stat)(output)).size) throw new Error("Empty tagged MP3");
  return output;
}
async function embeddedCover(path) {
  const file = await (0, import_promises12.open)(path, "r");
  try {
    const header = Buffer.alloc(10);
    if ((await file.read(header, 0, 10, 0)).bytesRead !== 10 || header.toString("latin1", 0, 4) !== "ID3" || header[5] !== 0) return;
    const size = header.subarray(6).reduce((total, value) => total * 128 + value, 0);
    if (size < 10 || size > 2 * 1024 * 1024) return;
    const frames = Buffer.alloc(size);
    if ((await file.read(frames, 0, size, 10)).bytesRead !== size) return;
    for (let offset = 0; offset + 10 < size; ) {
      const name = frames.toString("ascii", offset, offset + 4);
      const length = frames.readUInt32BE(offset + 4);
      const end = offset + 10 + length;
      if (!length || end > size) return;
      if (name === "APIC") {
        const body = frames.subarray(offset + 10, end);
        const mimeEnd = body.indexOf(0, 1);
        if (mimeEnd < 0 || body.toString("ascii", 1, mimeEnd) !== "image/jpeg" || body[mimeEnd + 1] !== 3) return;
        const start2 = mimeEnd + 2;
        const step = body[0] === 1 || body[0] === 2 ? 2 : 1;
        for (let at = start2; at + step < body.length; at += step) {
          if (!body[at] && (step === 1 || !body[at + 1])) {
            const input = body.subarray(at + step);
            if (input[0] === 255 && input[1] === 216 && input[2] === 255) return input;
            break;
          }
        }
      }
      offset = end;
    }
  } finally {
    await file.close();
  }
}

// src/music-jobs.ts
var MusicJobs = class {
  art;
  brainz;
  constructor(folder, agent, protectedKeys) {
    this.art = new MusicArt(folder, agent, protectedKeys);
    this.brainz = new MusicBrainz(agent);
  }
  async preview(analysis, signal, edition) {
    const result = await this.brainz.preview(analysis, signal, edition);
    if (result.edition) result.draft.cover = await this.art.archive(result.edition, signal).catch(() => void 0);
    return result;
  }
  begin(analysis, options, parent) {
    const stop = new AbortController();
    const signal = AbortSignal.any([stop.signal, parent, AbortSignal.timeout(8e3)]);
    const task = (async () => {
      const preview = options.draft ? void 0 : await this.preview(analysis, signal);
      const draft = options.draft ?? preview.draft;
      const tags = draft.tags;
      const allowFallback = options.cover === "youtube" && !draft.cover;
      const wantsCover = options.cover !== "none" && Boolean(draft.cover || allowFallback);
      const picture = wantsCover ? (async () => {
        const picked = draft.cover ?? await this.art.youtube(analysis, signal);
        const bytes = picked && await this.art.read(picked.key);
        return bytes && bytes.length <= 1024 * 1024 ? bytes : void 0;
      })().catch(() => void 0) : void 0;
      const portraitTask = options.portrait && draft.artistId ? artistPortrait(draft.artistId, this.brainz, signal).catch(() => void 0) : void 0;
      return { tags, picture, wantsCover, allowFallback, status: preview?.status, portraitTask };
    })().catch(() => void 0);
    return { task, stop };
  }
  async frames(ffmpeg, source, folder, parent) {
    const signal = AbortSignal.any([parent, AbortSignal.timeout(2600)]);
    const frames = [];
    for (const fraction of [0.18, 0.4, 0.64]) {
      signal.throwIfAborted();
      const path = (0, import_node_path10.join)(folder, "cover-frame-" + fraction + ".jpg");
      await run(ffmpeg, [
        "-nostdin",
        "-v",
        "error",
        "-ss",
        String(source.duration * fraction),
        ...safeInput,
        "-i",
        source.path,
        "-map",
        "0:V:0",
        "-frames:v",
        "1",
        "-vf",
        "scale=w='min(1200,iw)':h=-2",
        "-q:v",
        "2",
        path
      ], signal);
      if ((await (0, import_promises13.stat)(path)).size > 8 * 1024 * 1024) return;
      const bytes = await (0, import_promises13.readFile)(path);
      const pixels = import_electron3.nativeImage.createFromBuffer(bytes).resize({ width: 24, height: 24 }).toBitmap();
      if (!pixels.length) continue;
      if (frames.some((prior) => prior.length === pixels.length && pixels.reduce((delta, value, i) => delta + Math.abs(value - prior[i]), 0) / pixels.length <= 6)) {
        const cover = await this.art.frame(bytes);
        if (cover.rect || cover.width === cover.height) return this.art.read(cover.key);
      }
      frames.push(pixels);
    }
  }
  async finish(input, folder, ffmpeg, request, parent, source) {
    const wait = new AbortController();
    const timeout = (0, import_promises14.setTimeout)(2e3, void 0, { signal: AbortSignal.any([wait.signal, parent]), ref: false });
    const music = await Promise.race([request.task, timeout]);
    const remote = music?.picture && await Promise.race([music.picture, timeout]).finally(() => wait.abort());
    wait.abort();
    parent.throwIfAborted();
    if (!music) {
      request.stop.abort();
      return { path: input, summary: { notice: "\uC74C\uC545 \uC815\uBCF4\uB97C \uC81C\uC2DC\uAC04\uC5D0 \uAC00\uC838\uC624\uC9C0 \uBABB\uD574 MP3\uB9CC \uC800\uC7A5\uD588\uC2B5\uB2C8\uB2E4." } };
    }
    const { tags, status, wantsCover, portraitTask } = music;
    const cover = remote ?? (music.allowFallback && source ? await this.frames(ffmpeg, source, folder, parent).catch(() => void 0) : void 0);
    parent.throwIfAborted();
    const notice = wantsCover && !cover ? "\uC120\uD0DD\uD55C \uCEE4\uBC84\uB97C \uAC00\uC838\uC624\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4." : status === "choose" ? "\uC568\uBC94 \uD310\uBCF8\uC774 \uC5EC\uB7EC \uAC1C\uC5EC\uC11C \uD655\uC778\uB41C \uACE1 \uC815\uBCF4\uB9CC \uC800\uC7A5\uD588\uC2B5\uB2C8\uB2E4." : status === "unmatched" || status === "unavailable" ? "\uC815\uC2DD \uC74C\uC545 \uC815\uBCF4\uB97C \uD655\uC778\uD558\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4." : void 0;
    try {
      if (Object.values(tags).some(Boolean) || cover) await freeSpace(folder, (await (0, import_promises13.stat)(input)).size + (cover?.length ?? 0));
      const path = await tagMp3(ffmpeg, input, folder, tags, cover, parent);
      const summary = { title: tags.title, artist: tags.artist, cover: Boolean(cover), notice };
      return { path, summary, portraitTask };
    } catch {
      parent.throwIfAborted();
      return { path: input, summary: { notice: "\uC74C\uC545 \uC815\uBCF4\uB97C \uC0BD\uC785\uD558\uC9C0 \uBABB\uD574 MP3\uB9CC \uC800\uC7A5\uD588\uC2B5\uB2C8\uB2E4." }, portraitTask };
    }
  }
};
async function savePortrait(path, portrait) {
  const stem = path.slice(0, -(0, import_node_path10.extname)(path).length) + " - artist";
  for (let index = 0; index < 100; index++) {
    const prefix = stem + (index ? " (" + index + ")" : "");
    const image = prefix + "." + portrait.extension;
    const credit = prefix + ".txt";
    let wroteImage = false;
    try {
      await (0, import_promises13.writeFile)(image, portrait.bytes, { flag: "wx" });
      wroteImage = true;
      await (0, import_promises13.writeFile)(credit, portrait.attribution, { flag: "wx" });
      return;
    } catch (error) {
      if (wroteImage) await (0, import_promises13.rm)(image, { force: true }).catch(() => {
      });
      if (error.code !== "EEXIST") throw error;
    }
  }
  throw new Error("No available artist image filename");
}

// src/main.ts
var id = "com.mediadownloader.desktop";
import_electron4.app.setAppUserModelId(id);
import_electron4.protocol.registerSchemesAsPrivileged([{ scheme: "mediaapp", privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
var hasLock = import_electron4.app.requestSingleInstanceLock();
var win;
var splash;
var updater;
var mainStarting = false;
var installerHandoff = false;
var settings;
var history = [];
var workRoot;
var statePath;
var toolsDir;
var bin;
var pending = Promise.resolve();
var active;
var queue;
var musicJobs;
var queueProgress;
var queueStarting;
var confirmingClose = false;
var probing;
var probeDone;
var updating = false;
var closing = false;
var selectedFile;
var analysisCache = new AnalysisCache((url, signal) => inspect(url, bin.yt, bin.deno, signal));
var cachedVideo = (videoId2) => analysisCache.peek(videoId2, bin.ytVersion);
var windowIcon;
function applyWindowsIdentity(window) {
  if (process.platform !== "win32" || !import_electron4.app.isPackaged) return;
  const portable = process.env.PORTABLE_EXECUTABLE_FILE;
  const target = portable && (0, import_node_path11.isAbsolute)(portable) && (0, import_node_path11.extname)(portable).toLowerCase() === ".exe" && (0, import_node_fs6.existsSync)(portable) ? portable : process.execPath;
  window.setAppDetails({
    appId: id,
    appIconPath: target,
    appIconIndex: 0,
    relaunchCommand: '"' + target + '"',
    relaunchDisplayName: "Media Downloader"
  });
}
function windowBackground() {
  return import_electron4.nativeTheme.shouldUseDarkColors ? "#14182b" : "#f3f5fc";
}
function applyWindowTheme() {
  for (const window of [splash, win]) {
    if (window && !window.isDestroyed()) window.setBackgroundColor(windowBackground());
  }
}
function text(input, size = 4096) {
  if (typeof input !== "string" || input.length > size) throw new Failure("\uC785\uB825\uAC12\uC744 \uD655\uC778\uD558\uC138\uC694.");
  return input;
}
function persist() {
  const data = JSON.stringify({ settings, history }, null, 2);
  const save = pending.catch(() => {
  }).then(async () => {
    await (0, import_promises16.writeFile)(statePath + ".partial", data, "utf8");
    await (0, import_promises16.rename)(statePath + ".partial", statePath);
  });
  pending = save;
  return save;
}
function handle(name, execute, allowSplash = false) {
  import_electron4.ipcMain.handle(name, async (event, input) => {
    const frame = event.senderFrame;
    const owner = [win, allowSplash ? splash : void 0].find((window) => window?.webContents === event.sender);
    if (!owner || frame !== owner.webContents.mainFrame || !frame.url.startsWith("mediaapp://ui/")) {
      return { ok: false, error: "\uC694\uCCAD \uAD8C\uD55C\uC774 \uC5C6\uC2B5\uB2C8\uB2E4." };
    }
    try {
      return { ok: true, value: await execute(input) };
    } catch (error) {
      return error instanceof Failure ? { ok: false, error: error.message, detail: error.detail } : { ok: false, error: "\uC791\uC5C5\uC744 \uCC98\uB9AC\uD558\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4.", detail: error?.code ?? "\uC785\uB825 \uB610\uB294 \uB3C4\uAD6C \uC2E4\uD589 \uC624\uB958" };
    }
  });
}
function assertIdle() {
  if (active || queueStarting || probing || updating || closing) throw new Failure("\uB2E4\uB978 \uC791\uC5C5\uC774 \uC9C4\uD589 \uC911\uC785\uB2C8\uB2E4.");
}
async function recordSaved(item) {
  if (!history.some((other) => item.id === other.id)) history = [item, ...history].slice(0, 200);
  await persist();
}
function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}
function pumpQueue() {
  if (queueStarting || active || probing || updating || closing) return;
  queueStarting = queue.next(() => !active && !probing && !updating && !closing).then(async (row) => {
    if (!row) return;
    if (closing || updating || !queue.snapshot().enabled) {
      await queue.finish(row.id, { status: "waiting" }, recordSaved);
      return;
    }
    runJob({ ...row.options, source: "youtube", input: "https://www.youtube.com/watch?v=" + row.videoId }, row.folder, row);
  }).catch(() => {
    queue.stopWithError();
  }).finally(() => {
    queueStarting = void 0;
  });
}
async function start(value) {
  assertIdle();
  if (!value || typeof value !== "object") throw new Failure("\uBCC0\uD658 \uC785\uB825\uC744 \uD655\uC778\uD558\uC138\uC694.");
  const { source, input, name, format, quality, mode, gpu, music } = value;
  if (source !== "file" && source !== "youtube" || format !== "mp4" && format !== "mp3" || !qualities[format].includes(quality) || format === "mp4" && (source === "file" ? quality === "best" : quality === "original")) {
    throw new Failure("\uC9C0\uC6D0\uB418\uB294 \uD615\uC2DD\uACFC \uD488\uC9C8\uC744 \uC120\uD0DD\uD558\uC138\uC694.");
  }
  if (mode !== void 0 && mode !== "original" && mode !== "compatible" || gpu !== void 0 && typeof gpu !== "boolean") throw new Failure("MP4 \uCC98\uB9AC \uBC29\uC2DD\uC744 \uD655\uC778\uD558\uC138\uC694.");
  text(input);
  text(name, 180);
  if (source === "youtube") {
    if (music !== void 0 && (!settings.musicTagging || format !== "mp3" || !musicOptions(music))) throw new Failure("\uC74C\uC545 \uC815\uBCF4 \uC124\uC815\uC744 \uD655\uC778\uD558\uC138\uC694.");
    const added = await queue.add({ links: input, options: { name, format, quality, mode, gpu, music }, start: true }, settings.folder, cachedVideo);
    if (!added.added) throw new Failure(added.issues[0]?.error ?? "\uB2E4\uC6B4\uB85C\uB4DC\uB97C \uB4F1\uB85D\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
    pumpQueue();
    return;
  }
  if (input !== selectedFile) throw new Failure("\uD30C\uC77C \uC120\uD0DD \uCC3D \uB610\uB294 \uB4DC\uB798\uADF8 \uC564 \uB4DC\uB86D\uC73C\uB85C \uD30C\uC77C\uC744 \uC120\uD0DD\uD558\uC138\uC694.");
  runJob({ source, input, name, format, quality, mode, gpu }, settings.folder);
}
function runJob(options, folder, queued) {
  const { source, input, name, format } = options;
  const stop = new AbortController();
  const work = (0, import_node_path11.join)(workRoot, (0, import_node_crypto5.randomUUID)());
  const started = Date.now();
  const binaries = { ...bin };
  let state = { phase: "preparing", progress: null, elapsed: 0, eta: null, speed: "" };
  let lastSent = 0;
  let title = "";
  let media = queued?.media;
  let music;
  let musicVideo;
  let outcome;
  const report = (update) => {
    const now = Date.now();
    const transition = update.phase !== void 0 && update.phase !== state.phase;
    state = { ...state, ...update, elapsed: (now - started) / 1e3 };
    if (queued) queueProgress = { id: queued.id, job: state, title: title || void 0, media };
    if (!transition && !update.notice && now - lastSent < 250) return;
    lastSent = now;
    if (queued) send("queue-progress", queueProgress);
    else send("job", state);
  };
  const done = (async () => {
    let checking = false;
    const ticker = setInterval(() => {
      report({});
      if (checking || stop.signal.aborted) return;
      checking = true;
      void Promise.all([freeSpace(workRoot), freeSpace(folder)]).catch(() => stop.abort(new Failure("\uC800\uC7A5 \uACF5\uAC04\uC744 \uD655\uC778\uD558\uC138\uC694."))).finally(() => {
        checking = false;
      });
    }, 1e3);
    try {
      report({});
      if (source === "file") await localFile(input);
      await Promise.all([freeSpace(workRoot), freeSpace(folder)]);
      await (0, import_promises16.mkdir)(work);
      let result = await render(options, binaries, work, report, stop.signal, {
        analysis: (url, signal, refresh) => analysisCache.get(url, binaries.ytVersion, signal, refresh),
        outputFolder: folder,
        onVideo: (video) => {
          title = video.title;
          media = queueMedia(video);
        },
        onMusic: options.music ? (analysis) => {
          music = musicJobs.begin(analysis, options.music, stop.signal);
        } : void 0,
        onMusicVideo: options.music ? (path, duration) => {
          musicVideo = { path, duration };
        } : void 0,
        onOutput: (output) => {
          if (media) media = queueMedia({ ...media, output });
        }
      });
      let finishedMusic;
      if (music) {
        report({ phase: "tagging", progress: null, eta: null, speed: "" });
        finishedMusic = await musicJobs.finish(result, work, binaries.ffmpeg, music, stop.signal, musicVideo);
        result = finishedMusic.path;
        if (media) media = { ...media, music: finishedMusic.summary };
      }
      report({ phase: "saving", progress: null, eta: null, speed: "" });
      let item;
      let note;
      if (queued) ({ item, note } = await queue.publish(queued, result, title, stop.signal, recordSaved, media));
      else {
        const saved = await publish(result, folder, name || (0, import_node_path11.basename)(input, (0, import_node_path11.extname)(input)), format, stop.signal);
        item = { ...saved, format, id: (0, import_node_crypto5.randomUUID)(), at: (/* @__PURE__ */ new Date()).toISOString() };
        note = await recordSaved(item).then(() => void 0, () => "\uD30C\uC77C\uC744 \uC800\uC7A5\uD588\uC9C0\uB9CC \uC791\uC5C5 \uAE30\uB85D\uC744 \uAE30\uB85D\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
      }
      if (options.music?.portrait) {
        const portrait = await Promise.race([finishedMusic?.portraitTask, (0, import_promises15.setTimeout)(1500, void 0, { ref: false })]);
        const saved = portrait && !stop.signal.aborted && await savePortrait(item.path, portrait).then(() => true, () => false);
        if (!saved) note = [note, "\uB77C\uC774\uC120\uC2A4\uB97C \uD655\uC778\uD55C \uC544\uD2F0\uC2A4\uD2B8 \uC0AC\uC9C4\uC744 \uBCC4\uB3C4\uB85C \uC800\uC7A5\uD558\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4."].filter(Boolean).join(" ");
      }
      outcome = { status: "done", item, error: note };
      report({ phase: "done", progress: 100, eta: 0, item, error: note, notice: finishedMusic?.summary.notice });
      try {
        if (import_electron4.Notification.isSupported()) new import_electron4.Notification({
          title: "Media Downloader \xB7 \uC800\uC7A5 \uC644\uB8CC",
          body: item.name,
          icon: windowIcon
        }).show();
      } catch {
      }
    } catch (error) {
      const problem = stop.signal.aborted ? stop.signal.reason : error;
      const cancelled = stop.signal.aborted && (!problem || problem?.name === "AbortError");
      outcome = {
        status: cancelled ? closing ? "interrupted" : "cancelled" : "failed",
        error: problem instanceof Failure ? problem.message : stop.signal.aborted ? "\uC791\uC5C5\uC744 \uCDE8\uC18C\uD588\uC2B5\uB2C8\uB2E4." : "\uBBF8\uB514\uC5B4 \uC791\uC5C5\uC744 \uC644\uB8CC\uD558\uC9C0 \uBABB\uD588\uC2B5\uB2C8\uB2E4.",
        detail: problem instanceof Failure ? problem.detail : problem?.code
      };
      report({ phase: cancelled ? "cancelled" : "failed", progress: null, eta: null, speed: "", error: outcome.error, detail: outcome.detail });
    } finally {
      music?.stop.abort();
      clearInterval(ticker);
      const cleaned = await (0, import_promises16.rm)(work, { recursive: true, force: true, maxRetries: 3 }).then(() => true, () => false);
      if (!cleaned && queued) queue.stopWithError("\uC784\uC2DC \uD30C\uC77C\uC744 \uC815\uB9AC\uD558\uC9C0 \uBABB\uD574 \uC2E4\uD589\uC744 \uBA48\uCDC4\uC2B5\uB2C8\uB2E4.");
      if (queued && outcome) {
        await queue.finish(queued.id, { ...outcome, title: title || queued.title, media }, recordSaved).catch(() => queue.stopWithError());
        queueProgress = void 0;
      }
    }
  })().finally(() => {
    active = void 0;
    pumpQueue();
  });
  active = { stop, done, queueId: queued?.id };
}
async function chooseUpdated(signal) {
  const folder = (0, import_node_path11.join)(import_electron4.app.getPath("userData"), "updates");
  const bundledFile = (0, import_node_path11.join)(toolsDir, "yt-dlp.exe");
  bin.yt = bundledFile;
  const bundled = await bundledYtVersion(bundledFile, signal).catch(() => void 0);
  bin.ytVersion = bundled;
  for (const version2 of (await cachedYtVersions(folder)).slice(0, 3)) {
    signal.throwIfAborted();
    if (bundled && compareVersions(version2, bundled) <= 0) break;
    const file = await cachedYtFile(folder, version2, signal).catch(() => void 0);
    if (file) {
      bin.yt = file;
      bin.ytVersion = version2;
      return version2;
    }
  }
  return bundled || "\uC2E4\uD589\uD560 \uC218 \uC5C6\uC74C";
}
async function initialize() {
  const dataDir = import_electron4.app.getPath("userData");
  await (0, import_promises16.mkdir)(dataDir, { recursive: true });
  workRoot = (0, import_node_path11.join)(dataDir, "media-work");
  await ensureWorkDirectory(workRoot);
  statePath = (0, import_node_path11.join)(dataDir, "settings.json");
  settings = { folder: import_electron4.app.getPath("downloads"), theme: "system", checkAppUpdates: true, autoUpdateYt: true };
  try {
    const saved = JSON.parse(await (0, import_promises16.readFile)(statePath, "utf8"));
    if (typeof saved.settings?.folder === "string" && (await (0, import_promises16.stat)(saved.settings.folder).catch(() => null))?.isDirectory()) {
      settings.folder = saved.settings.folder;
    }
    if (["light", "dark", "system"].includes(saved.settings?.theme)) settings.theme = saved.settings.theme;
    if (saved.settings?.sidebar === "compact" || saved.settings?.sidebar === "expanded") settings.sidebar = saved.settings.sidebar;
    if (typeof saved.settings?.checkAppUpdates === "boolean") settings.checkAppUpdates = saved.settings.checkAppUpdates;
    if (typeof saved.settings?.autoUpdateYt === "boolean") settings.autoUpdateYt = saved.settings.autoUpdateYt;
    if (saved.settings?.musicConsent === true) {
      settings.musicConsent = true;
      settings.musicTagging = saved.settings.musicTagging === true;
    }
    if (Array.isArray(saved.history)) history = saved.history.filter((item) => item && typeof item.id === "string" && typeof item.name === "string" && typeof item.path === "string" && typeof item.at === "string" && ["mp4", "mp3"].includes(item.format)).slice(0, 200);
  } catch {
  }
  queue = new DownloadQueue((0, import_node_path11.join)(dataDir, "download-queue.json"), (value) => send("queue", value));
  musicJobs = new MusicJobs(
    (0, import_node_path11.join)(dataDir, "music-covers"),
    "MediaDownloader/" + import_electron4.app.getVersion() + " (https://github.com/jstetgse/Media-Downloader-Releases/issues)",
    () => queue.musicCovers()
  );
  await queue.initialize(recordSaved);
  import_electron4.nativeTheme.themeSource = settings.theme;
  toolsDir = import_electron4.app.isPackaged ? (0, import_node_path11.join)(process.resourcesPath, "tools") : (0, import_node_path11.join)(import_electron4.app.getAppPath(), "tools-bin");
  bin = {
    yt: (0, import_node_path11.join)(toolsDir, "yt-dlp.exe"),
    ffmpeg: (0, import_node_path11.join)(toolsDir, "ffmpeg.exe"),
    ffprobe: (0, import_node_path11.join)(toolsDir, "ffprobe.exe"),
    deno: (0, import_node_path11.join)(toolsDir, "deno.exe")
  };
  updater = new Updater(bin, settings, (state) => {
    for (const window of [splash, win]) if (window && !window.isDestroyed()) window.webContents.send("update-status", state);
  });
  handle("state", () => ({ settings, history }));
  handle("music-preference", async (value) => {
    const { enabled, consent } = value ?? {};
    if (typeof enabled !== "boolean" || typeof consent !== "boolean" || enabled && !settings.musicConsent && !consent) {
      throw new Failure("\uC790\uB3D9 \uD0DC\uAE45 \uAC80\uC0C9\uC5D0 \uB3D9\uC758\uD574 \uC8FC\uC138\uC694.");
    }
    settings.musicConsent = settings.musicConsent === true || enabled && consent;
    settings.musicTagging = enabled;
    await persist();
  });
  handle("music-preview", async (value) => {
    const { url, edition, id: id2 } = value ?? {};
    const row = id2 === void 0 ? void 0 : queue.musicRow(text(id2, 64));
    if (id2 !== void 0 ? !row?.options.music : !settings.musicTagging) throw new Failure("\uC74C\uC545 \uC815\uBCF4 \uC790\uB3D9 \uCD94\uAC00\uB97C \uBA3C\uC800 \uCF1C\uC138\uC694.");
    if (edition !== void 0 && (typeof edition !== "string" || !mbid.test(edition))) throw new Failure("\uC568\uBC94 \uD310\uBCF8\uC744 \uD655\uC778\uD558\uC138\uC694.");
    const target = row ? "https://www.youtube.com/watch?v=" + row.videoId : canonical(text(url, 2048)).url;
    const { analysis } = await analysisCache.get(target, bin.ytVersion, AbortSignal.timeout(35e3));
    return musicJobs.preview(analysis, AbortSignal.timeout(8e3), edition);
  });
  handle("music-cover", async () => {
    const result = await import_electron4.dialog.showOpenDialog(win, { properties: ["openFile"], filters: [{ name: "\uC568\uBC94 \uCEE4\uBC84", extensions: ["png", "jpg", "jpeg"] }] });
    if (result.canceled || !result.filePaths[0]) return;
    return musicJobs.art.custom(result.filePaths[0]).catch(() => {
      throw new Failure("8 MB \uC774\uD558\uC758 JPEG \uB610\uB294 PNG \uC774\uBBF8\uC9C0\uB97C \uC120\uD0DD\uD558\uC138\uC694.");
    });
  });
  handle("music-youtube-cover", async (value) => {
    const { url, id: id2 } = value ?? {};
    const row = id2 === void 0 ? void 0 : queue.musicRow(text(id2, 64));
    if (id2 !== void 0 ? !row?.options.music : !settings.musicTagging) throw new Failure("\uC74C\uC545 \uC815\uBCF4 \uC790\uB3D9 \uCD94\uAC00\uB97C \uBA3C\uC800 \uCF1C\uC138\uC694.");
    const target = row ? "https://www.youtube.com/watch?v=" + row.videoId : canonical(text(url, 2048)).url;
    const signal = AbortSignal.timeout(12e3);
    const { analysis } = await analysisCache.get(target, bin.ytVersion, signal);
    return musicJobs.art.youtube(analysis, signal);
  });
  handle("music-crop", async (value) => {
    const { cover, mode, rect } = value ?? {};
    const selected = musicCover(cover);
    if (!selected || mode !== "original" && mode !== "auto" && mode !== "square" && mode !== "manual") {
      throw new Failure("\uC774\uBBF8\uC9C0 \uCC98\uB9AC \uBC29\uC2DD\uC744 \uD655\uC778\uD558\uC138\uC694.");
    }
    return musicJobs.art.crop(selected, mode, rect).catch(() => {
      throw new Failure("\uCEE4\uBC84\uB97C \uCC98\uB9AC\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4. \uC774\uBBF8\uC9C0\uB098 \uD06C\uB86D \uC601\uC5ED\uC744 \uD655\uC778\uD558\uC138\uC694.");
    });
  });
  handle("music-cover-pins", (value) => {
    const { editor, covers } = value ?? {};
    if (typeof editor !== "string" || !mbid.test(editor) || !Array.isArray(covers) || covers.length > 3) throw new Failure("\uCEE4\uBC84 \uC138\uC158\uC744 \uD655\uC778\uD558\uC138\uC694.");
    musicJobs.art.pins(editor, covers.map(musicCover).filter((cover) => cover !== void 0));
  });
  handle("music-cache-clear", () => musicJobs.art.clear());
  handle("music-queue-edit", async (value) => {
    const { id: id2, music } = value ?? {};
    const row = queue.musicRow(text(id2, 64));
    if (!row || !row.options.music && music !== null) throw new Failure("\uC74C\uC545 \uC815\uBCF4 \uC790\uB3D9 \uCD94\uAC00\uAC00 \uCF1C\uC9C4 \uB300\uAE30 \uC791\uC5C5\uB9CC \uC218\uC815\uD560 \uC218 \uC788\uC2B5\uB2C8\uB2E4.");
    const options = musicOptions(music);
    if (music !== null && !options) throw new Failure("\uC74C\uC545 \uC815\uBCF4 \uC124\uC815\uC744 \uD655\uC778\uD558\uC138\uC694.");
    await queue.editMusic(row.id, options);
  });
  handle("theme", async (value) => {
    if (value !== "system" && value !== "light" && value !== "dark") throw new Failure("\uD14C\uB9C8 \uC635\uC158\uC744 \uD655\uC778\uD558\uC138\uC694.");
    settings.theme = value;
    import_electron4.nativeTheme.themeSource = value;
    applyWindowTheme();
    await persist();
  });
  handle("sidebar", async (value) => {
    if (value !== "compact" && value !== "expanded") throw new Failure("\uC0AC\uC774\uB4DC\uBC14 \uD45C\uC2DC \uC635\uC158\uC744 \uD655\uC778\uD558\uC138\uC694.");
    settings.sidebar = value;
    await persist();
  });
  handle("folder", async () => {
    const { canceled, filePaths } = await import_electron4.dialog.showOpenDialog(win, { properties: ["openDirectory", "createDirectory"], defaultPath: settings.folder });
    if (canceled) return;
    settings.folder = filePaths[0];
    await persist();
    return filePaths[0];
  });
  handle("file", async () => {
    const { canceled, filePaths } = await import_electron4.dialog.showOpenDialog(win, { properties: ["openFile"] });
    if (canceled) return;
    const path = await localFile(filePaths[0]);
    selectedFile = path;
    return path;
  });
  handle("drop", async (value) => {
    const path = await localFile(text(value));
    selectedFile = path;
    return path;
  });
  handle("paste", async () => (await import_electron4.clipboard.readText()).trim().slice(0, 2048));
  handle("copy", (value) => import_electron4.clipboard.writeText(text(value, 4e3)));
  handle("inspect", async (value) => {
    assertIdle();
    const url = text(value, 2048);
    const stop = new AbortController();
    probing = stop;
    const task = analysisCache.get(url, bin.ytVersion, AbortSignal.any([stop.signal, AbortSignal.timeout(35e3)]));
    probeDone = task;
    try {
      return (await task).analysis.video;
    } catch (error) {
      if (error instanceof Failure) throw error;
      throw new Failure(stop.signal.aborted ? "\uBD84\uC11D\uC744 \uCDE8\uC18C\uD588\uC2B5\uB2C8\uB2E4." : "\uC601\uC0C1 \uC815\uBCF4\uB97C \uC77D\uC744 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
    } finally {
      probing = void 0;
      probeDone = void 0;
      pumpQueue();
    }
  });
  handle("start", start);
  handle("cancel", async () => {
    probing?.abort();
    if (active && !active.queueId) {
      active.stop.abort();
      await active.done;
    }
  });
  handle("queue-state", () => ({ ...queue.snapshot(), active: queueProgress }));
  handle("queue-add", async (value) => {
    if (closing || installerHandoff) throw new Failure("\uD504\uB85C\uADF8\uB7A8\uC774 \uC885\uB8CC \uC911\uC785\uB2C8\uB2E4.");
    if (updating && value?.start === true) throw new Failure("\uC5C5\uB370\uC774\uD2B8\uAC00 \uB05D\uB09C \uB4A4 \uB300\uAE30\uC5F4\uC744 \uC2DC\uC791\uD558\uC138\uC694.");
    const input = value;
    if (input?.options?.music !== void 0 && !settings.musicTagging) throw new Failure("\uC74C\uC545 \uC815\uBCF4 \uC790\uB3D9 \uCD94\uAC00\uB97C \uBA3C\uC800 \uCF1C\uC138\uC694.");
    const result = await queue.add(input, settings.folder, cachedVideo);
    pumpQueue();
    return result;
  });
  handle("queue-command", async (value) => {
    if (!value || typeof value !== "object" || closing || installerHandoff) throw new Failure("\uC2E4\uD589\uD560 \uC218 \uC5C6\uB294 \uC694\uCCAD\uC785\uB2C8\uB2E4.");
    const command = value;
    const action = command.action;
    if (action === "pause" || action === "resume") {
      if (action === "resume" && updating) throw new Failure("\uC5C5\uB370\uC774\uD2B8\uAC00 \uB05D\uB09C \uB4A4 \uB300\uAE30\uC5F4\uC744 \uC2DC\uC791\uD558\uC138\uC694.");
      queue.enable(action === "resume");
    } else if (action === "up" || action === "down" || action === "remove" || action === "retry") {
      await queue.edit(text(command.id, 64), action, recordSaved);
    } else if (action === "cancel") {
      if (!active || active.queueId !== text(command.id, 64)) throw new Failure("\uC9C4\uD589 \uC911\uC778 \uC791\uC5C5\uC744 \uCC3E\uC744 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
      const job = active;
      job.stop.abort();
      await job.done;
    } else throw new Failure("\uC54C \uC218 \uC5C6\uB294 \uC694\uCCAD\uC785\uB2C8\uB2E4.");
    pumpQueue();
  });
  handle("reveal", async (value) => {
    const item = history.find((entry) => entry.id === text(value, 64));
    const result = item ?? queue.snapshot().rows.find((row) => row.item?.id === value)?.item;
    if (!result || !(await (0, import_promises16.stat)(result.path).catch(() => null))?.isFile()) throw new Failure("\uC800\uC7A5\uB41C \uD30C\uC77C\uC744 \uCC3E\uC744 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
    import_electron4.shell.showItemInFolder(result.path);
  });
  handle("remove", async (value) => {
    history = history.filter((entry) => entry.id !== text(value, 64));
    await persist();
  });
  handle("update-state", () => updater.snapshot(), true);
  handle("update-preferences", async (value) => {
    const next = value;
    if (typeof next?.checkAppUpdates !== "boolean" || typeof next.autoUpdateYt !== "boolean") {
      throw new Failure("\uC5C5\uB370\uC774\uD2B8 \uC124\uC815\uC744 \uD655\uC778\uD558\uC138\uC694.");
    }
    settings.checkAppUpdates = next.checkAppUpdates;
    settings.autoUpdateYt = next.autoUpdateYt;
    await persist();
  });
  handle("check-updates", async () => {
    assertIdle();
    updating = true;
    try {
      await updater.check(true, chooseUpdated);
    } finally {
      updating = false;
      pumpQueue();
    }
  });
  handle("apply-update", async () => {
    if (updating || closing || installerHandoff) throw new Failure("\uC774\uBBF8 \uC5C5\uB370\uC774\uD2B8\uB97C \uCC98\uB9AC\uD558\uACE0 \uC788\uC2B5\uB2C8\uB2E4.");
    updating = true;
    queue.enable(false);
    try {
      if (active || queueStarting || probeDone) send("update-wait", true);
      await Promise.allSettled([queueStarting, active?.done, probeDone]);
      if (closing) return;
      await updater.apply(win ?? splash, async () => {
        await queue.drain();
        await pending;
      }, () => {
        installerHandoff = true;
        import_electron4.app.quit();
      });
    } finally {
      updating = false;
      send("update-wait", false);
      await showMainIfReady();
    }
  }, true);
  handle("skip-update", async () => {
    if (updater.snapshot().busy) updater.skip();
    else {
      updater.dismiss();
      await showMainIfReady();
    }
  }, true);
}
function windowSecurity(window) {
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.webContents.session.setPermissionRequestHandler((_web, _permission, callback) => callback(false));
}
var webPreferences = { preload: (0, import_node_path11.join)(__dirname, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false };
async function showMainIfReady() {
  const state = updater.snapshot();
  if (!splash || closing || installerHandoff || mainStarting || state.busy || state.offer) return;
  mainStarting = true;
  win = new import_electron4.BrowserWindow({
    width: 1080,
    height: 790,
    minWidth: 630,
    minHeight: 560,
    show: false,
    autoHideMenuBar: true,
    icon: windowIcon,
    backgroundColor: windowBackground(),
    webPreferences
  });
  applyWindowsIdentity(win);
  windowSecurity(win);
  win.on("close", (event) => {
    if (closing || installerHandoff || !active && !queueStarting && !probing) return;
    event.preventDefault();
    if (confirmingClose || !win) return;
    confirmingClose = true;
    void import_electron4.dialog.showMessageBox(win, {
      type: "question",
      title: "Media Downloader",
      message: "\uC9C4\uD589 \uC911\uC778 \uC791\uC5C5\uC774 \uC788\uC2B5\uB2C8\uB2E4.",
      detail: "\uC9C0\uAE08 \uC885\uB8CC\uD558\uBA74 \uD604\uC7AC \uC791\uC5C5\uC774 \uC911\uB2E8\uB429\uB2C8\uB2E4. \uB300\uAE30 \uBAA9\uB85D\uACFC \uC800\uC7A5\uB41C \uD30C\uC77C\uC740 \uBCF4\uC874\uB429\uB2C8\uB2E4.",
      buttons: ["\uACC4\uC18D \uC0AC\uC6A9", "\uC911\uB2E8\uD558\uACE0 \uC885\uB8CC"],
      defaultId: 0,
      cancelId: 0,
      noLink: true
    }).then(({ response }) => {
      if (response === 1) import_electron4.app.quit();
    }).finally(() => {
      confirmingClose = false;
    });
  });
  try {
    await win.loadURL("mediaapp://ui/");
    win.show();
    splash.destroy();
    splash = void 0;
  } catch {
    import_electron4.dialog.showErrorBox("Media Downloader", "\uD504\uB85C\uADF8\uB7A8 \uD654\uBA74\uC744 \uC5F4 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
    import_electron4.app.quit();
  }
}
if (!hasLock) import_electron4.app.quit();
else {
  import_electron4.nativeTheme.on("updated", applyWindowTheme);
  import_electron4.app.on("second-instance", () => {
    const window = splash ?? win;
    if (window?.isMinimized()) window.restore();
    window?.show();
    window?.focus();
  });
  import_electron4.app.on("window-all-closed", () => import_electron4.app.quit());
  import_electron4.app.on("before-quit", (event) => {
    if (!installerHandoff) updater?.skip();
    if (closing || !queue) return;
    event.preventDefault();
    closing = true;
    queue.enable(false);
    active?.stop.abort();
    probing?.abort();
    void Promise.allSettled([active?.done, queueStarting, probeDone, queue.drain(), pending]).then(() => import_electron4.app.quit());
  });
  void import_electron4.app.whenReady().then(async () => {
    const dist = (0, import_node_path11.join)(import_electron4.app.getAppPath(), "dist");
    import_electron4.protocol.handle("mediaapp", async (request) => {
      const url = new URL(request.url);
      if (url.hostname === "ui" && request.method === "GET") {
        const cover = url.pathname.match(/^\/music-cover\/([^/]+)$/)?.[1];
        const record = url.pathname.match(/^\/saved-cover\/([\da-f-]{36})$/)?.[1];
        if (cover || record) {
          const item = record && (history.find((item2) => item2.id === record) ?? queue?.snapshot().rows.find((row) => row.item?.id === record)?.item);
          const data = cover && imageKey.test(cover) ? await musicJobs?.art.read(cover) : item && item.format === "mp3" && item.music?.cover && (0, import_node_path11.isAbsolute)(item.path) && (0, import_node_path11.extname)(item.path).toLowerCase() === ".mp3" ? await embeddedCover(item.path).catch(() => void 0) : void 0;
          return data ? new Response(new Uint8Array(data), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store" } }) : new Response(null, { status: 404 });
        }
      }
      const path = (0, import_node_path11.resolve)(dist, "." + decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname));
      if (url.hostname !== "ui" || !path.startsWith(dist + import_node_path11.sep)) return new Response(null, { status: 404 });
      return import_electron4.net.fetch((0, import_node_url.pathToFileURL)(path).toString());
    });
    await initialize();
    const icon = import_electron4.nativeImage.createFromPath(import_electron4.app.isPackaged ? (0, import_node_path11.join)(process.resourcesPath, "icon.ico") : (0, import_node_path11.join)(dist, "icon.ico"));
    if (!icon.isEmpty()) windowIcon = icon;
    splash = new import_electron4.BrowserWindow({
      width: 510,
      height: 355,
      show: false,
      resizable: false,
      maximizable: false,
      autoHideMenuBar: true,
      title: "Media Downloader \uC2DC\uC791",
      icon: windowIcon,
      backgroundColor: windowBackground(),
      webPreferences
    });
    applyWindowsIdentity(splash);
    windowSecurity(splash);
    splash.once("ready-to-show", () => splash?.show());
    splash.on("close", (event) => {
      if (installerHandoff || !updater.snapshot().busy) return;
      event.preventDefault();
      updater.skip();
    });
    await splash.loadURL("mediaapp://ui/?splash");
    const outcome = process.argv.find((arg) => /^--md-update-result=(success|failed)$/.test(arg))?.split("=")[1];
    await Promise.all([updater.cleanStaging(), cleanWorkDirectories(
      workRoot,
      /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
    )]);
    await updater.check(false, chooseUpdated, outcome);
    await showMainIfReady();
  }).catch(() => {
    import_electron4.dialog.showErrorBox("Media Downloader", "\uD504\uB85C\uADF8\uB7A8 \uB370\uC774\uD130\uB97C \uCD08\uAE30\uD654\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
    import_electron4.app.quit();
  });
}
