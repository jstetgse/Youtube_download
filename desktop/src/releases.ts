import { createHash, createPublicKey, verify } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { lstat, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { compareVersions, digest, Failure, run } from './tools';
import { releasePublicKey } from './release-key';
import { ensureWorkDirectory } from './local-work';
import { ytVersionPattern } from './yt-binary';

const appRepo = 'jstetgse/Media-Downloader-Releases';
const ytRepo = 'yt-dlp/yt-dlp';
const appVersion = /^(?:0|[1-9]\d{0,2})\.(?:0|[1-9]\d{0,2})\.(?:0|[1-9]\d{0,4})$/;
const ytVersion = /^\d{4}\.\d{2}\.\d{2}(?:\.\d{1,3})?$/;
const hashPattern = /^[a-f0-9]{64}$/;
export const assetNames = { installed: 'Media-Downloader-WPF-Setup.exe', portable: 'Media-Downloader-Portable.exe' } as const;
export type Asset = { name: string; bytes: number; sha256: string };
export type Manifest = { schema: 1; version: string; notes: string; assets: Record<keyof typeof assetNames, Asset> };
type GitHubRelease = { tag_name: string; draft: boolean; prerelease: boolean; assets: { name: string; size: number }[] };
type Progress = (value: number | null) => void;

async function get(url: string, signal: AbortSignal, asset = false) {
  const hosts = asset ? ['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'] : ['api.github.com'];
  for (let i = 0; i < 5; i++) {
    const address = new URL(url);
    if (!hosts.includes(address.hostname) || address.protocol !== 'https:' || address.port || address.username || address.password) {
      throw new Failure('공식 업데이트 주소를 확인할 수 없습니다.');
    }
    const response = await fetch(address, { signal, redirect: 'manual',
      headers: asset ? undefined : { Accept: 'application/vnd.github+json' } });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      await response.body?.cancel();
      if (!location) break;
      url = new URL(location, address).href;
    } else {
      if (!response.ok || !response.body) {
        await response.body?.cancel();
        throw new Failure('릴리스 서버에서 업데이트 정보를 받지 못했습니다.');
      }
      return response;
    }
  }
  throw new Failure('업데이트 서버 리디렉션을 확인할 수 없습니다.');
}

async function read(url: string, signal: AbortSignal, max: number, asset = false) {
  const response = await get(url, signal, asset);
  const reader = response.body!.getReader();
  const chunks: Buffer[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return Buffer.concat(chunks, bytes);
      bytes += value.byteLength;
      if (bytes > max) throw new Failure('업데이트 정보의 크기가 허용 범위를 벗어났습니다.');
      chunks.push(Buffer.from(value));
    }
  } finally { await reader.cancel().catch(() => {}); }
}

async function latest(repo: string, signal: AbortSignal): Promise<GitHubRelease> {
  const release: GitHubRelease = JSON.parse((await read('https://api.github.com/repos/' + repo + '/releases/latest', signal, 512_000)).toString());
  if (release?.draft !== false || release.prerelease !== false || !Array.isArray(release.assets) || typeof release.tag_name !== 'string') {
    throw new Failure('안정 릴리스 정보를 읽을 수 없습니다.');
  }
  return release;
}

const releaseAsset = (repo: string, tag: string, name: string) =>
  'https://github.com/' + repo + '/releases/download/' + encodeURIComponent(tag) + '/' + encodeURIComponent(name);

export function parseManifest(data: Buffer, signature: Buffer, version: string, key = releasePublicKey): Manifest {
  if (signature.byteLength !== 64 ||
      !verify(null, data, createPublicKey({ key: Buffer.from(key, 'base64'), format: 'der', type: 'spki' }), signature)) {
    throw new Failure('업데이트 매니페스트 서명이 올바르지 않습니다.');
  }
  const manifest: Manifest = JSON.parse(data.toString('utf8'));
  if (!manifest || manifest.schema !== 1 || !appVersion.test(version) || manifest.version !== version ||
      typeof manifest.notes !== 'string' || manifest.notes.length > 8000) throw new Failure('업데이트 버전 정보를 검증할 수 없습니다.');
  for (const kind of ['installed', 'portable'] as const) {
    const file = manifest.assets?.[kind];
    if (!file || file.name !== assetNames[kind] || !Number.isSafeInteger(file.bytes) || file.bytes <= 0 ||
        file.bytes > 1_000_000_000 || typeof file.sha256 !== 'string' || !hashPattern.test(file.sha256)) {
      throw new Failure('업데이트 파일 정보를 검증할 수 없습니다.');
    }
  }
  return manifest;
}

export async function checkAppRelease(current: string, signal: AbortSignal) {
  const release = await latest(appRepo, signal);
  const version = release.tag_name.slice(1);
  if (!release.tag_name.startsWith('v') || !appVersion.test(version)) throw new Failure('프로그램 안정 버전을 확인할 수 없습니다.');
  if (compareVersions(version, current) <= 0) return { version };
  const readAsset = (name: string, max: number) => read(releaseAsset(appRepo, release.tag_name, name), signal, max, true);
  const [data, signature] = await Promise.all([readAsset('update.json', 32_000), readAsset('update.json.sig', 64)]);
  const manifest = parseManifest(data, signature, version);
  for (const file of Object.values(manifest.assets)) {
    if (!release.assets.some(asset => asset.name === file.name && asset.size === file.bytes)) {
      throw new Failure('공개 릴리스와 서명된 파일 정보가 일치하지 않습니다.');
    }
  }
  return { version, manifest };
}

