import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { access, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

const [executable, tools, minutesArg = '30'] = process.argv.slice(2);
const minutes = Number(minutesArg);
if (!executable || !tools || !Number.isFinite(minutes) || minutes <= 0) throw new Error('Usage: test-stability <app.exe> <tools folder> [minutes]');
const root = await mkdtemp(join(tmpdir(), 'media-soak-'));
const profile = join(root, 'profile');
const output = join(root, 'output');
const work = join(profile, 'media-work');
const video = join(root, 'fixture.mp4');
const alternate = join(root, 'fixture-b.mp4');
let child;
let close;
let client;
let desktop;
const log = result => console.log(JSON.stringify(result));
const hash = async file => createHash('sha256').update(await readFile(file)).digest('hex');

async function until(check, label, milliseconds = 30_000) {
  const end = Date.now() + milliseconds;
  while (Date.now() < end) {
    const value = await check();
    if (value) return value;
    await pause(65);
  }
  throw new Error('Timed out: ' + label);
}

async function connect(url) {
  const socket = new WebSocket(url);
  let sequence = 0;
  const pending = new Map();
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    pending.get(message.id)?.(message);
  });
  await once(socket, 'open', { signal: AbortSignal.timeout(2500) });
  return {
    close: () => socket.close(),
    call(method, params = {}) {
      const id = ++sequence;
      return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => { pending.delete(id); reject(new Error(method + ' timed out')); }, 5000);
        pending.set(id, message => {
          clearTimeout(timeout);
          pending.delete(id);
          if (message.error) reject(new Error(message.error.message));
          else resolve(message.result);
        });
        socket.send(JSON.stringify({ id, method, params }));
      });
    },
  };
}

async function evaluate(expression) {
  const response = await client.call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description ?? expression);
  return response.result.value;
}

async function launch() {
  child = spawn(resolve(executable), ['--user-data-dir=' + profile, '--remote-debugging-port=0'], { stdio: 'ignore' });
  close = once(child, 'exit');
  const port = await until(async () => (await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '')).split('\n')[0], 'debug port');
  const base = 'http://127.0.0.1:' + port;
  const target = await until(async () => {
    const targets = await fetch(base + '/json/list').then(response => response.json()).catch(() => []);
    return targets.find(tab => tab.url === 'mediaapp://ui/');
  }, 'main renderer');
  client = await connect(target.webSocketDebuggerUrl);
  const version = await fetch(base + '/json/version').then(response => response.json());
  desktop = await connect(version.webSocketDebuggerUrl);
  await until(() => evaluate('Boolean(window.desktop && document.querySelector(".sidebar"))').catch(() => false), 'app ready');
  await evaluate(`(() => {
    const input = document.createElement('input'); input.type = 'file'; input.id = 'soak-file'; document.body.append(input);
    window.desktop.onJob(job => { window.soakJob = job; });
    return true;
  })()`);
}

async function stop(force = false) {
  if (!child || child.exitCode !== null) return;
  client?.close();
  if (!force) {
    void desktop?.call('Browser.close').catch(() => {});
    await Promise.race([close, pause(750)]);
  }
  if (child.exitCode === null) {
    execFileSync('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' });
    await close;
  }
  desktop?.close();
  await rm(join(profile, 'DevToolsActivePort'), { force: true });
}

async function begin(input, format) {
  const { root: doc } = await client.call('DOM.getDocument');
  const { nodeId } = await client.call('DOM.querySelector', { nodeId: doc.nodeId, selector: '#soak-file' });
  await client.call('DOM.setFileInputFiles', { nodeId, files: [input] });
  const selected = await evaluate('window.desktop.drop(document.querySelector("#soak-file").files[0])');
  assert.equal(selected.ok, true);
  const options = { source: 'file', input: selected.value, name: 'soak-output', format, quality: format === 'mp4' ? 'original' : '192' };
  const started = await evaluate(`(window.soakJob = undefined, window.desktop.start(${JSON.stringify(options)}))`);
  assert.equal(started.ok, true);
}

