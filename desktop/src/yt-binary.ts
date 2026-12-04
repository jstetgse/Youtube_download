import { lstat, readFile, readdir, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { compareVersions, digest, run } from './tools';

type Receipt = { version: string; sha256: string };
declare const __BUNDLED_YT__: Receipt | null;
export const ytVersionPattern = /^\d{4}\.\d{2}\.\d{2}(?:\.\d{1,3})?$/;
const validHash = /^[a-f0-9]{64}$/;

async function versionAt(file: string, signal: AbortSignal) {
  const version = (await run(file, ['--version'], signal)).trim();
  if (!ytVersionPattern.test(version)) throw new Error('Unknown yt-dlp version');
  return version;
}

export async function bundledYtVersion(file: string, signal: AbortSignal,
  receipt = typeof __BUNDLED_YT__ === 'undefined' ? null : __BUNDLED_YT__) {
  if (receipt && await digest(file, signal).catch(() => '') === receipt.sha256) return receipt.version;
  return versionAt(file, signal);
}

export async function cachedYtVersions(folder: string) {
  const root = await lstat(folder).catch(() => undefined);
  if (!root?.isDirectory() || root.isSymbolicLink()) return [];
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
  return entries.filter(e => e.isDirectory() && !e.isSymbolicLink() && ytVersionPattern.test(e.name))
    .map(e => e.name).sort((a, b) => compareVersions(b, a));
}

export async function cachedYtFile(folder: string, version: string, signal: AbortSignal) {
  if (!ytVersionPattern.test(version)) return;
  const path = join(folder, version);
  const file = join(path, 'yt-dlp.exe');
  const [dir, info] = await Promise.all([lstat(path), lstat(file)]);
  if (!dir.isDirectory() || dir.isSymbolicLink() || !info.isFile() || info.isSymbolicLink()) return;
  const sha256 = (await readFile(join(path, 'sha256'), 'utf8')).trim();
  if (!validHash.test(sha256) || await digest(file, signal) !== sha256) return;
  const receiptPath = join(path, 'verified.json');
  const receipt: Receipt | null = await readFile(receiptPath, 'utf8').then(JSON.parse).catch(() => null);
  if (receipt?.version === version && receipt.sha256 === sha256) return file;
  if (await versionAt(file, signal) !== version) return;
  await writeFile(receiptPath, JSON.stringify({ version, sha256 }), { flag: 'wx' }).catch(() => {});
  return file;
}

export async function pruneCachedYt(folder: string, current: string, signal: AbortSignal) {
  const older = (await cachedYtVersions(folder)).filter(version => compareVersions(version, current) < 0);
  for (const version of older) {
    signal.throwIfAborted();
    if (await cachedYtFile(folder, version, signal).catch(() => undefined)) {
      for (const obsolete of older.filter(candidate => candidate !== version)) {
        signal.throwIfAborted();
        const path = join(folder, obsolete);
        const contents = await readdir(path, { withFileTypes: true }).catch(() => []);
        if (contents.some(item => item.name === 'yt-dlp.exe' && item.isFile()) &&
          contents.every(item => item.isFile() && ['yt-dlp.exe', 'sha256', 'verified.json'].includes(item.name))) {
          await rm(path, { recursive: true, force: true }).catch(() => {});
        }
      }
      break;
    }
  }
}

export async function recoverCachedYt(folder: string) {
  const info = await lstat(folder).catch(() => undefined);
  if (!info?.isDirectory() || info.isSymbolicLink()) return;
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.isSymbolicLink() || !/^\.yt-old-[a-z0-9]{6}$/i.test(entry.name)) continue;
    const backup = join(folder, entry.name);
    const versions = await cachedYtVersions(backup);
    if (versions.length === 1) {
      const [version] = versions;
      const dest = join(folder, version);
      const present = await lstat(dest).catch(() => undefined);
      if (!present) await rename(join(backup, version), dest).catch(() => {});
      else {
        const verified = await cachedYtFile(folder, version, AbortSignal.timeout(1500)).catch(() => undefined);
        if (verified) await rm(join(backup, version), { recursive: true, force: true }).catch(() => {});
      }
    }
    await rmdir(backup).catch(() => {});
  }
}
