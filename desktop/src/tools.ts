import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Video } from './types';
import { videoId } from '../../lib/youtube';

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
  ext?: string; vcodec?: string; acodec?: string; language_preference?: number;
};
export type Analyzed = { video: Video; formats: RawFormat[] };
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
  const formats = (Array.isArray(data.formats) ? data.formats : []) as RawFormat[];
  const videoFormats = formats.filter((item) => item.vcodec && item.vcodec !== 'none' &&
    Number.isInteger(item.height) && item.height! > 0 && item.height! <= 2160);
  const heights = [...new Set(videoFormats.map((item) => item.height!))].sort((a, b) => b - a);
  const thumbnail = 'https://i.ytimg.com/vi/' + target.id + '/hqdefault.jpg';
  return { video: { id: target.id, title: String(data.title ?? target.id), channel: String(data.channel ?? data.uploader ?? ''),
    duration: data.duration, thumbnail, heights, audio: formats.some((item) => item.acodec && item.acodec !== 'none') }, formats };
}

async function asset(url: string) {
  const parsed = new URL(url);
  if (parsed.origin !== 'https://github.com' || !parsed.pathname.startsWith('/yt-dlp/yt-dlp/releases/download/')) throw new Failure('공식 업데이트 주소가 아닙니다.');
  const response = await fetch(url, { signal: AbortSignal.timeout(90000) });
  if (!response.ok || !response.body || !['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'].includes(new URL(response.url).hostname)) {
    throw new Failure('공식 업데이트 파일을 받을 수 없습니다.');
  }
  return response;
}

export async function updateYt(current: string, folder: string) {
  const response = await fetch('https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest', {
    signal: AbortSignal.timeout(10000), headers: { accept: 'application/vnd.github+json' },
  });
  if (!response.ok) throw new Failure('공식 릴리스 정보를 불러오지 못했습니다.');
  const release = await response.json();
  const version = release.tag_name;
  if (typeof version !== 'string' || !/^\d{4}\.\d{2}\.\d{2}(?:\.\d+)?$/.test(version)) throw new Failure('안정 릴리스 버전을 확인할 수 없습니다.');
  if (compareVersions(version, current) <= 0) return { version: current };
  const prefix = 'https://github.com/yt-dlp/yt-dlp/releases/download/' + version + '/';
  const sums = await (await asset(prefix + 'SHA2-256SUMS')).text();
  const expected = sums.match(/^([a-f0-9]{64})\s+\*?yt-dlp\.exe\s*$/im)?.[1]?.toLowerCase();
  if (!expected) throw new Failure('공식 SHA-256을 확인할 수 없습니다.');
  const dest = join(folder, version, 'yt-dlp.exe');
  const checksum = join(folder, version, 'sha256');
  await mkdir(dirname(dest), { recursive: true });
  const temp = dest + '.partial';
  try {
    const bin = await asset(prefix + 'yt-dlp.exe');
    let bytes = 0;
    const hash = createHash('sha256');
    await pipeline(Readable.fromWeb(bin.body as import('node:stream/web').ReadableStream), async function* (source) {
      for await (const chunk of source) {
        bytes += chunk.length;
        if (bytes > 80_000_000) throw new Failure('업데이트 파일이 너무 큽니다.');
        hash.update(chunk);
        yield chunk;
      }
    }, createWriteStream(temp, { flags: 'w' }));
    if (hash.digest('hex') !== expected) throw new Failure('업데이트 파일의 SHA-256이 일치하지 않습니다.');
    await rm(dest, { force: true });
    await rename(temp, dest);
    if ((await run(dest, ['--version'], AbortSignal.timeout(10000))).trim() !== version) {
      throw new Failure('업데이트 버전 실행 검사에 실패했습니다.');
    }
    await writeFile(checksum, expected, 'utf8');
    return { version, path: dest };
  } catch (error) {
    await rm(temp, { force: true });
    await rm(dest, { force: true });
    await rm(checksum, { force: true });
    throw error;
  }
}

export function compareVersions(a: string, b: string) {
  const left = a.split('.').map(Number), right = b.split('.').map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

export async function digest(file: string) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

export async function localFile(path: string) {
  if (!/^[a-z]:[\\/]/i.test(path) || !(await stat(path)).isFile()) throw new Failure('읽을 수 있는 로컬 파일을 선택하세요.');
  return path;
}
