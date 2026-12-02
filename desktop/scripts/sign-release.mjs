import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [folder, notesPath = new URL('../release-notes.md', import.meta.url)] = process.argv.slice(2);
if (!folder) throw new Error('Provide the Windows release folder.');
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const publicSource = await readFile(new URL('../src/release-key.ts', import.meta.url), 'utf8');
const keyInput = [];
for await (const chunk of process.stdin) keyInput.push(chunk);
const key = createPrivateKey(Buffer.concat(keyInput));
const expectedKey = publicSource.match(/releasePublicKey\s*=\s*'([^']+)'/)?.[1];
if (key.asymmetricKeyType !== 'ed25519' || createPublicKey(key).export({ format: 'der', type: 'spki' }).toString('base64') !== expectedKey) {
  throw new Error('The private key does not match the public key bundled with the app.');
}
const files = { installed: 'Media-Downloader-WPF-Setup.exe', portable: 'Media-Downloader-Portable.exe' };
const assets = Object.fromEntries(await Promise.all(Object.entries(files).map(async ([kind, name]) => {
  const file = join(folder, name);
  const info = await stat(file);
  if (!info.isFile() || info.size <= 0 || info.size > 1_000_000_000) throw new Error('Invalid release asset: ' + name);
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return [kind, { name, bytes: info.size, sha256: hash.digest('hex') }];
})));
const notes = (await readFile(notesPath, 'utf8')).trim();
if (notes.length > 8000) throw new Error('Release notes exceed the app limit.');
const data = Buffer.from(JSON.stringify({ schema: 1, version, notes, assets }, null, 2) + '\n');
await writeFile(join(folder, 'update.json'), data);
await writeFile(join(folder, 'update.json.sig'), sign(null, data, key));
