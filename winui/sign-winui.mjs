import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [folder] = process.argv.slice(2);
const version = '2.0.0';
const publicSource = await readFile(new URL('../desktop/src/release-key.ts', import.meta.url), 'utf8');
const keyInput = [];
for await (const chunk of process.stdin) keyInput.push(chunk);
const key = createPrivateKey(Buffer.concat(keyInput));
const expectedKey = publicSource.match(/releasePublicKey\s*=\s*'([^']+)'/)?.[1];
if (key.asymmetricKeyType !== 'ed25519' || createPublicKey(key).export({ format: 'der', type: 'spki' }).toString('base64') !== expectedKey) {
  throw new Error('The private key does not match the public key bundled with the app.');
}
async function manifest(schema, prefix, files, notes) {
  const assets = Object.fromEntries(await Promise.all(Object.entries(files).map(async ([kind, name]) => {
    const file = join(folder, name);
    const info = await stat(file);
    if (!info.isFile() || info.size <= 0 || info.size > 1_000_000_000) throw new Error('Invalid release asset: ' + name);
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    return [kind, { name, bytes: info.size, sha256: hash.digest('hex') }];
  })));
  const data = Buffer.from(JSON.stringify({ schema, version, notes, assets }, null, 2) + '\n');
  await writeFile(join(folder, prefix+'.json'), data);
  await writeFile(join(folder, prefix+'.json.sig'), sign(null, data, key));
}
await manifest(2, 'winui-update', { installed: 'Media-Downloader-Setup-2.0.0-x64.exe', portable: 'Media-Downloader-WinUI-2.0.0-x64.zip' },
  'Media Downloader 2.0.0 · WinUI 3 정식 버전입니다. 현재 사용자용 설치와 서명 검증 업데이트를 지원합니다.');
await manifest(1, 'update', { installed: 'Media-Downloader-WPF-Setup.exe', portable: 'Media-Downloader-Portable.exe' },
  '현재 사용자용 1.2.1 설치판은 앱 종료 후 WinUI 3로 전환합니다. 기존 설정과 기록 및 지원되는 대기 작업을 가져옵니다. 새 앱이 정상 실행되면 이전 설치를 제거합니다. 별도 음악 편집 작업은 먼저 마쳐 주세요. 포터블은 저장한 EXE를 빈 폴더에서 실행하세요.');
