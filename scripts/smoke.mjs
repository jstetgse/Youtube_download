import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { request as httpRequest } from 'node:http';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const origin = process.env.TEST_ORIGIN ?? 'http://localhost:3000';
const password = process.env.TEST_PASSWORD;
assert.ok(password, 'Set TEST_PASSWORD for an isolated instance.');
const folder = mkdtempSync(join(tmpdir(), 'md-test-'));
let cookie;
function api(path, method = 'GET', body, authenticated = true) {
  const raw = Buffer.isBuffer(body);
  return fetch(origin + '/api/' + path, {
    method, body: raw ? body : body ? JSON.stringify(body) : undefined,
    headers: { origin, ...(authenticated && cookie ? { cookie } : {}),
      ...(body ? { 'content-type': raw ? 'application/octet-stream' : 'application/json' } : {}) },
  });
}

async function wait(id, phase) {
  for (let n = 0; n < 45; n++) {
    const res = await api('conversions/' + id);
    assert.equal(res.status, 200);
    const data = await res.json();
    if (data.phase === phase) return data;
    assert.ok(!['failed', 'cancelled', 'expired'].includes(data.phase), JSON.stringify(data));
    await sleep(400);
  }
  assert.fail('Job did not reach ' + phase);
}

async function create(format, quality) {
  const response = await api('conversions', 'POST', { format, quality, name: '테스트.mp4' });
  assert.equal(response.status, 201);
  return (await response.json()).id;
}

try {
  const source = join(folder, 'source.mp4');
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x480:rate=15',
    '-f', 'lavfi', '-i', 'sine=frequency=500', '-t', '2', '-c:v', 'libx264', '-threads', '2', '-c:a', 'aac', source]);
  assert.equal((await api('health')).status, 200);
  assert.equal((await api('conversions/private/download')).status, 401);
  assert.equal((await api('login', 'POST', { password: password + 'incorrect' })).status, 401);
  async function signIn() {
    const login = await api('login', 'POST', { password });
    assert.equal(login.status, 200);
    cookie = login.headers.get('set-cookie').split(';')[0];
  }
  async function signOut() {
    assert.equal((await api('logout', 'POST')).status, 200);
    assert.equal((await api('session')).status, 401);
  }
  await signIn();
  assert.equal((await api('youtube?url=https://example.com')).status, 400);
  const pending = await create('mp4', '720');
  assert.equal((await api('conversions', 'POST', { name: 'other', format: 'mp4', quality: '720' })).status, 409);
  assert.equal((await api('conversions/' + pending, 'DELETE')).status, 200);
  const partial = await create('mp4', '720');
  const partialRequest = httpRequest(origin + '/api/conversions/' + partial + '/input', {
    method: 'PUT', headers: { origin, cookie, 'content-length': 50000 },
  });
  partialRequest.on('error', () => {});
  partialRequest.write(Buffer.alloc(1024));
  await wait(partial, 'uploading');
  partialRequest.destroy();
  const interrupted = await wait(partial, 'cancelled');
  assert.equal(interrupted.error, 'cancelled');

  const options = [
    ['mp4', 'original'], ['mp4', '1080'], ['mp4', '720'], ['mp4', '480'], ['mp4', '360'],
    ['mp3', '128'], ['mp3', '192'], ['mp3', '256'], ['mp3', '320'],
  ];
  for (const [index, [format, quality]] of options.entries()) {
    if ([2, 7].includes(index)) { await signOut(); await signIn(); }
    const id = await create(format, quality);
    assert.equal((await api('conversions/' + id + '/input', 'PUT', readFileSync(source))).status, 202);
    const result = await wait(id, 'ready');
    assert.equal(result.progress, 100);
    const response = await api('conversions/' + id + '/download?delete=1');
    assert.equal(response.status, 200);
    const file = join(folder, 'result.' + format);
    writeFileSync(file, Buffer.from(await response.arrayBuffer()));
    const { streams } = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', file]));
    if (format === 'mp3') {
      assert.equal(streams[0].codec_name, 'mp3');
      assert.equal(Number(streams[0].bit_rate), Number(quality) * 1000);
    } else {
      assert.equal(streams[0].codec_name, 'h264');
      assert.equal(streams[0].height, quality === '360' ? 360 : 480);
      assert.equal(streams[1].codec_name, 'aac');
    }
    assert.equal((await api('conversions/' + id + '/download')).status, 409);
  }
  const bad = await create('mp4', '360');
  assert.equal((await api('conversions/' + bad + '/input', 'PUT', Buffer.from('invalid video'))).status, 202);
  assert.equal((await wait(bad, 'failed')).error, 'invalid_media');
  await signOut();
  console.log('HTTP smoke passed: authentication, queue, cancellation, interrupted upload, all quality options, deletion and invalid media.');
} finally {
  rmSync(folder, { recursive: true, force: true });
}
