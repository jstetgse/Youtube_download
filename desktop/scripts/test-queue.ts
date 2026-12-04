import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DownloadQueue } from '../src/queue';
import type { QueueAdd, RecordItem } from '../src/types';

const first = 'https://youtu.be/YE7VzlLtp-4';
const second = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
const create = (links = first, start = false): QueueAdd => ({ links, start, options: { format: 'mp4', quality: '1080', name: '' } });
const noRecord = async () => {};
const allowed = () => true;

async function fixture(run: (root: string, path: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), 'md-queue-'));
  try { await run(root, join(root, 'queue.json')); }
  finally { await rm(root, { recursive: true, force: true }); }
}

async function crashFixture(path: string, root: string, stage: string) {
  let phases = 0;
  const queue = new DownloadQueue(path, () => {
    if (stage === 'before' && ++phases === 4) {
      process.send?.('prepared');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10000);
    }
  });
  await queue.initialize(noRecord);
  queue.enable(true);
  const row = await queue.next(allowed);
  assert.ok(row);
  const signal = new AbortController();
  if (stage === 'before') {
    // The fourth write-side event is the receipt commit. Stop before publishing the result.
    await queue.publish(row, join(root, 'media.mp4'), 'Movie', signal.signal, noRecord);
  } else {
    await queue.publish(row, join(root, 'media.mp4'), 'Movie', signal.signal, async () => {
      process.send?.('published');
      await new Promise(() => { setInterval(() => {}, 1000); });
    });
  }
}

