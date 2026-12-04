import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

const [baseline, candidate, tools, screenshots] = process.argv.slice(2, 6).map(path => resolve(path));
const skipStartup = process.argv.includes('--skip-startup');
assert.ok(baseline && candidate && tools && screenshots, 'Provide baseline, candidate, tool directory and screenshot directory');
const root = await mkdtemp(join(tmpdir(), 'md-queue-app-'));
const output = join(root, 'output');
const profile = join(root, 'queue');
const sources = ['https://www.youtube.com/watch?v=YE7VzlLtp-4', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'];
const log = result => console.log(JSON.stringify(result));

async function until(check, label, timeout = 45000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await pause(55);
  }
  throw new Error('Timed out: ' + label);
}

async function connect(url) {
  const socket = new WebSocket(url);
  let sequence = 0;
  const pending = new Map();
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    pending.get(message.id)?.(message);
  });
  await once(socket, 'open', { signal: AbortSignal.timeout(2500) });
  return {
    close: () => socket.close(),
    call(method, params = {}) {
      const id = ++sequence;
      return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => { pending.delete(id); reject(new Error(method + ' timed out')); }, 12000);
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

async function writeSettings(path) {
  await mkdir(path, { recursive: true });
  await writeFile(join(path, 'settings.json'), JSON.stringify({
    settings: { folder: output, theme: 'system', checkAppUpdates: false, autoUpdateYt: false }, history: [],
  }));
}

async function launch(executable, path) {
  await rm(join(path, 'DevToolsActivePort'), { force: true });
  const began = performance.now();
  const child = spawn(executable, ['--user-data-dir=' + path, '--remote-debugging-port=0'], { stdio: 'ignore' });
  const exited = once(child, 'exit');
  let renderer;
  let desktop;
  async function stop(force = false) {
    renderer?.close();
    if (!force && desktop) {
      void desktop.call('Browser.close').catch(() => {});
      await Promise.race([exited, pause(850)]);
    }
    if (child.exitCode === null && child.signalCode === null) {
      execFileSync('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' });
      await exited;
    }
    desktop?.close();
  }
  try {
    const port = await until(async () => (await readFile(join(path, 'DevToolsActivePort'), 'utf8').catch(() => '')).split('\n')[0], 'debug port');
    const origin = 'http://127.0.0.1:' + port;
    const target = await until(async () => {
      const list = await fetch(origin + '/json/list').then(result => result.json()).catch(() => []);
      return list.find(item => item.url === 'mediaapp://ui/');
    }, 'renderer');
    renderer = await connect(target.webSocketDebuggerUrl);
    async function evaluate(expression, awaitPromise = true) {
      const result = await renderer.call('Runtime.evaluate', { expression, awaitPromise, returnByValue: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? expression);
      return result.result.value;
    }
    await until(() => evaluate('Boolean(document.querySelector(".sidebar") && window.desktop)'), 'main UI');
    const startup = Math.round(performance.now() - began);
    const browser = await fetch(origin + '/json/version').then(result => result.json());
    desktop = await connect(browser.webSocketDebuggerUrl);
    return {
      startup, stop, evaluate,
      async screenshot(name) {
        const { cssContentSize } = await renderer.call('Page.getLayoutMetrics');
        const { width, height } = cssContentSize;
        const { data } = await renderer.call('Page.captureScreenshot', {
          format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 },
        });
        await writeFile(join(screenshots, name + '.png'), Buffer.from(data, 'base64'));
      },
      dimensions: params => renderer.call('Emulation.setDeviceMetricsOverride', params),
    };
  } catch (error) { await stop(true); throw error; }
}

async function inspect(app, url) {
  await app.evaluate('window.result = undefined; window.desktop.inspect(' + JSON.stringify(url) + ').then(value => { window.result = value; }); true', false);
  return until(() => app.evaluate('window.result'), 'YouTube analysis');
}

async function ready(app, expression, label, timeout) {
  return until(() => app.evaluate(expression), label, timeout);
}

async function queueAdd(app, links, format, quality, start = false) {
  return app.evaluate('window.desktop.queueAdd(' + JSON.stringify({ links, start, options: { format, quality, name: '' } }) + ')');
}

function probe(path) {
  return JSON.parse(execFileSync(join(tools, 'ffprobe.exe'), ['-v', 'error', '-show_entries',
    'stream=codec_type,codec_name,height,bit_rate', '-of', 'json', path], { windowsHide: true, encoding: 'utf8', timeout: 12000 })).streams;
}

