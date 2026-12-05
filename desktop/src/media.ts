import { constants } from 'node:fs';
import { copyFile, link, mkdtemp, readdir, rm, stat, statfs } from 'node:fs/promises';
import { join } from 'node:path';
import type { JobInput, Video, VideoQuality } from './types';
import { canonical, Failure, inspect, run, youtubeArgs, type Analyzed } from './tools';
import { downloadProgress, makeYoutubeMp4, processingProgress, receiveMp4, receiveProgress, safeInput, selectTracks, type Progress } from './mp4';

export type Binaries = { yt: string; ytVersion?: string; ffmpeg: string; ffprobe: string; deno: string };
type AnalysisLookup = (url: string, signal: AbortSignal, refresh?: boolean) =>
  Promise<{ analysis: Analyzed; cached: boolean }>;
type RenderOptions = { analysis?: AnalysisLookup; outputFolder?: string; onVideo?: (video: Video) => void;
  onMusic?: (analysis: Analyzed) => void; onMusicVideo?: (file: string, duration: number) => void; onOutput?: (quality: VideoQuality) => void };
const videoQualities = ['2160','1440','1080','720','480','360'];
export const qualities = { mp3: ['128','192','256','320'], mp4: ['best','original', ...videoQualities] };

export function safeName(name: string) {
  const stem = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().replace(/[. ]+$/, '').slice(0, 120).replace(/[. ]+$/, '');
  if (!stem) return '미디어';
  return /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i.test(stem) ? '_' + stem : stem;
}

export async function freeSpace(folder: string, bytes = 0) {
  const disk = await statfs(folder);
  const minimum = 256 * 1024 * 1024 + bytes;
  if (disk.bavail * disk.bsize < minimum) {
    throw new Failure('저장 공간이 부족합니다. 이 작업에는 여유 공간이 약 ' + Math.ceil(minimum / 1048576) + ' MiB 필요합니다.');
  }
}

async function mediaSpace(work: string, output: string | undefined, sourceBytes: number, resultBytes: number) {
  await freeSpace(work, sourceBytes + resultBytes);
  if (output) {
    const [source, target] = await Promise.all([stat(work), stat(output)]);
    if (source.dev !== target.dev) await freeSpace(output, resultBytes);
  }
}