if (process.argv[2] === '--crash-worker') {
  const [path, root, stage] = process.argv.slice(3);
  void crashFixture(path, root, stage).catch(error => { console.error(error); process.exitCode = 1; process.disconnect?.(); });
} else {
  test('stores only approved display metadata and restores older rows without metadata', async () => fixture(async (root, path) => {
    const queue = new DownloadQueue(path, () => {});
    const id = 'YE7VzlLtp-4';
    await queue.add(create(first + '\n' + second), root, value => value === id ? {
      id, title: 'Big Buck Bunny', channel: 'Blender', duration: 597, audio: true, heights: [1080],
      thumbnail: 'https://i.ytimg.com/vi/' + id + '/mqdefault.jpg',
    } : undefined);
    assert.equal((await readFile(path, 'utf8')).includes('https://'), false);
    const restored = new DownloadQueue(path, () => {});
    await restored.initialize(noRecord);
    assert.deepEqual(restored.snapshot().rows[0].media, { title: 'Big Buck Bunny', channel: 'Blender', duration: 597, output: undefined });
    assert.equal(restored.snapshot().rows[1].media, undefined);
  }));

  test('batch validation normalizes video IDs, preserves order and rejects duplicate and playlist-only links', async () => fixture(async (root, path) => {
    const queue = new DownloadQueue(path, () => {});
    assert.deepEqual(await queue.add(create([first, 'https://youtube.com/watch?v=YE7VzlLtp-4&feature=x', 'https://youtube.com/playlist?list=abc', second].join('\n')), root),
      { added: 2, issues: [
        { line: 2, error: '이미 등록되었거나 이전 결과 확인을 기다리는 작업입니다.' },
        { line: 3, error: '유효한 단일 YouTube 영상 링크를 입력하세요.' },
      ] });
    const [a, b] = queue.snapshot().rows;
    await queue.edit(b.id, 'up', noRecord);
    assert.deepEqual(queue.snapshot().rows.map(row => row.id), [b.id, a.id]);
    assert.equal(await queue.next(allowed), undefined);
    queue.enable(true);
    assert.equal((await queue.next(allowed))?.id, b.id);
    assert.equal(await queue.next(allowed), undefined);
    queue.enable(false);
    await queue.finish(b.id, { status: 'failed', error: '지원하지 않는 해상도' }, noRecord);
    assert.equal(await queue.next(allowed), undefined);
    queue.enable(true);
    assert.equal(await queue.next(() => false), undefined);
    assert.equal((await queue.next(allowed))?.id, a.id);
    await queue.finish(a.id, { status: 'cancelled' }, noRecord);
    await queue.edit(b.id, 'retry', noRecord);
    assert.equal((await queue.next(allowed))?.id, b.id);
  }));

  test('corrupt primary uses backup, running work is interrupted, both corrupt copies are preserved', async () => fixture(async (root, path) => {
    const queue = new DownloadQueue(path, () => {});
    await queue.add(create(first + '\n' + second, true), root);
    assert.ok(await queue.next(allowed));
    await writeFile(path, '{broken');
    const restored = new DownloadQueue(path, () => {});
    await restored.initialize(noRecord);
    assert.deepEqual(restored.snapshot().rows.map(row => row.status), ['interrupted', 'waiting']);
    assert.equal(await restored.next(allowed), undefined);
    assert.doesNotThrow(() => JSON.parse('' + JSON.stringify(restored.snapshot())));
    await writeFile(path, 'broken primary');
    await writeFile(path + '.bak', 'broken backup');
    const blocked = new DownloadQueue(path, () => {});
    await blocked.initialize(noRecord);
    assert.equal(blocked.snapshot().blocked, true);
    await assert.rejects(blocked.add(create(), root));
    assert.equal(await readFile(path, 'utf8'), 'broken primary');
    assert.equal(await readFile(path + '.bak', 'utf8'), 'broken backup');
  }));

  test('saving preserves colliding user files, blocks finished duplicates and leaves output untouched on queue removal', async () => fixture(async (root, path) => {
    await mkdir(join(root, 'results'));
    await writeFile(join(root, 'results', 'Movie.mp4'), 'owned by user');
    const source = join(root, 'media.mp4');
    await writeFile(source, 'new rendered payload');
    const queue = new DownloadQueue(path, () => {});
    await queue.add(create(first, true), join(root, 'results'));
    const row = await queue.next(allowed);
    assert.ok(row);
    const records: RecordItem[] = [];
    const outcome = await queue.publish(row, source, 'Movie', new AbortController().signal, async item => { records.push(item); });
    assert.equal(records[0].id, row.id);
    assert.equal(outcome.item.name, 'Movie (1).mp4');
    assert.equal(await readFile(outcome.item.path, 'utf8'), 'new rendered payload');
    assert.equal((await queue.add(create(), join(root, 'results'))).added, 0);
    await queue.edit(row.id, 'remove', noRecord);
    assert.deepEqual((await readdir(join(root, 'results'))).sort(), ['Movie (1).mp4', 'Movie.mp4']);
    assert.equal(await readFile(join(root, 'results', 'Movie.mp4'), 'utf8'), 'owned by user');
  }));

  test('a process kill after filesystem publication restores one completed record without re-downloading', async () => fixture(async (root, path) => {
    const queue = new DownloadQueue(path, () => {});
    await queue.add(create(), root);
    await writeFile(join(root, 'media.mp4'), 'original rendered payload');
    const worker = fork(__filename, ['--crash-worker', path, root, 'after'], { execArgv: [], stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    const exited = once(worker, 'exit');
    try {
      const [event] = await once(worker, 'message', { signal: AbortSignal.timeout(10000) });
      assert.equal(event, 'published');
    } finally { worker.kill('SIGKILL'); await exited; }
    await writeFile(path, 'corrupt primary after crash');
    const records = new Map<string, RecordItem>();
    const record = async (item: RecordItem) => { records.set(item.id, item); };
    const restored = new DownloadQueue(path, () => {});
    await restored.initialize(record);
    assert.equal(restored.snapshot().rows[0].status, 'done');
    assert.equal(records.size, 1);
    assert.equal(await readFile(join(root, 'Movie.mp4'), 'utf8'), 'original rendered payload');
    const secondLaunch = new DownloadQueue(path, () => {});
    await secondLaunch.initialize(async () => { assert.fail('completion was already recorded'); });
    assert.equal(await secondLaunch.next(allowed), undefined);
    assert.equal((await readdir(root)).some(entry => entry.startsWith('.media-downloader-')), false);
  }));

  test('a process kill before filesystem publication cleans staging and waits for a manual retry', async () => fixture(async (root, path) => {
    const queue = new DownloadQueue(path, () => {});
    await queue.add(create(), root);
    await writeFile(join(root, 'media.mp4'), 'source survives crash');
    const worker = fork(__filename, ['--crash-worker', path, root, 'before'], { execArgv: [], stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    const exited = once(worker, 'exit');
    try {
      const [event] = await once(worker, 'message', { signal: AbortSignal.timeout(10000) });
      assert.equal(event, 'prepared');
    } finally { worker.kill('SIGKILL'); await exited; }
    const restored = new DownloadQueue(path, () => {});
    await restored.initialize(async () => { assert.fail('no output was published'); });
    assert.equal(restored.snapshot().rows[0].status, 'interrupted');
    assert.equal(await restored.next(allowed), undefined);
    assert.deepEqual((await readdir(root)).sort(), ['media.mp4', 'queue.json', 'queue.json.bak']);
  }));
}
