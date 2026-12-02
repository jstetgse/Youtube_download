import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const fixture = await mkdtemp(join(root, 'build', 'handoff-test-'));
const profile = join(fixture, 'profile');
const marker = join(fixture, 'events.txt');
let child;
let socket;
try {
  await mkdir(profile);
  await writeFile(join(fixture, 'package.json'), JSON.stringify({ name: 'media-update-handoff-test', main: 'main.cjs' }));
  await cp(join(root, 'dist'), join(fixture, 'dist'), { recursive: true });
  await cp(join(root, 'build', 'preload.cjs'), join(fixture, 'preload.cjs'));
  await build({
    entryPoints: [join(root, 'src', 'main.ts')], outfile: join(fixture, 'main.cjs'),
    bundle: true, platform: 'node', format: 'cjs', external: ['electron'],
    plugins: [{
      name: 'handoff-fixture',
      setup(plugin) {
        plugin.onResolve({ filter: /^\.\/updater$/ }, () => ({ path: 'updater', namespace: 'handoff-test' }));
        plugin.onLoad({ filter: /.*/, namespace: 'handoff-test' }, () => ({ contents: `
          import { appendFileSync } from 'node:fs';
          export class Updater {
            state = { theme: 'light', versions: {}, busy: false, canSkip: false, message: '' };
            constructor(_bin, _settings, changed) { this.changed = changed; }
            snapshot() { return this.state; }
            cleanStaging() {}
            check() {
              this.state.offer = { version: '9.0.0', notes: '', bytes: 1, mode: 'installed' };
              this.changed(this.state);
            }
            skip() { appendFileSync(process.env.MEDIA_TEST_HANDOFF, 'cancelled\\n'); }
            async apply(_owner, beforeHandoff, exitForInstaller) {
              this.state.busy = true;
              this.changed(this.state);
              await beforeHandoff();
              appendFileSync(process.env.MEDIA_TEST_HANDOFF, 'installer ready\\n');
              exitForInstaller();
            }
          }` }));
      },
    }],
  });
  const electron = process.argv[2] ?? createRequire(import.meta.url)('electron');
  child = spawn(electron,
    [fixture, '--user-data-dir=' + profile, '--remote-debugging-port=0'],
    { stdio: 'ignore', env: { ...process.env, MEDIA_TEST_HANDOFF: marker } });
  const closed = once(child, 'exit');
  let target;
  const deadline = Date.now() + 12_000;
  while (!target && Date.now() < deadline && child.exitCode === null) {
    const port = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '')).split('\n')[0];
    if (port) {
      const targets = await fetch('http://127.0.0.1:' + port + '/json/list', { signal: AbortSignal.timeout(1000) })
        .then(response => response.json()).catch(() => []);
      target = targets.find(({ url }) => url === 'mediaapp://ui/?splash');
    }
    if (!target) await pause(40);
  }
  assert.ok(target, 'The real Electron splash did not open.');
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await once(socket, 'open', { signal: AbortSignal.timeout(3000) });
  // A DevTools page target can appear before React and the preload finish loading.
  let clicked = false;
  for (let id = 1; id <= 40 && !clicked; id++) {
    const reply = once(socket, 'message', { signal: AbortSignal.timeout(1500) });
    socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: {
      expression: '(() => { const button = document.querySelector(".update-offer button.prime"); if (!button) return false; setTimeout(() => button.click(), 50); return true; })()',
      returnByValue: true,
    } }));
    const [message] = await reply;
    clicked = JSON.parse(message.data).result?.result?.value === true;
    if (!clicked) await pause(50);
  }
  assert.ok(clicked, 'The splash never rendered the update offer.');
  const result = await Promise.race([closed, pause(7000, null, { ref: false })]);
  const events = await readFile(marker, 'utf8').catch(() => '(no updater events)');
  assert.deepEqual(result, [0, null], 'The splash held the app open after the updater handed off. ' + events);
  assert.equal(events, 'installer ready\n');
  console.log('The actual Electron splash exits cleanly after installer handoff, without requesting cancellation.');
} finally {
  socket?.close();
  if (child?.exitCode === null) {
    const closed = once(child, 'exit');
    child.kill();
    await closed;
  }
  await rm(fixture, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }).catch(() => {});
}
