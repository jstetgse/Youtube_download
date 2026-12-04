import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { access, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { test } from 'node:test';
import { AnalysisCache } from '../src/analysis-cache';
import { cleanWorkDirectories, ensureWorkDirectory } from '../src/local-work';
import { freeSpace } from '../src/media';
import { downloadVerified } from '../src/releases';
import { bundledYtVersion, cachedYtFile, pruneCachedYt, recoverCachedYt } from '../src/yt-binary';

async function fixture(run: (root: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), 'media-optimization-'));
  try { await run(root); } finally { await rm(root, { recursive: true, force: true }); }
}

test('reuses the same ID, refreshes stale formats and drops entries on version change or expiry', async () => {
  let calls = 0;
  let now = 0;
  const cache = new AnalysisCache(async url => {
    calls++;
    return { video: { id: url.slice(-11), title: '', channel: '', duration: 1, heights: [720], audio: true }, formats: [] };
  }, () => now);
  const first = 'https://youtu.be/abcdefghijk';
  const same = 'https://www.youtube.com/watch?v=abcdefghijk';
  const signal = new AbortController();
  const get = (url = first, version = '2026.11.23', refresh = false) => cache.get(url, version, signal.signal, refresh);
  assert.equal((await get()).cached, false);
  assert.equal((await get(same)).cached, true);
  assert.equal((await get(first, '2026.11.23', true)).cached, false);
  now += 300_001;
  assert.equal((await get()).cached, false);
  assert.equal((await get(first, '2026.12.04')).cached, false);
  for (let i = 1; i <= 32; i++) await get('https://youtu.be/' + String(i).padStart(11, '0'), '2026.12.04');
  assert.equal((await get(first, '2026.12.04')).cached, false);
  assert.equal(calls, 37);
  signal.abort();
  await assert.rejects(get(first, '2026.12.04'), { name: 'AbortError' });
});

test('compares immutable bundle receipt digest and restores the previous version after interrupted promotion', () =>
  fixture(async root => {
    const bin = join(root, 'test.exe');
    const contents = 'version metadata fixture, should never execute';
    await writeFile(bin, contents);
    const hash = createHash('sha256').update(contents).digest('hex');
    const version = '2026.11.23';
    const signal = new AbortController().signal;
    assert.equal(await bundledYtVersion(bin, signal, { version, sha256: hash }), version);
    await assert.rejects(bundledYtVersion(bin, signal, { version, sha256: '0'.repeat(64) }));
    const backup = join(root, '.yt-old-Ab1234', version);
    await mkdir(backup, { recursive: true });
    await writeFile(join(backup, 'yt-dlp.exe'), contents);
    await writeFile(join(backup, 'sha256'), hash);
    await writeFile(join(backup, 'verified.json'), JSON.stringify({ version, sha256: hash }));
    await recoverCachedYt(root);
    assert.equal(await readFile(join(root, version, 'yt-dlp.exe'), 'utf8'), contents);
    assert.equal(await cachedYtFile(root, version, signal), join(root, version, 'yt-dlp.exe'));
    for (const candidate of ['2026.10.01', '2026.10.02']) {
      await mkdir(join(root, candidate));
      await writeFile(join(root, candidate, 'yt-dlp.exe'), contents);
      await writeFile(join(root, candidate, 'sha256'), hash);
      await writeFile(join(root, candidate, 'verified.json'), JSON.stringify({ version: candidate, sha256: hash }));
    }
    await pruneCachedYt(root, version, signal);
    await access(join(root, version));
    await access(join(root, '2026.10.02'));
    await assert.rejects(access(join(root, '2026.10.01')), { code: 'ENOENT' });
  }));

test('keeps working through slow progress and distinguishes no response from body stall', () => fixture(async root => {
  const original = globalThis.fetch;
  const url = 'https://github.com/test/download';
  const data = Buffer.from('abc');
  const asset = { name: 'test.exe', bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') };
  const signal = new AbortController().signal;
  try {
    globalThis.fetch = async () => new Response(new ReadableStream({
      async start(controller) {
        for (const b of data) { await pause(45); controller.enqueue(Uint8Array.of(b)); }
        controller.close();
      },
    }));
    await downloadVerified(url, join(root, 'slow'), asset, signal, () => {}, { response: 65, idle: 160, total: 1000 });
    assert.deepEqual(await readFile(join(root, 'slow')), data);
    globalThis.fetch = async (_input, init) => {
      await pause(300, null, { signal: init?.signal ?? undefined });
      return new Response('');
    };
    await assert.rejects(downloadVerified(url, join(root, 'connect'), asset, signal, () => {},
      { response: 40, idle: 500, total: 1000 }), /응답 시간이/);
    globalThis.fetch = async () => new Response(new ReadableStream({
      start(controller) { controller.enqueue(data.subarray(0, 1)); },
    }));
    await assert.rejects(downloadVerified(url, join(root, 'stall'), asset, signal, () => {},
      { response: 500, idle: 40, total: 1000 }), /수신이 중단/);
  } finally { globalThis.fetch = original; }
}));

test('reaps app-owned work directories, preserves junctions and detects insufficient space', () => fixture(async root => {
  const work = join(root, 'work');
  const userDir = join(root, 'personal');
  await ensureWorkDirectory(work);
  await mkdir(userDir);
  await writeFile(join(userDir, 'keep'), 'original');
  await mkdir(join(work, '.app-Ab1234'));
  await mkdir(join(work, 'notes'));
  await symlink(userDir, join(work, '.app-Cd1234'), process.platform === 'win32' ? 'junction' : 'dir');
  await cleanWorkDirectories(work, /^\.app-[a-z0-9]{6}$/i);
  await assert.rejects(access(join(work, '.app-Ab1234')), { code: 'ENOENT' });
  assert.equal(await readFile(join(work, '.app-Cd1234', 'keep'), 'utf8'), 'original');
  await access(join(work, 'notes'));
  await assert.rejects(ensureWorkDirectory(join(work, '.app-Cd1234')));
  await assert.rejects(freeSpace(work, Number.MAX_SAFE_INTEGER), /저장 공간이 부족/);
}));