async function snapshot(label, completed, cancelled) {
  await client.call('HeapProfiler.collectGarbage');
  const heap = await client.call('Runtime.getHeapUsage');
  const dom = await client.call('Memory.getDOMCounters');
  const { processInfo } = await desktop.call('SystemInfo.getProcessInfo');
  const ids = processInfo.map(p => p.id).filter(Number.isInteger);
  const cpu = processInfo.reduce((sum, p) => sum + p.cpuTime, 0);
  const privateBytes = Number(execFileSync('pwsh.exe', ['-NoProfile', '-Command',
    `(Get-Process -Id ${ids.join(',')} -ErrorAction SilentlyContinue | Measure-Object PrivateMemorySize64 -Sum).Sum`],
  { windowsHide: true, encoding: 'utf8', timeout: 8000 }).trim());
  log({ label, completed, cancelled, cpuSeconds: cpu, privateMiB: +(privateBytes / 1048576).toFixed(1),
    heapMiB: +(heap.usedSize / 1048576).toFixed(2), nodes: dom.nodes });
}

try {
  await mkdir(profile);
  await mkdir(output);
  await writeFile(join(profile, 'settings.json'), JSON.stringify({
    settings: { folder: output, theme: 'system', checkAppUpdates: false, autoUpdateYt: false }, history: [],
  }));
  execFileSync(join(resolve(tools), 'ffmpeg.exe'), ['-hide_banner', '-v', 'error', '-f', 'lavfi', '-i',
    'testsrc2=size=1920x1080:rate=60', '-f', 'lavfi', '-i', 'sine=frequency=880:sample_rate=44100', '-t', '9',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-threads', '2', '-c:a', 'aac', video],
  { windowsHide: true, timeout: 30_000 });
  await writeFile(alternate, await readFile(video));
  const original = await hash(video);
  await launch();
  await mkdir(join(work, 'keep-notes'));
  await mkdir(join(profile, 'app-updates', '.app-Ab1234'), { recursive: true });
  await mkdir(join(profile, 'updates', '.yt-Ab1234'), { recursive: true });
  await begin(video, 'mp4');
  await until(async () => (await readdir(work)).some(name => name !== 'keep-notes'), 'created work before force exit');
  await stop(true);
  await launch();
  assert.deepEqual(await readdir(work), ['keep-notes']);
  assert.deepEqual(await readdir(join(profile, 'app-updates')), []);
  assert.deepEqual(await readdir(join(profile, 'updates')), []);
  assert.equal(await hash(video), original);
  await access(join(profile, 'settings.json'));
  log({ label: 'force-exit-recovery-passed' });

  let completed = 0;
  let cancelled = 0;
  let i = 0;
  const start = Date.now();
  let nextReport = start + 60_000;
  await snapshot('begin', completed, cancelled);
  do {
    const abort = i % 3 === 0;
    await begin(i % 2 ? video : alternate, i % 3 === 1 ? 'mp3' : 'mp4');
    if (abort) {
      await until(async () => (await evaluate('window.soakJob?.phase')) === 'converting', 'active conversion for cancellation');
      assert.equal((await evaluate('window.desktop.cancel()')).ok, true);
    }
    const job = await until(async () => {
      const job = await evaluate('window.soakJob');
      return job && ['done', 'failed', 'cancelled'].includes(job.phase) ? job : undefined;
    }, 'terminal result');
    assert.equal(job.phase, abort ? 'cancelled' : 'done', JSON.stringify(job));
    if (abort) cancelled++;
    else {
      assert.equal(dirname(job.item.path), output);
      await rm(job.item.path);
      completed++;
    }
    await until(async () => (await readdir(work)).every(name => name === 'keep-notes'), 'work cleanup');
    if (Date.now() >= nextReport) {
      await snapshot('minute-' + Math.floor((Date.now() - start) / 60_000), completed, cancelled);
      nextReport += 60_000;
    }
    i++;
    await pause(700);
  } while (Date.now() - start < minutes * 60_000);
  await snapshot('end', completed, cancelled);
  assert.equal(await hash(video), original);
  assert.equal(await hash(alternate), original);
  assert.deepEqual(await readdir(output), []);
  log({ label: 'soak-passed', elapsedSeconds: Math.round((Date.now() - start) / 1000), completed, cancelled });
} finally {
  await stop().catch(() => {});
  await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }).catch(() => {});
}
