import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = new URL('../', import.meta.url);
const file = fileURLToPath(new URL('tools-bin/yt-dlp.exe', root));
let bundled = null;
try {
  const bytes = readFileSync(file);
  const version = execFileSync(file, ['--version'], { encoding: 'utf8', windowsHide: true, timeout: 10_000 }).trim();
  if (!/^\d{4}\.\d{2}\.\d{2}(?:\.\d{1,3})?$/.test(version)) throw new Error('Unexpected bundled yt-dlp version');
  bundled = { version, sha256: createHash('sha256').update(bytes).digest('hex') };
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
await build({
  absWorkingDir: fileURLToPath(root), entryPoints: ['src/main.ts', 'src/preload.ts'], bundle: true,
  platform: 'node', format: 'cjs', external: ['electron'], outdir: 'build', outExtension: { '.js': '.cjs' },
  define: { __BUNDLED_YT__: JSON.stringify(bundled) },
});
