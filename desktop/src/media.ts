import { constants } from 'node:fs';
import { copyFile, link, readdir, rm, stat, statfs } from 'node:fs/promises';
import { join } from 'node:path';
import type { JobInput } from './types';
import { canonical, Failure, inspect, run, youtubeArgs } from './tools';
import { downloadProgress, makeYoutubeMp4, processingProgress, receiveMp4, receiveProgress, safeInput, selectTracks, type Progress } from './mp4';

export type Binaries = { yt: string; ffmpeg: string; ffprobe: string; deno: string };
const videoQualities = ['2160','1440','1080','720','480','360'];
export const qualities = { mp3: ['128','192','256','320'], mp4: ['best','original', ...videoQualities] };

export function safeName(name: string) {
  const stem = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().replace(/[. ]+$/, '').slice(0, 120).replace(/[. ]+$/, '');
  if (!stem) return '미디어';
  return /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i.test(stem) ? '_' + stem : stem;
}

export async function freeSpace(folder: string) {
  const disk = await statfs(folder);
  if (disk.bavail * disk.bsize < 256 * 1024 * 1024) throw new Failure('저장 공간이 부족합니다. 256 MiB 이상 확보하세요.');
}

export async function render(input: JobInput, bin: Binaries, work: string, report: Progress, signal: AbortSignal) {
  let file = input.input;
  let duration = 0;
  if (input.source === 'youtube') {
    report({ phase: 'analyzing', progress: null, eta: null, speed: '' });
    const analysis = await inspect(input.input, bin.yt, bin.deno, AbortSignal.any([signal, AbortSignal.timeout(35000)]));
    duration = analysis.video.duration;
    const chosen = input.quality === 'best' ? analysis.video.heights[0] : Number(input.quality);
    if (input.format === 'mp4') {
      const ids = selectTracks(analysis.formats, chosen);
      const files = await receiveMp4(input.input, ids, bin, work, report, signal);
      return makeYoutubeMp4(files, input, bin, work, report, signal, chosen, duration);
    }
    if (!analysis.video.audio) throw new Failure('오디오 스트림이 없습니다.');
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
