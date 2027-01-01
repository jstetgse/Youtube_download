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

// scripts/test-media-regression.ts
var import_strict = __toESM(require("node:assert/strict"), 1);
var import_promises3 = require("node:fs/promises");
var import_node_os = require("node:os");
var import_node_path3 = require("node:path");

// src/mp4.ts
var import_promises = require("node:fs/promises");
var import_node_path = require("node:path");

// src/tools.ts
var import_node_child_process = require("node:child_process");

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
  return new Promise((resolve2, reject) => {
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
      else if (code === 0) resolve2(stdout);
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
  const tracks = Array.isArray(data.formats) ? data.formats : [];
  const formats = tracks.filter(
    (track) => !!track && typeof track === "object" && "format_id" in track && typeof track.format_id === "string"
  ).map(({ format_id, height, fps, dynamic_range, ext, vcodec, acodec, language_preference, filesize, filesize_approx }) => ({ format_id, height, fps, dynamic_range, ext, vcodec, acodec, language_preference, filesize, filesize_approx }));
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

// src/mp4.ts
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
  const [, id, percent, speed, eta] = line.split("|");
  const parsed = Number.parseFloat(percent);
  const index = ids?.indexOf(id) ?? 0;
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
async function receiveMp4(url, ids, bin, work, report, signal) {
  report({ phase: "receiving", progress: null, eta: null, speed: "" });
  await run(
    bin.yt,
    [
      ...youtubeArgs(bin.deno),
      "--ffmpeg-location",
      bin.ffmpeg,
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
  const files = await (0, import_promises.readdir)(work);
  return ids.map((id) => {
    const matches = files.filter((file) => file.startsWith("track-" + id + ".") && /^[\w-]+\.(mp4|m4a|mkv|webm|opus|aac|mp3|ts|ogg|mov|flac)$/.test(file));
    if (matches.length !== 1) throw new Failure("\uBC1B\uC740 \uBBF8\uB514\uC5B4 \uC2A4\uD2B8\uB9BC\uC744 \uD655\uC778\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
    return (0, import_node_path.join)(work, matches[0]);
  });
}
async function probe(file, bin, signal) {
  return JSON.parse(await run(bin.ffprobe, ["-v", "error", ...safeInput, "-show_streams", "-show_format", "-of", "json", file], signal));
}
function processingProgress(report, duration) {
  const start = Date.now();
  return (line) => {
    if (!line.startsWith("out_time_us=")) return;
    const position = Number(line.slice(12)) / 1e6;
    if (position > 0 && duration > 0) {
      const elapsed = (Date.now() - start) / 1e3;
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
async function availableGpu(bin, video, hdr, signal) {
  signal.throwIfAborted();
  const info = await (0, import_promises.stat)(bin.ffmpeg);
  const fps = video.r_frame_rate && /^[1-9]\d{0,6}\/[1-9]\d{0,6}$/.test(video.r_frame_rate) ? video.r_frame_rate : "60";
  const key = JSON.stringify([
    bin.ffmpeg,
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
        bin.ffmpeg,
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
async function makeYoutubeMp4(files, options, bin, work, report, signal, expectedHeight, durationHint = 0) {
  report({ phase: "probing", progress: null, eta: null, speed: "" });
  const [source, separateAudio] = await Promise.all(files.map((file) => probe(file, bin, signal)));
  const video = source.streams.find((stream) => stream.codec_type === "video" && !stream.disposition?.attached_pic);
  const audio = (separateAudio ?? source).streams.find((stream) => stream.codec_type === "audio");
  if (!video || separateAudio && !audio || expectedHeight !== void 0 && video.height !== expectedHeight) {
    throw new Failure("\uC120\uD0DD\uD55C \uD574\uC0C1\uB3C4 \uB610\uB294 \uC74C\uC6D0 \uC2A4\uD2B8\uB9BC\uC744 \uD655\uC778\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
  }
  const hdr = ["smpte2084", "arib-std-b67"].includes(video.color_transfer ?? "");
  const dolby = video.side_data_list?.some((data) => /dovi|dolby vision/i.test(data.side_data_type));
  const compatible = options.mode === "compatible";
  const encodeVideo = compatible && (video.codec_name !== "h264" || video.pix_fmt !== "yuv420p" || hdr || dolby);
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
  if (files.length === 1 && !encodeVideo && !encodeAudio && /\.mp4$/i.test(files[0]) && source.format?.format_name?.split(",").includes("mp4") && source.streams.every((stream) => stream === video || stream === audio)) return files[0];
  const result = (0, import_node_path.join)(work, "result.mp4");
  const duration = Number(source.format?.duration ?? durationHint);
  const phase = encodeVideo ? encodeAudio ? "encoding_both" : "encoding_video" : encodeAudio ? "encoding_audio" : "merging";
  const hdrNotice = encodeVideo && hdr ? "HDR\uC744 SDR\uB85C \uBCC0\uD658\uD569\uB2C8\uB2E4." : "";
  let notice = hdrNotice;
  let gpu;
  let gpuKey;
  if (encodeVideo && options.gpu) {
    report({ phase: "checking_gpu", notice: hdrNotice });
    const available = await availableGpu(bin, video, hdr, signal);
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
      bin.ffmpeg,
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
    await (0, import_promises.rm)(result, { force: true });
    notice = [hdrNotice, "GPU \uC778\uCF54\uB529\uC5D0 \uC2E4\uD328\uD574 CPU\uB85C \uB2E4\uC2DC \uCC98\uB9AC\uD569\uB2C8\uB2E4."].filter(Boolean).join(" ");
    await mux();
  }
  signal.throwIfAborted();
  if (!(await (0, import_promises.stat)(result)).size) throw new Failure("\uC0DD\uC131\uB41C \uD30C\uC77C\uC774 \uBE44\uC5B4 \uC788\uC2B5\uB2C8\uB2E4.");
  if (!encodeVideo) {
    const output = (await probe(result, bin, signal)).streams.find((stream) => stream.codec_type === "video");
    const fields = ["codec_name", "width", "height", "pix_fmt", "color_transfer", "color_primaries", "color_space", "color_range"];
    if (!output || fields.some((field) => isKnownColor(String(video[field] ?? "")) && output[field] !== video[field]) || dolby && !output.side_data_list?.some((data) => /dovi|dolby vision/i.test(data.side_data_type))) {
      throw new Failure("\uC6D0\uBCF8 \uC601\uC0C1\uC758 \uCF54\uB371 \uB610\uB294 \uC0C9\uC0C1 \uC815\uBCF4\uB97C \uBCF4\uC874\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4. \uD638\uD658\uC131 \uC6B0\uC120 \uBAA8\uB4DC\uB97C \uC120\uD0DD\uD558\uC138\uC694.");
    }
  }
  return result;
}

// src/media.ts
var import_promises2 = require("node:fs/promises");
var import_node_path2 = require("node:path");
var videoQualities = ["2160", "1440", "1080", "720", "480", "360"];
var qualities = { mp3: ["128", "192", "256", "320"], mp4: ["best", "original", ...videoQualities] };
async function freeSpace(folder, bytes = 0) {
  const disk = await (0, import_promises2.statfs)(folder);
  const minimum = 256 * 1024 * 1024 + bytes;
  if (disk.bavail * disk.bsize < minimum) {
    throw new Failure("\uC800\uC7A5 \uACF5\uAC04\uC774 \uBD80\uC871\uD569\uB2C8\uB2E4. \uC774 \uC791\uC5C5\uC5D0\uB294 \uC5EC\uC720 \uACF5\uAC04\uC774 \uC57D " + Math.ceil(minimum / 1048576) + " MiB \uD544\uC694\uD569\uB2C8\uB2E4.");
  }
}
async function mediaSpace(work, output, sourceBytes, resultBytes) {
  await freeSpace(work, sourceBytes + resultBytes);
  if (output) {
    const [source, target] = await Promise.all([(0, import_promises2.stat)(work), (0, import_promises2.stat)(output)]);
    if (source.dev !== target.dev) await freeSpace(output, resultBytes);
  }
}
async function render(input, bin, work, report, signal, options = {}) {
  let file = input.input;
  let duration = 0;
  if (input.source === "youtube") {
    report({ phase: "analyzing", progress: null, eta: null, speed: "" });
    const load = (refresh = false) => {
      const deadline = AbortSignal.any([signal, AbortSignal.timeout(35e3)]);
      return options.analysis?.(input.input, deadline, refresh) ?? inspect(input.input, bin.yt, bin.deno, deadline).then((analysis) => ({ analysis, cached: false }));
    };
    const entry = await load();
    duration = entry.analysis.video.duration;
    if (input.format === "mp4") {
      const receive = async (analysis, destination) => {
        const height = input.quality === "best" ? analysis.video.heights[0] : Number(input.quality);
        const ids = selectTracks(analysis.formats, height);
        const sizes = ids.map((id) => {
          const format = analysis.formats.find((track) => track.format_id === id);
          return format?.filesize ?? format?.filesize_approx;
        });
        if (sizes.every((size) => typeof size === "number" && Number.isSafeInteger(size) && size > 0)) {
          const total = sizes.reduce((sum, size) => sum + size, 0);
          if (Number.isSafeInteger(total * 2)) await mediaSpace(destination, options.outputFolder, total, total);
        }
        const files = await receiveMp4(input.input, ids, bin, destination, report, signal);
        return { files, height, destination, duration: analysis.video.duration };
      };
      const received = await receive(entry.analysis, work).catch(async (error) => {
        signal.throwIfAborted();
        if (!entry.cached || !(error instanceof Failure) || !(/선택한 영상 화질을 사용할 수 없습니다/.test(error.message) || /requested format is not available/i.test(error.detail ?? ""))) throw error;
        report({ phase: "analyzing", progress: null, eta: null, speed: "" });
        const { analysis } = await load(true);
        const retry = await (0, import_promises2.mkdtemp)((0, import_node_path2.join)(work, "refresh-"));
        return receive(analysis, retry);
      });
      return makeYoutubeMp4(received.files, input, bin, received.destination, report, signal, received.height, received.duration);
    }
    if (!entry.analysis.video.audio && (!entry.cached || !(await load(true)).analysis.video.audio)) {
      throw new Failure("\uC624\uB514\uC624 \uC2A4\uD2B8\uB9BC\uC774 \uC5C6\uC2B5\uB2C8\uB2E4.");
    }
    report({ phase: "receiving", progress: null, eta: null, speed: "" });
    await run(
      bin.yt,
      [
        ...youtubeArgs(bin.deno),
        "--ffmpeg-location",
        bin.ffmpeg,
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
    const sources = (await (0, import_promises2.readdir)(work)).filter((entry2) => /^source\.(mkv|webm|m4a|mp4|opus|aac|mp3)$/.test(entry2));
    if (sources.length !== 1) throw new Failure("\uBC1B\uC740 \uBBF8\uB514\uC5B4 \uD30C\uC77C\uC744 \uD655\uC778\uD560 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4.");
    file = (0, import_node_path2.join)(work, sources[0]);
  }
  report({ phase: "probing", progress: null, eta: null, speed: "" });
  const probe2 = JSON.parse(await run(bin.ffprobe, [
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
  if (input.format === "mp3" && Number.isFinite(duration) && duration > 0) {
    await mediaSpace(work, options.outputFolder, 0, Math.ceil(duration * Number(input.quality) * 125) + 65536);
  }
  const result = (0, import_node_path2.join)(work, "result." + input.format);
  const vf = input.quality === "original" ? "pad=ceil(iw/2)*2:ceil(ih/2)*2" : "scale=-2:'max(2,trunc(min(ih," + input.quality + ")/2)*2)'";
  const args = input.format === "mp3" ? ["-map", "0:a:0", "-vn", "-c:a", "libmp3lame", "-b:a", input.quality + "k"] : ["-map", "0:V:0", "-map", "0:a:0?", "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-vf", vf, "-c:a", "aac"];
  report({ phase: input.format === "mp3" ? "encoding_audio" : "converting", progress: 0, eta: null, speed: "" });
  await run(
    bin.ffmpeg,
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
  if (!(await (0, import_promises2.stat)(result)).size) throw new Failure("\uC0DD\uC131\uB41C \uD30C\uC77C\uC774 \uBE44\uC5B4 \uC788\uC2B5\uB2C8\uB2E4.");
  return result;
}

// scripts/test-media-regression.ts
async function main() {
  const work = await (0, import_promises3.mkdtemp)((0, import_node_path3.join)((0, import_node_os.tmpdir)(), "media-regression-"));
  const toolRoot = (0, import_node_path3.resolve)(process.argv[2] ?? "tools-bin");
  const bin = Object.fromEntries(Object.entries({ yt: "yt-dlp", ffmpeg: "ffmpeg", ffprobe: "ffprobe", deno: "deno" }).map(([key, name]) => [key, (0, import_node_path3.join)(toolRoot, name + ".exe")]));
  const deadline = AbortSignal.timeout(9e4);
  const ffmpeg = (...args) => run(bin.ffmpeg, ["-hide_banner", "-v", "error", "-nostdin", ...args], deadline);
  const probe2 = async (path) => JSON.parse(await run(
    bin.ffprobe,
    [
      "-v",
      "error",
      "-show_entries",
      "stream=codec_type,codec_name,height,r_frame_rate,pix_fmt,color_space,color_transfer,color_primaries,bit_rate",
      "-of",
      "json",
      path
    ],
    deadline
  )).streams;
  const videoHash = (file, codec) => ffmpeg("-i", file, "-map", "0:v:0", "-c", "copy", "-bsf:v", codec + "_mp4toannexb", "-f", "streamhash", "-");
  try {
    const audio = (0, import_node_path3.join)(work, "audio.m4a");
    await ffmpeg("-f", "lavfi", "-i", "sine=frequency=880:sample_rate=44100", "-t", "0.8", "-c:a", "aac", audio);
    for (const height of [720, 1080]) {
      const width = height === 720 ? 1280 : 1920;
      const video = (0, import_node_path3.join)(work, height + ".mp4");
      await ffmpeg(
        "-f",
        "lavfi",
        "-i",
        `testsrc2=size=${width}x${height}:rate=60`,
        "-t",
        "0.8",
        "-threads",
        "2",
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-an",
        video
      );
      const output = (0, import_node_path3.join)(work, "merged-" + height);
      await (0, import_promises3.mkdir)(output);
      const phases = /* @__PURE__ */ new Set();
      const merged = await makeYoutubeMp4(
        [video, audio],
        { mode: "original" },
        bin,
        output,
        (event) => {
          if (event.phase) phases.add(event.phase);
        },
        deadline,
        height,
        0.8
      );
      const streams = await probe2(merged);
      import_strict.default.ok(phases.has("merging"));
      import_strict.default.ok(![...phases].some((value) => value.startsWith("encoding") || value === "checking_gpu"));
      import_strict.default.ok(streams.some((stream) => stream.codec_name === "h264" && stream.height === height && stream.r_frame_rate === "60/1"));
      import_strict.default.ok(streams.some((stream) => stream.codec_name === "aac"));
      import_strict.default.equal(await videoHash(merged, "h264"), await videoHash(video, "h264"));
      console.log(height + "p60 stream-copy merge verified.");
    }
    const hdr = (0, import_node_path3.join)(work, "hdr.mp4");
    await ffmpeg(
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=3840x2160:rate=60",
      "-t",
      "0.4",
      "-an",
      "-c:v",
      "libx265",
      "-pix_fmt",
      "yuv420p10le",
      "-preset",
      "ultrafast",
      "-threads",
      "2",
      "-x265-params",
      "pools=2:log-level=error:colorprim=bt2020:transfer=smpte2084:colormatrix=bt2020nc:hdr10=1",
      "-color_primaries",
      "bt2020",
      "-color_trc",
      "smpte2084",
      "-colorspace",
      "bt2020nc",
      "-movflags",
      "+write_colr",
      hdr
    );
    const hdrWork = (0, import_node_path3.join)(work, "merged-hdr");
    await (0, import_promises3.mkdir)(hdrWork);
    const mergedHdr = await makeYoutubeMp4([hdr, audio], { mode: "original" }, bin, hdrWork, () => {
    }, deadline, 2160);
    const [before] = await probe2(hdr);
    const [after] = await probe2(mergedHdr);
    for (const key of ["codec_name", "height", "r_frame_rate", "pix_fmt", "color_space", "color_transfer", "color_primaries"]) {
      import_strict.default.equal(after[key], before[key], key);
    }
    import_strict.default.equal(after.color_transfer, "smpte2084");
    import_strict.default.equal(await videoHash(mergedHdr, "hevc"), await videoHash(hdr, "hevc"));
    console.log("4K60 HDR metadata and HEVC stream hash verified.");
    for (const quality of ["128", "192", "256", "320"]) {
      const output = (0, import_node_path3.join)(work, "mp3-" + quality);
      await (0, import_promises3.mkdir)(output);
      const converted = await render(
        { source: "file", input: audio, format: "mp3", quality, name: "fixture" },
        bin,
        output,
        () => {
        },
        deadline
      );
      import_strict.default.ok((await probe2(converted)).some((stream) => stream.codec_name === "mp3" && Number(stream.bit_rate) === Number(quality) * 1e3));
    }
    console.log("All four local MP3 bit rates verified.");
  } finally {
    await (0, import_promises3.rm)(work, { recursive: true, force: true });
  }
}
void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
