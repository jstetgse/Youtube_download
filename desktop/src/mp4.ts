import { readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { Job, JobInput, VideoQuality } from './types';
import type { Binaries } from './media';
import { canonical, Failure, run, youtubeArgs, type RawFormat } from './tools';

export type Progress = (patch: Partial<Job>) => void;
export const safeInput = ['-protocol_whitelist', 'file', '-format_whitelist', 'mov,matroska,webm,avi,mpegts,mpeg,flv,ogg,mp3,wav,aac,flac,asf'];

const hasVideo = (track: RawFormat) => Boolean(track.vcodec && track.vcodec !== 'none');
const hasAudio = (track: RawFormat) => Boolean(track.acodec && track.acodec !== 'none');
const mp4Video = (codec = '') => /^(?:avc[13]|h264|hev1|hvc1|hevc|av01|av1|vp09|vp9)(?:\.|$)/.test(codec);

export function selectTracks(formats: RawFormat[], height: number) {
  const valid = formats.filter(track => /^[a-zA-Z0-9_-]{1,64}$/.test(track.format_id));
  const videos = valid.filter(track => hasVideo(track) && track.height === height);
  const best = videos.at(-1);
  if (!best) throw new Failure('선택한 영상 화질을 사용할 수 없습니다.');
  const peers = videos.filter(track => track.fps === best.fps &&
    (track.dynamic_range ?? 'SDR') === (best.dynamic_range ?? 'SDR'));
  const matching = peers.filter(track => mp4Video(track.vcodec));
  const video = matching.findLast(track => track.ext === 'mp4') ?? matching.at(-1) ?? best;
  if (hasAudio(video)) return [video.format_id];

  const audios = valid.filter(track => hasAudio(track) && !hasVideo(track));
  const defaultAudio = audios.at(-1);
  if (defaultAudio) {
    const audio = audios.findLast(track => track.ext === 'm4a' && /^mp4a(?:\.|$)/.test(track.acodec ?? '') &&
      track.language_preference === defaultAudio.language_preference) ?? defaultAudio;
    return [video.format_id, audio.format_id];
  }

  return [(peers.findLast(hasAudio) ?? video).format_id];
}

export function receiveProgress(line: string, report: Progress, ids?: string[]) {
  if (!line.startsWith('MDPROGRESS|')) return;
  const [, id, percent, speed, eta] = line.split('|');
  const parsed = Number.parseFloat(percent);
  const index = ids?.indexOf(id) ?? 0;
  const total = ids?.length ?? 1;
  report({ phase: 'receiving', progress: Number.isFinite(parsed) && index >= 0 ? (index * 100 + parsed) / total : null,
    eta: index === total - 1 && /^\d+$/.test(eta) ? Number(eta) : null,
    speed: /^\s*[\d.]+\s*[KMGTP]?i?B\/s\s*$/i.test(speed) ? speed.trim() : '' });
}

export const downloadProgress = ['--progress', '--newline', '--progress-template',
  'download:MDPROGRESS|%(info.format_id)s|%(progress._percent_str)s|%(progress._speed_str)s|%(progress.eta)s'];

export async function receiveMp4(url: string, ids: string[], bin: Binaries, work: string, report: Progress, signal: AbortSignal) {
  report({ phase: 'receiving', progress: null, eta: null, speed: '' });
  await run(bin.yt, [...youtubeArgs(bin.deno), '--ffmpeg-location', bin.ffmpeg, ...downloadProgress,
    '--fixup', 'never', '-f', ids.join(','), '-o', 'track-%(format_id)s.%(ext)s', '--', canonical(url).url], signal,
  line => receiveProgress(line, report, ids), work);
  const files = await readdir(work);
  return ids.map(id => {
    const matches = files.filter(file => file.startsWith('track-' + id + '.') &&
      /^[\w-]+\.(mp4|m4a|mkv|webm|opus|aac|mp3|ts|ogg|mov|flac)$/.test(file));
    if (matches.length !== 1) throw new Failure('받은 미디어 스트림을 확인할 수 없습니다.');
    return join(work, matches[0]);
  });
}

type Stream = {
  index: number; codec_type: string; codec_name: string; width?: number; height?: number; pix_fmt?: string;
  r_frame_rate?: string; avg_frame_rate?: string; field_order?: string;
  color_transfer?: string; color_primaries?: string; color_space?: string; color_range?: string;
  side_data_list?: { side_data_type: string }[];
  disposition?: { attached_pic?: number };
};
type Probe = { streams: Stream[]; format?: { duration?: string; format_name?: string } };

async function probe(file: string, bin: Binaries, signal: AbortSignal): Promise<Probe> {
  return JSON.parse(await run(bin.ffprobe, ['-v','error', ...safeInput, '-show_streams', '-show_format', '-of','json', file], signal));
}

export function processingProgress(report: Progress, duration: number) {
  const start = Date.now();
  return (line: string) => {
    if (!line.startsWith('out_time_us=')) return;
    const position = Number(line.slice(12)) / 1e6;
    if (position > 0 && duration > 0) {
      const elapsed = (Date.now() - start) / 1000;
      report({ progress: Math.min(99, position / duration * 100),
        eta: elapsed >= 2 ? Math.max(0, Math.round((duration - position) * elapsed / position)) : null,
        speed: elapsed > 0.3 ? (position / elapsed).toFixed(1) + '×' : '' });
    }
  };
}

const gpuEncoders = ['h264_nvenc', 'h264_qsv', 'h264_amf'];
const gpuNames: Record<string, string> = { h264_nvenc: 'NVIDIA NVENC', h264_qsv: 'Intel Quick Sync', h264_amf: 'AMD AMF' };
const gpuCache = new Map<string, string>();
function videoEncoder(encoder: string) {
  return ['-c:v', encoder, '-pix_fmt', 'yuv420p', ...(encoder === 'libx264' ? ['-preset','veryfast','-threads:v','2'] : [])];
}

async function availableGpu(bin: Binaries, video: Stream, hdr: boolean, signal: AbortSignal) {
  signal.throwIfAborted();
  const info = await stat(bin.ffmpeg);
  const fps = video.r_frame_rate && /^[1-9]\d{0,6}\/[1-9]\d{0,6}$/.test(video.r_frame_rate) ? video.r_frame_rate : '60';
  const key = JSON.stringify([bin.ffmpeg, info.size, info.mtimeMs, video.width, video.height, fps,
    video.codec_name, video.pix_fmt, video.field_order, hdr, video.color_space, video.color_primaries,
    video.color_transfer, video.color_range, 'h264/yuv420p']);
  const cached = gpuCache.get(key);
  if (cached) return { encoder: cached, key };
  for (const encoder of gpuEncoders) {
    try {
      await run(bin.ffmpeg, ['-nostdin','-v','error','-f','lavfi','-i','color=s=' + video.width + 'x' + video.height + ':r=' + fps,
        '-frames:v','2', ...videoEncoder(encoder), '-f','null','-'],
      AbortSignal.any([signal, AbortSignal.timeout(4500)]));
      if (gpuCache.size >= 32) gpuCache.delete(gpuCache.keys().next().value!);
      gpuCache.set(key, encoder);
      return { encoder, key };
    } catch { signal.throwIfAborted(); }
  }
  return undefined;
}

const hdrFilters = 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=2,' +
  'zscale=t=bt709:m=bt709:r=limited,format=yuv420p';
const isKnownColor = (value?: string) => Boolean(value && !['unknown', 'unspecified', 'reserved'].includes(value));

export async function makeYoutubeMp4(files: string[], options: Pick<JobInput, 'mode' | 'gpu'>, bin: Binaries, work: string,
    report: Progress, signal: AbortSignal, expectedHeight?: number, durationHint = 0,
    onOutput?: (quality: VideoQuality) => void) {
  report({ phase: 'probing', progress: null, eta: null, speed: '' });
  const [source, separateAudio] = await Promise.all(files.map(file => probe(file, bin, signal)));
  const video = source.streams.find(stream => stream.codec_type === 'video' && !stream.disposition?.attached_pic);
  const audio = (separateAudio ?? source).streams.find(stream => stream.codec_type === 'audio');
  if (!video || (separateAudio && !audio) || (expectedHeight !== undefined && video.height !== expectedHeight)) {
    throw new Failure('선택한 해상도 또는 음원 스트림을 확인할 수 없습니다.');
  }
  const hdr = ['smpte2084', 'arib-std-b67'].includes(video.color_transfer ?? '');
  const dolby = video.side_data_list?.some(data => /dovi|dolby vision/i.test(data.side_data_type));
  const compatible = options.mode === 'compatible';
  const encodeVideo = compatible && (video.codec_name !== 'h264' || video.pix_fmt !== 'yuv420p' || hdr || dolby);
  const outputQuality = (stream: Stream, highRange: boolean) => {
    if (!stream.height || !onOutput) return;
    const parseRate = (rate: string | undefined) => {
      const [a, b] = (rate ?? '').split('/').map(Number);
      const fps = a / (b ?? 1);
      return Number.isFinite(fps) && fps > 0 ? fps : undefined;
    };
    onOutput({ height: stream.height, fps: parseRate(stream.avg_frame_rate) ?? parseRate(stream.r_frame_rate), hdr: highRange });
  };
  const encodeAudio = Boolean(audio && (compatible ? audio.codec_name !== 'aac' :
    !['aac','alac','mp3','opus','ac3','eac3'].includes(audio.codec_name)));
  if (!compatible && !mp4Video(video.codec_name)) {
    throw new Failure('원본 영상 코덱을 MP4에 보존할 수 없습니다. 호환성 우선 모드를 선택하세요.');
  }
  if (encodeVideo && (!video.width || !video.height || video.width % 2 || video.height % 2)) {
    throw new Failure('해상도를 그대로 유지하면서 H.264 8비트로 변환할 수 없습니다.');
  }
  if (encodeVideo && ((hdr && (!isKnownColor(video.color_primaries) || !isKnownColor(video.color_space))) || (dolby && !hdr))) {
    throw new Failure('HDR 색상 정보를 해석할 수 없습니다. 원본 유지 모드를 선택하세요.');
  }

  if (files.length === 1 && !encodeVideo && !encodeAudio && /\.mp4$/i.test(files[0]) &&
      source.format?.format_name?.split(',').includes('mp4') &&
      source.streams.every(stream => stream === video || stream === audio)) {
    outputQuality(video, hdr || Boolean(dolby));
    return files[0];
  }

  const result = join(work, 'result.mp4');
  const duration = Number(source.format?.duration ?? durationHint);
  const phase = encodeVideo ? (encodeAudio ? 'encoding_both' : 'encoding_video') : encodeAudio ? 'encoding_audio' : 'merging';
  const hdrNotice = encodeVideo && hdr ? 'HDR을 SDR로 변환합니다.' : '';
  let notice = hdrNotice;
  let gpu: string | undefined;
  let gpuKey: string | undefined;
  if (encodeVideo && options.gpu) {
    report({ phase: 'checking_gpu', notice: hdrNotice });
    const available = await availableGpu(bin, video, hdr, signal);
    gpu = available?.encoder;
    gpuKey = available?.key;
    const gpuNotice = gpu ? gpuNames[gpu] + '로 인코딩합니다.' : '사용 가능한 GPU 인코더가 없어 CPU로 처리합니다.';
    notice = [hdrNotice, gpuNotice].filter(Boolean).join(' ');
  }

  const mux = async (encoder?: string) => {
    report({ phase, progress: 0, eta: null, speed: '', notice });
    const maps = ['-map', '0:' + video.index, ...(audio ? ['-map', (separateAudio ? '1:' : '0:') + audio.index] : [])];
    const codecs = encodeVideo || encodeAudio
      ? [...(encodeVideo ? [...videoEncoder(encoder ?? 'libx264'), '-fps_mode', 'passthrough',
          ...(hdr ? ['-vf',hdrFilters,'-color_primaries','bt709','-color_trc','bt709','-colorspace','bt709','-color_range','tv'] : [])]
        : ['-c:v','copy']), ...(audio ? ['-c:a',encodeAudio ? 'aac' : 'copy'] : [])]
      : ['-c','copy'];
    await run(bin.ffmpeg, ['-nostdin','-v','error','-filter_threads','1',
      ...files.flatMap(file => [...safeInput,'-i',file]), ...maps,...codecs,'-progress','pipe:1','-nostats',result],
    signal, processingProgress(report, duration), work);
  };
  try {
    await mux(gpu);
  } catch (error) {
    signal.throwIfAborted();
    if (!gpu) {
      if (!compatible) throw new Failure('영상 원본을 유지한 MP4를 만들 수 없습니다. 호환성 우선 모드를 선택하세요.',
        error instanceof Failure ? error.detail : undefined);
      throw error;
    }
    if (gpuKey) gpuCache.delete(gpuKey);
    await rm(result, { force: true });
    notice = [hdrNotice, 'GPU 인코딩에 실패해 CPU로 다시 처리합니다.'].filter(Boolean).join(' ');
    await mux();
  }
  signal.throwIfAborted();
  if (!(await stat(result)).size) throw new Failure('생성된 파일이 비어 있습니다.');
  if (!encodeVideo) {
    const output = (await probe(result, bin, signal)).streams.find(stream => stream.codec_type === 'video');
    const fields = ['codec_name','width','height','pix_fmt','color_transfer','color_primaries','color_space','color_range'] as const;
    if (!output || fields.some(field => isKnownColor(String(video[field] ?? '')) && output[field] !== video[field]) ||
        (dolby && !output.side_data_list?.some(data => /dovi|dolby vision/i.test(data.side_data_type)))) {
      throw new Failure('원본 영상의 코덱 또는 색상 정보를 보존할 수 없습니다. 호환성 우선 모드를 선택하세요.');
    }
    outputQuality(output, hdr || Boolean(dolby));
  } else {
    outputQuality(video, false);
  }
  return result;
}
