import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [folder] = process.argv.slice(2);
const version = '2.0.0-rc01';
const publicSource = await readFile(new URL('../desktop/src/release-key.ts', import.meta.url), 'utf8');
const keyInput = [];
for await (const chunk of process.stdin) keyInput.push(chunk);
const key = createPrivateKey(Buffer.concat(keyInput));
const expectedKey = publicSource.match(/releasePublicKey\s*=\s*'([^']+)'/)?.[1];
if (key.asymmetricKeyType !== 'ed25519' || createPublicKey(key).export({ format: 'der', type: 'spki' }).toString('base64') !== expectedKey) {
  throw new Error('The private key does not match the public key bundled with the app.');
}
const files = { installed: 'Media-Downloader-Setup-2.0.0-rc01-x64.exe', portable: 'Media-Downloader-WinUI-2.0.0-rc01-x64.zip' };
const assets = Object.fromEntries(await Promise.all(Object.entries(files).map(async ([kind, name]) => {
  const file = join(folder, name);
  const info = await stat(file);
  if (!info.isFile() || info.size <= 0 || info.size > 1_000_000_000) throw new Error('Invalid release asset: ' + name);
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return [kind, { name, bytes: info.size, sha256: hash.digest('hex') }];
})));
const notes = 'Windows 네이티브 설치·복구·제거와 서명 검증 업데이트를 지원합니다. 이전 Electron 앱과 사용자 데이터를 유지합니다.';
if (notes.length > 8000) throw new Error('Release notes exceed the app limit.');
const data = Buffer.from(JSON.stringify({ schema: 2, version, notes, assets }, null, 2) + '\n');
await writeFile(join(folder, 'winui-update.json'), data);
await writeFile(join(folder, 'winui-update.json.sig'), sign(null, data, key));
