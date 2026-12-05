import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { MusicSource, Video } from './types';
import { videoId } from './youtube';

export class Failure extends Error {
  constructor(message: string, public detail?: string) { super(message); }
}

function clean(value: string) {
  return value.replace(/https?:\/\/\S+/gi, '[URL]').replace(/[A-Z]:[\\/][^\r\n]*/gi, '[파일 경로]').trim().slice(-1800);
}

export function run(exe: string, args: string[], signal: AbortSignal, onLine?: (line: string) => void, cwd?: string) {
  signal.throwIfAborted();
  return new Promise<string>((resolve, reject) => {
    const child = spawn(exe, args, { windowsHide: true, cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let pending = '';
    const stop = () => {
      if (!child.pid) return;
      const killer = spawn('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' });
      killer.on('error', () => child.kill());
      killer.on('close', (code) => { if (code && child.exitCode === null) child.kill(); });
    };
    signal.addEventListener('abort', stop, { once: true });
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      if (!onLine) {
        if (stdout.length + chunk.length > 8_000_000) { stop(); return; }
        stdout += chunk;
        return;
      }
      pending += chunk;
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() ?? '';
      if (pending.length > 65536) pending = '';
      lines.forEach(onLine);
    });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => { stderr = (stderr + chunk).slice(-6000); });
    child.once('error', () => reject(new Failure('실행 도구를 열 수 없습니다.')));
    child.once('close', (code) => {
      signal.removeEventListener('abort', stop);
      if (signal.aborted) reject(signal.reason);
      else if (code === 0) resolve(stdout);
      else reject(new Failure('미디어 도구가 작업을 완료하지 못했습니다.', clean(stderr) || '종료 코드 ' + code));
    });
  });
}

export function canonical(url: string) {
  const id = videoId(url);
  if (!id) throw new Failure('지원되는 단일 YouTube 영상 링크를 입력하세요.');
  return { id, url: 'https://www.youtube.com/watch?v=' + id };
}
export type RawFormat = {
  format_id: string; height?: number; fps?: number; dynamic_range?: string;
  ext?: string; vcodec?: string; acodec?: string; language_preference?: number; filesize?: number; filesize_approx?: number;
};
export type Thumbnail = { url: string; width?: number; height?: number };
export type Analyzed = { video: Video; formats: RawFormat[]; music?: MusicSource; thumbnails?: Thumbnail[] };

export function youtubeThumbnail(value: unknown, id: string) {
  if (typeof value !== 'string' || value.length > 2048) return;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash) return;
    if (url.hostname === 'i.ytimg.com' && url.pathname.startsWith('/vi/' + id + '/') && /\.jpg$/i.test(url.pathname)) return url;
    // YouTube Music's square artwork uses an opaque image ID from the validated video response.
    if (url.hostname === 'yt3.googleusercontent.com' && !url.search &&
      /^\/[\w-]{20,400}=w\d{1,4}-h\d{1,4}(?:-[a-z0-9]+)*-rj$/i.test(url.pathname)) return url;
  } catch {}
}
export function youtubeArgs(deno: string) {
  return ['--ignore-config', '--no-playlist', '--no-cache-dir', '--no-remote-components',
    '--js-runtimes', 'deno:' + deno, '--socket-timeout', '12', '--retries', '1', '--extractor-retries', '1'];
}
export async function inspect(url: string, yt: string, deno: string, signal: AbortSignal): Promise<Analyzed> {
  const target = canonical(url);
  const data = JSON.parse(await run(yt, [...youtubeArgs(deno), '--skip-download', '--dump-single-json', '--', target.url], signal));
  if (data.id !== target.id || data.is_live || data.live_status === 'is_upcoming' || !Number.isFinite(data.duration)) {
    throw new Failure('재생 시간이 확인되는 단일 영상만 지원합니다.');
  }
  const tracks: unknown[] = Array.isArray(data.formats) ? data.formats : [];
  const formats = tracks.filter((track): track is RawFormat =>
    !!track && typeof track === 'object' && 'format_id' in track && typeof track.format_id === 'string',
  ).map(({ format_id, height, fps, dynamic_range, ext, vcodec, acodec, language_preference, filesize, filesize_approx }: RawFormat) =>
    ({ format_id, height, fps, dynamic_range, ext, vcodec, acodec, language_preference, filesize, filesize_approx }));
  const videoFormats = formats.filter((item) => item.vcodec && item.vcodec !== 'none' &&
    Number.isInteger(item.height) && item.height! > 0 && item.height! <= 2160);
  const heights = [...new Set(videoFormats.map((item) => item.height!))].sort((a, b) => b - a);
  const thumbnail = 'https://i.ytimg.com/vi/' + target.id + '/hqdefault.jpg';
  const field = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim().slice(0, 250) : undefined;
  const artists = Array.isArray(data.artists) ? data.artists.map(field).filter(Boolean).slice(0, 20).join(', ') : '';
  const music = { track: field(data.track), artist: field(artists) ?? field(data.artist), album: field(data.album) };
  const dimensions = (value: unknown) => typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 8192 ? value : undefined;
  const thumbnails: Thumbnail[] = Array.isArray(data.thumbnails) ? data.thumbnails.slice(0, 75).flatMap((value: unknown) => {
    if (!value || typeof value !== 'object') return [];
    const item = value as Partial<Record<keyof Thumbnail, unknown>>;
    const url = youtubeThumbnail(item.url, target.id);
    return url ? [{ url: url.href, width: dimensions(item.width), height: dimensions(item.height) }] : [];
  }) : [];
  return { music, thumbnails, video: { id: target.id, title: String(data.title ?? target.id), channel: String(data.channel ?? data.uploader ?? ''),
    duration: data.duration, thumbnail, heights, audio: formats.some((item) => item.acodec && item.acodec !== 'none') }, formats };
}

export function compareVersions(a: string, b: string) {
  const left = a.split('.').map(Number), right = b.split('.').map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

export async function digest(file: string, signal?: AbortSignal) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file, { signal })) hash.update(chunk);
  return hash.digest('hex');
}

export async function localFile(path: string) {
  if (!/^[a-z]:[\\/]/i.test(path) || !(await stat(path)).isFile()) throw new Failure('읽을 수 있는 로컬 파일을 선택하세요.');
  return path;
}
