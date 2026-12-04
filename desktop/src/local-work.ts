import { lstat, mkdir, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

export async function ensureWorkDirectory(path: string) {
  await mkdir(path, { recursive: true });
  const info = await lstat(path);
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Invalid application work directory');
}

export async function cleanWorkDirectories(root: string, names: RegExp) {
  const info = await lstat(root).catch(() => undefined);
  if (!info?.isDirectory() || info.isSymbolicLink()) return;
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (entry.isDirectory() && !entry.isSymbolicLink() && names.test(entry.name)) {
      await rm(join(root, entry.name), { recursive: true, force: true, maxRetries: 2 }).catch(() => {});
    }
  }
}