export async function render(input: JobInput, bin: Binaries, work: string, report: Progress, signal: AbortSignal,
  options: RenderOptions = {}) {
  let file = input.input;
  let duration = 0;
  if (input.source === 'youtube') {
    report({ phase: 'analyzing', progress: null, eta: null, speed: '' });
    const load = (refresh = false) => {
      const deadline = AbortSignal.any([signal, AbortSignal.timeout(35000)]);
      return options.analysis?.(input.input, deadline, refresh) ??
        inspect(input.input, bin.yt, bin.deno, deadline).then(analysis => ({ analysis, cached: false }));
    };
    const entry = await load();
    options.onVideo?.(entry.analysis.video);
    duration = entry.analysis.video.duration;
    if (input.format === 'mp4') {
      const receive = async (analysis: Analyzed, destination: string) => {
        const height = input.quality === 'best' ? analysis.video.heights[0] : Number(input.quality);
        const ids = selectTracks(analysis.formats, height);
        const sizes = ids.map(id => {
          const format = analysis.formats.find(track => track.format_id === id);
          return format?.filesize ?? format?.filesize_approx;
        });
        if (sizes.every((size): size is number => typeof size === 'number' && Number.isSafeInteger(size) && size > 0)) {
          const total = sizes.reduce((sum, size) => sum + size, 0);
          if (Number.isSafeInteger(total * 2)) await mediaSpace(destination, options.outputFolder, total, total);
        }
        const files = await receiveMp4(input.input, ids, bin, destination, report, signal);
        return { files, height, destination, duration: analysis.video.duration };
      };
      const received = await receive(entry.analysis, work).catch(async error => {
        signal.throwIfAborted();
        if (!entry.cached || !(error instanceof Failure) ||
          !(/선택한 영상 화질을 사용할 수 없습니다/.test(error.message) || /requested format is not available/i.test(error.detail ?? ''))) throw error;
        report({ phase: 'analyzing', progress: null, eta: null, speed: '' });
        const { analysis } = await load(true);
        options.onVideo?.(analysis.video);
        const retry = await mkdtemp(join(work, 'refresh-'));
        return receive(analysis, retry);
      });
      return makeYoutubeMp4(received.files, input, bin, received.destination, report, signal, received.height, received.duration, options.onOutput);
    }
    const audioEntry = !entry.analysis.video.audio && entry.cached ? await load(true) : entry;
    if (!audioEntry.analysis.video.audio) throw new Failure('오디오 스트림이 없습니다.');
    options.onMusic?.(audioEntry.analysis);
    report({ phase: 'receiving', progress: null, eta: null, speed: '' });
    await run(bin.yt, [...youtubeArgs(bin.deno), '--ffmpeg-location', bin.ffmpeg, ...downloadProgress,
      '-f', 'bestaudio/best', '-o', 'source.%(ext)s', '--', canonical(input.input).url],
    signal, line => receiveProgress(line, report), work);
    const sources = (await readdir(work)).filter((entry) => /^source\.(mkv|webm|m4a|mp4|opus|aac|mp3)$/.test(entry));
    if (sources.length !== 1) throw new Failure('받은 미디어 파일을 확인할 수 없습니다.');
    file = join(work, sources[0]);
  }
  report({ phase: 'probing', progress: null, eta: null, speed: '' });
  const probe = JSON.parse(await run(bin.ffprobe, ['-v','error',...safeInput,'-show_entries',
    'stream=codec_type,codec_name,height,pix_fmt:stream_disposition=attached_pic:format=duration','-of','json',file], signal));
  const audio = probe.streams?.find((stream: { codec_type: string }) => stream.codec_type === 'audio');
  const video = probe.streams?.find((stream: { codec_type: string; disposition?: { attached_pic?: number } }) =>
    stream.codec_type === 'video' && !stream.disposition?.attached_pic);
  if (input.format === 'mp3' && !audio) throw new Failure('오디오 트랙이 없습니다.');
  if (input.format === 'mp4' && !video) throw new Failure('영상 트랙이 없습니다.');
  duration = Number(probe.format?.duration ?? duration);
  if (video && input.source === 'youtube' && input.format === 'mp3' && duration > 0) options.onMusicVideo?.(file, duration);
  if (input.format === 'mp3' && Number.isFinite(duration) && duration > 0) {
    await mediaSpace(work, options.outputFolder, 0, Math.ceil(duration * Number(input.quality) * 125) + 65536);
  }
  const result = join(work, 'result.' + input.format);
  const vf = input.quality === 'original' ? 'pad=ceil(iw/2)*2:ceil(ih/2)*2' :
    "scale=-2:'max(2,trunc(min(ih," + input.quality + ")/2)*2)'";
  const args = input.format === 'mp3' ? ['-map','0:a:0','-vn','-c:a','libmp3lame','-b:a',input.quality+'k']
    : ['-map','0:V:0','-map','0:a:0?', '-c:v','libx264','-preset','veryfast','-pix_fmt','yuv420p','-vf',vf, '-c:a','aac'];
  report({ phase: input.format === 'mp3' ? 'encoding_audio' : 'converting', progress: 0, eta: null, speed: '' });
  await run(bin.ffmpeg, ['-nostdin','-v','error','-filter_threads','1','-threads','2',...safeInput,'-i',file,
    ...args,'-threads','2','-map_metadata','-1','-map_chapters','-1','-progress','pipe:1','-nostats',result],
  signal, processingProgress(report, duration), work);
  signal.throwIfAborted();
  if (!(await stat(result)).size) throw new Failure('생성된 파일이 비어 있습니다.');
  return result;
}

export async function publish(file: string, folder: string, stem: string, format: string, signal: AbortSignal) {
  for (let n = 0; n < 10000; n++) {
    const name = safeName(stem) + (n ? ' (' + n + ')' : '') + '.' + format;
    const path = join(folder, name);
    signal.throwIfAborted();
    try {
      try { await link(file, path); }
      catch (error) {
        if (!['EXDEV','EPERM','EACCES','ENOTSUP','EOPNOTSUPP','ENOSYS','EINVAL'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
        signal.throwIfAborted();
        await freeSpace(folder, (await stat(file)).size);
        await copyFile(file, path, constants.COPYFILE_EXCL);
      }
    }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue;
      throw error;
    }
    if (signal.aborted) { await rm(path, { force: true }); signal.throwIfAborted(); }
    return { name, path };
  }
  throw new Failure('사용할 수 있는 파일 이름을 찾지 못했습니다.');
}