export async function checkYtRelease(signal: AbortSignal) {
  const release = await latest(ytRepo, signal);
  const version = release.tag_name;
  const bytes = release.assets.find(asset => asset.name === 'yt-dlp.exe')?.size;
  if (!ytVersion.test(version) || !bytes || !Number.isSafeInteger(bytes) || bytes < 0 || bytes > 80_000_000) {
    throw new Failure('공식 yt-dlp 안정 버전을 확인할 수 없습니다.');
  }
  return { version, bytes };
}

export async function downloadVerified(url: string, path: string, file: Asset, signal: AbortSignal, progress: Progress,
  limits = { response: 10_000, idle: 30_000, total: 30 * 60_000 }) {
  const timeout = new AbortController();
  const transfer = AbortSignal.any([signal, timeout.signal]);
  const failAfter = (ms: number, message: string) =>
    setTimeout(() => timeout.abort(new Failure(message)), ms);
  const total = failAfter(limits.total, '업데이트 다운로드 전체 시간이 초과됐습니다.');
  let stage = failAfter(limits.response, '업데이트 서버의 응답 시간이 초과됐습니다.');
  try {
    const response = await get(url, transfer, true);
    clearTimeout(stage);
    stage = failAfter(limits.idle, '업데이트 파일 수신이 중단됐습니다.');
    const body = response.body!;
    const hash = createHash('sha256');
    let offset = 0;
    progress(0);
    await pipeline(Readable.fromWeb(body as import('node:stream/web').ReadableStream), async function* (source) {
      for await (const chunk of source) {
        stage.refresh();
        offset += chunk.length;
        if (offset > file.bytes) throw new Failure('업데이트 파일이 승인된 크기를 초과했습니다.');
        hash.update(chunk);
        progress(Math.min(99, Math.floor(100 * offset / file.bytes)));
        yield chunk;
      }
    }, createWriteStream(path, { flags: 'wx' }), { signal: transfer });
    transfer.throwIfAborted();
    if (offset !== file.bytes || hash.digest('hex') !== file.sha256) {
      throw new Failure('업데이트 파일의 크기 또는 SHA-256이 일치하지 않습니다.');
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

export async function downloadApp(version: string, file: Asset, path: string, signal: AbortSignal, progress: Progress) {
  await downloadVerified(releaseAsset(appRepo, 'v' + version, file.name), path, file, signal, progress);
}

export async function installYt(release: { version: string; bytes: number }, folder: string, signal: AbortSignal, progress: Progress) {
  if (!ytVersionPattern.test(release.version)) throw new Failure('공식 yt-dlp 버전이 올바르지 않습니다.');
  const name = 'yt-dlp.exe';
  const sums = (await read(releaseAsset(ytRepo, release.version, 'SHA2-256SUMS'),
    AbortSignal.any([signal, AbortSignal.timeout(10_000)]), 32_000, true)).toString();
  const expected = sums.match(/^([a-f0-9]{64})\s+\*?yt-dlp\.exe\s*$/im)?.[1]?.toLowerCase();
  if (!expected) throw new Failure('yt-dlp 공식 SHA-256을 확인할 수 없습니다.');
  await ensureWorkDirectory(folder);
  const stage = await mkdtemp(join(folder, '.yt-'));
  const dest = join(folder, release.version);
  try {
    const candidate = join(stage, name);
    await downloadVerified(releaseAsset(ytRepo, release.version, name), candidate,
      { name, bytes: release.bytes, sha256: expected }, signal, progress, { response: 10_000, idle: 30_000, total: 5 * 60_000 });
    if ((await run(candidate, ['--version'], AbortSignal.any([signal, AbortSignal.timeout(5000)]))).trim() !== release.version) {
      throw new Failure('새 yt-dlp 버전 실행 검사에 실패했습니다.');
    }
    await writeFile(join(stage, 'sha256'), expected, { flag: 'wx' });
    await writeFile(join(stage, 'verified.json'), JSON.stringify({ version: release.version, sha256: expected }), { flag: 'wx' });
    signal.throwIfAborted();
    const existing = await lstat(dest).catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return undefined;
    });
    if (!existing) {
      await rename(stage, dest);
    } else {
      if (!existing.isDirectory() || existing.isSymbolicLink()) throw new Failure('yt-dlp 버전 폴더를 검증할 수 없습니다.');
      const previous = join(dest, name);
      const previousInfo = await lstat(previous).catch(() => undefined);
      if (previousInfo?.isFile() && !previousInfo.isSymbolicLink() &&
          await digest(previous, signal).catch(() => null) === expected) return previous;
      signal.throwIfAborted();
      const backup = await mkdtemp(join(folder, '.yt-old-'));
      const saved = join(backup, release.version);
      await rename(dest, saved);
      try { await rename(stage, dest); }
      catch (error) {
        await rename(saved, dest).catch(() => {});
        throw error;
      }
      await rm(backup, { recursive: true, force: true }).catch(() => {});
    }
    return join(dest, name);
  } finally { await rm(stage, { recursive: true, force: true }).catch(() => {}); }
}

export const releasePage = 'https://github.com/' + appRepo + '/releases/latest';