let app;
try {
  await mkdir(output);
  await mkdir(screenshots, { recursive: true });
  for (let i = 0; !skipStartup && i < 5; i++) {
    const cases = i % 2 === 0 ? [baseline, candidate] : [candidate, baseline];
    for (const exe of cases) {
      const path = join(root, (exe === baseline ? 'baseline' : 'candidate') + '-' + i);
      await writeSettings(path);
      const sample = await launch(exe, path);
      const version = await sample.evaluate('window.desktop.updateState().then(reply => reply.value.versions["앱"])');
      log({ test: 'startup', version, ms: sample.startup });
      await sample.stop();
    }
  }
  await writeSettings(profile);
  app = await launch(candidate, profile);
  await ready(app, 'document.querySelector(".queue-panel") && document.querySelector(".entry-actions button")?.textContent.includes("대기열")', 'manager');
  await app.screenshot('manager-system');
  const redesigned = await app.evaluate('Boolean(document.querySelector(".entry-advanced"))');
  await app.evaluate('document.querySelector(".entry-switch button:last-child").click(); true');
  await ready(app, 'Boolean(document.querySelector("#urls"))', 'batch input');
  const analysis = [];
  for (const url of sources) {
    const result = await inspect(app, url);
    log({ test: 'analysis', ok: result.ok, title: result.value?.title, heights: result.value?.heights, error: result.error });
    if (result.ok) analysis.push({ url, ...result.value });
  }
  const sample = analysis.find(item => item.heights.includes(1080) && item.audio) ?? analysis.find(item => item.heights.length && item.audio);
  assert.ok(sample, 'An authorized public test clip must be available');
  const height = sample.heights.includes(1080) ? '1080' : 'best';
  const added = await queueAdd(app, sample.url + '\ninvalid example\n' + sample.url, 'mp4', height);
  assert.equal(added.ok && added.value.added, 1);
  assert.deepEqual(added.value.issues.map(issue => issue.line), [2, 3]);
  assert.equal((await queueAdd(app, sample.url, 'mp3', '192')).value.added, 1);
  await ready(app, 'document.querySelectorAll(".queue-item").length === 2', 'two queued rows');
  if (redesigned) {
    assert.ok(await app.evaluate('Boolean(document.querySelector(".queue-thumbnail img"))'), 'analyzed batch entries have thumbnails');
    await app.evaluate('document.querySelector(".queue-thumbnail img").dispatchEvent(new Event("error")); true');
    await ready(app, 'document.querySelectorAll(".queue-thumbnail img").length === 1', 'thumbnail fallback');
    await app.evaluate('document.querySelector(".queue-filters button:last-child").click(); true');
    await ready(app, 'Boolean(document.querySelector(".queue-empty")) && document.querySelectorAll(".queue-item").length === 0', 'empty failed filter');
    await app.evaluate('document.querySelector(".queue-filters button:first-child").click(); document.querySelector(".entry-advanced summary").click(); true');
    await ready(app, 'Boolean(document.querySelector(".entry-advanced[open]"))', 'advanced settings');
    await app.screenshot('manager-advanced');
    await app.evaluate('document.querySelector(".entry-advanced summary").click(); true');
  }
  await app.screenshot('manager-queued');
  await app.evaluate('window.transitions = []; window.desktop.onQueueProgress(({job}) => window.transitions.push({phase: job.phase, at: performance.now()})); true');
  const began = await app.evaluate('performance.now()');
  assert.ok((await app.evaluate('window.desktop.queueCommand({action:"resume"})')).ok);
  await ready(app, 'document.querySelector(".active-item progress")?.value >= 2 && window.transitions.some(event => event.phase === "receiving")', 'active progress');
  await app.screenshot('manager-active');
  assert.ok((await app.evaluate('window.desktop.queueCommand({action:"pause"})')).ok);
  const mp4 = await ready(app, 'window.desktop.queueState().then(r => r.value.rows.find(x => x.format === "mp4" && ["done","failed"].includes(x.status)))', 'MP4 completion', 110000);
  assert.equal(mp4.status, 'done', JSON.stringify(mp4));
  const mp4Streams = probe(mp4.item.path);
  if (height === '1080') assert.ok(mp4Streams.some(stream => stream.height === 1080));
  assert.ok(mp4Streams.some(stream => stream.codec_type === 'video'));
  if (redesigned) assert.equal(mp4.media?.output?.height, mp4Streams.find(stream => stream.codec_type === 'video').height);
  const phases = await app.evaluate('window.transitions');
  log({ test: 'mp4', streams: mp4Streams, preparationMs: Math.round((phases.find(phase => phase.phase === 'receiving')?.at ?? began) - began), events: phases.length,
    seconds: +(phases.at(-1).at - began).toFixed(0) / 1000 });
  if (redesigned) {
    await app.evaluate('document.querySelector(".rail-toggle").click(); true');
    await ready(app, 'Boolean(document.querySelector(".shell.compact-rail"))', 'collapsed sidebar before restart');
  }
  await app.stop(true);
  app = await launch(candidate, profile);
  if (redesigned) {
    assert.ok(await app.evaluate('Boolean(document.querySelector(".shell.compact-rail"))'), 'sidebar preference restored');
    await app.evaluate('document.querySelector(".rail-toggle").click(); true');
  }
  const restored = await app.evaluate('window.desktop.queueState()');
  assert.equal(restored.value.enabled, false);
  assert.deepEqual(restored.value.rows.map(row => row.status), ['done', 'waiting']);
  await pause(650);
  assert.deepEqual((await app.evaluate('window.desktop.queueState()')).value.rows.map(row => row.status), ['done', 'waiting']);
  assert.ok((await app.evaluate('window.desktop.queueCommand({action:"resume"})')).ok);
  const mp3 = await ready(app, 'window.desktop.queueState().then(r => r.value.rows.find(x => x.format === "mp3" && ["done","failed"].includes(x.status)))', 'MP3 completion', 110000);
  assert.equal(mp3.status, 'done', JSON.stringify(mp3));
  const mp3Streams = probe(mp3.item.path);
  assert.equal(Number(mp3Streams[0]?.bit_rate), 192000);
  log({ test: 'mp3', streams: mp3Streams, restoredPaused: true });
  await app.evaluate('[...document.querySelectorAll("nav button")].find(button => button.title === "설정").click(); true');
  await ready(app, 'Boolean(document.querySelector(".update-toggle"))', 'settings');
  await app.evaluate('[...document.querySelectorAll("main .pills button")].find(button => button.textContent === "라이트").click(); true');
  await ready(app, 'document.documentElement.dataset.theme === "light"', 'light theme');
  await app.evaluate('[...document.querySelectorAll("nav button")][0].click(); true');
  await ready(app, 'document.querySelectorAll(".queue-item").length === 2', 'light theme manager');
  await app.screenshot('manager-light');
  await app.evaluate('[...document.querySelectorAll("nav button")].find(button => button.title === "설정").click(); true');
  await ready(app, 'Boolean(document.querySelector(".update-toggle"))', 'theme settings');
  await app.evaluate('[...document.querySelectorAll("main .pills button")].find(button => button.textContent === "다크").click(); true');
  await ready(app, 'document.documentElement.dataset.theme === "dark"', 'dark theme');
  await app.evaluate('[...document.querySelectorAll("nav button")][0].click(); true');
  await ready(app, 'document.documentElement.dataset.theme === "dark" && document.querySelectorAll(".queue-item").length === 2', 'dark theme manager');
  await app.screenshot('manager-dark');
  await app.dimensions({ width: 650, height: 680, deviceScaleFactor: 1, mobile: false });
  assert.equal(await app.evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
  if (redesigned) {
    assert.equal(await app.evaluate('document.querySelector("main").scrollWidth <= document.querySelector("main").clientWidth'), true);
    await app.evaluate('document.querySelector(".rail-toggle").click(); true');
    await ready(app, 'Boolean(document.querySelector(".shell.compact-rail"))', 'compact sidebar in narrow window');
  }
  await app.screenshot('manager-narrow');
  await app.evaluate('[...document.querySelectorAll("nav button")].find(button => button.title === "설정").click(); true');
  for (const [label, value] of [['라이트', 'light'], ['시스템', 'system']]) {
    await app.evaluate('[...document.querySelectorAll("main .pills button")].find(button => button.textContent === ' + JSON.stringify(label) + ').click(); true');
    await ready(app, 'document.documentElement.dataset.theme === ' + JSON.stringify(value), value + ' theme');
  }
  assert.ok((await app.evaluate('window.desktop.queueCommand({action:"remove",id:' + JSON.stringify(mp4.id) + '})')).ok);
  assert.ok((await readdir(dirname(mp4.item.path))).includes(mp4.item.name));
  log({ test: 'ui', screenshots: true, removalPreservedFile: true });
} finally {
  await app?.stop().catch(() => {});
  await rm(root, { recursive: true, force: true, retryDelay: 200, maxRetries: 8 });
}
