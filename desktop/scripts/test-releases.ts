import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, test } from 'node:test';
import { assetNames, checkAppRelease, checkYtRelease, downloadVerified, installYt, parseManifest } from '../src/releases';
import { run } from '../src/tools';

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const key = publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
const bytes = Buffer.from('deterministic test content');
const hash = createHash('sha256').update(bytes).digest('hex');
const asset = (name: string) => ({ name, bytes: bytes.length, sha256: hash });
const manifest = {
  schema: 1, version: '1.0.5', notes: '업데이트',
  assets: { installed: asset(assetNames.installed), portable: asset(assetNames.portable) },
};
const release = Buffer.from(JSON.stringify(manifest));
const signature = sign(null, release, privateKey);
const originalFetch = globalThis.fetch;
const scratch = mkdtemp(join(tmpdir(), 'media-update-tests-'));
after(async () => rm(await scratch, { recursive: true, force: true }));
afterEach(() => { globalThis.fetch = originalFetch; });

test('authenticates the exact manifest bytes and selected release tag', () => {
  assert.deepEqual(parseManifest(release, signature, '1.0.5', key), manifest);
  assert.throws(() => parseManifest(Buffer.concat([release, Buffer.from(' ')]), signature, '1.0.5', key), /서명/);
  assert.throws(() => parseManifest(release, signature, '1.0.6', key), /버전/);
  assert.throws(() => parseManifest(release, signature, '1.0.5'), /서명/);
});

test('handles current release, offline, malformed version, and rejected signature', async () => {
  const current = { tag_name: 'v1.0.4', draft: false, prerelease: false, assets: [] };
  const signal = AbortSignal.timeout(5000);
  globalThis.fetch = async () => Response.json(current);
  assert.deepEqual(await checkAppRelease('1.0.4', signal), { version: '1.0.4' });
  globalThis.fetch = async () => { throw new Error('offline'); };
  await assert.rejects(checkAppRelease('1.0.4', signal), /offline/);
  globalThis.fetch = async () => Response.json({ ...current, tag_name: 'v1.0.5-beta' });
  await assert.rejects(checkAppRelease('1.0.4', signal), /안정 버전/);
  globalThis.fetch = async input => String(input).endsWith('.sig') ? new Response(new Uint8Array(signature)) :
    String(input).endsWith('update.json') ? new Response(new Uint8Array(release)) : Response.json({ ...current, tag_name: 'v1.0.5' });
  await assert.rejects(checkAppRelease('1.0.4', signal), /서명/);
});

test('reports streamed bytes only and rejects a modified payload or redirect', async () => {
  const url = 'https://github.com/test/releases/download/file.exe';
  const signal = AbortSignal.timeout(5000);
  globalThis.fetch = async () => new Response(new Uint8Array(bytes));
  const progress: (number | null)[] = [];
  await downloadVerified(url, join(await scratch, 'ok.exe'), asset('ok.exe'), signal, value => progress.push(value));
  assert.equal(progress[0], 0);
  assert.equal(progress.at(-1), 100);
  await assert.rejects(downloadVerified(url, join(await scratch, 'bad.exe'), { ...asset('bad.exe'), sha256: '0'.repeat(64) },
    signal, () => {}), /SHA-256/);
  globalThis.fetch = async () => Response.redirect('https://example.invalid/file.exe');
  await assert.rejects(downloadVerified(url, join(await scratch, 'redirect.exe'), asset('file.exe'), signal, () => {}), /공식 업데이트 주소/);
});

test('rejects an incorrect yt-dlp checksum without touching a prior version', async () => {
  const { mkdir, stat, writeFile } = await import('node:fs/promises');
  const root = join(await scratch, 'tools');
  const prev = join(root, '2026.01.01');
  await mkdir(prev, { recursive: true });
  await writeFile(join(prev, 'yt-dlp.exe'), bytes);
  globalThis.fetch = async input => {
    if (String(input).endsWith('SHA2-256SUMS')) return new Response('0'.repeat(64) + '  yt-dlp.exe\n');
    if (String(input).endsWith('yt-dlp.exe')) return new Response(new Uint8Array(bytes));
    return Response.json({ tag_name: '2026.01.02', draft: false, prerelease: false, assets: [{ name: 'yt-dlp.exe', size: bytes.length }] });
  };
  const signal = AbortSignal.timeout(5000);
  const latest = await checkYtRelease(signal);
  await assert.rejects(installYt(latest, root, signal, () => {}), /SHA-256/);
  assert.equal((await stat(join(prev, 'yt-dlp.exe'))).size, bytes.length);
});

test('cancels a running file stream without reporting completion', async () => {
  const controller = new AbortController();
  let cancelled = false;
  globalThis.fetch = async () => new Response(new ReadableStream({
    start(stream) { stream.enqueue(Uint8Array.of(1)); },
    cancel() { cancelled = true; },
  }));
  const progress: (number | null)[] = [];
  await assert.rejects(downloadVerified('https://github.com/test/releases/download/file.exe',
    join(await scratch, 'cancel.exe'), asset('cancel.exe'), controller.signal, value => {
      progress.push(value);
      if (value !== 0) controller.abort();
    }), { name: 'AbortError' });
  assert.ok(cancelled);
  assert.ok(!progress.includes(100));
});

test('checks and activates a real Windows yt-dlp executable through staged replacement',
  { skip: !process.env.MEDIA_TEST_YT }, async () => {
    const binary = process.env.MEDIA_TEST_YT!;
    const signal = AbortSignal.timeout(30_000);
    const version = (await run(binary, ['--version'], signal)).trim();
    const contents = await readFile(binary);
    const hash = createHash('sha256').update(contents).digest('hex');
    globalThis.fetch = async input => String(input).endsWith('SHA2-256SUMS') ? new Response(hash + '  yt-dlp.exe\n') :
      new Response(new Uint8Array(contents));
    const dest = await installYt({ version, bytes: contents.length }, join(await scratch, 'verified-yt'), signal, () => {});
    assert.equal((await run(dest, ['--version'], signal)).trim(), version);
    assert.equal(await readFile(join(dest, '..', 'sha256'), 'utf8'), hash);
  });

test('detects a production-signed offer from the distribution API metadata',
  { skip: !process.env.MEDIA_TEST_RELEASE }, async () => {
    const folder = process.env.MEDIA_TEST_RELEASE!;
    const data = await readFile(join(folder, 'update.json'));
    const signature = await readFile(join(folder, 'update.json.sig'));
    const expected = JSON.parse(data.toString('utf8'));
    globalThis.fetch = async input => {
      if (String(input).endsWith('update.json')) return new Response(new Uint8Array(data));
      if (String(input).endsWith('update.json.sig')) return new Response(new Uint8Array(signature));
      return Response.json({ tag_name: 'v' + expected.version, draft: false, prerelease: false,
        assets: Object.values(expected.assets as typeof manifest.assets).map(({ name, bytes }) => ({ name, size: bytes })) });
    };
    const result = await checkAppRelease('1.0.3', AbortSignal.timeout(5000));
    assert.deepEqual(result.manifest, expected);
  });
