import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { once } from 'node:events';

const [executable, output, theme] = process.argv.slice(2);
if (!executable || !output) throw new Error('Provide a packaged application and a screenshot directory.');
if (theme && !['light', 'dark', 'system'].includes(theme)) throw new Error('Unknown theme.');
const out = resolve(output);
await mkdir(out, { recursive: true });
const profile = await mkdtemp(join(out, 'test-profile-'));
const state = JSON.stringify({ settings: { folder: out, theme: theme ?? 'light', checkAppUpdates: true, autoUpdateYt: true }, history: [] });
await writeFile(join(profile, 'settings.json'), state);
const start = performance.now();
const child = spawn(resolve(executable), ['--user-data-dir=' + profile, '--remote-debugging-port=0'],
  { env: { ...process.env, ELECTRON_ENABLE_LOGGING: '1' }, stdio: ['ignore', 'ignore', 'pipe'] });
let debugPort;
let log = '';
child.stderr.setEncoding('utf8').on('data', chunk => {
  log = (log + chunk).slice(-6000);
  debugPort ||= log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1];
});

async function command(url, request, params = {}) {
  const connection = new WebSocket(url);
  try {
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('DevTools command timed out')), 2000);
      connection.addEventListener('open', () => connection.send(JSON.stringify({ id: 1, method: request, params })), { once: true });
      connection.addEventListener('error', () => { clearTimeout(timer); reject(new Error('DevTools connection closed')); }, { once: true });
      connection.addEventListener('message', event => {
        const message = JSON.parse(event.data);
        if (message.id !== 1) return;
        clearTimeout(timer);
        if (message.error) reject(new Error(message.error.message));
        else resolve(message.result);
      });
    });
  } finally { connection.close(); }
}

let splashTime;
let mainTime;
let captured = false;
let mainTarget;
async function palette(target) {
  const { result } = await command(target.webSocketDebuggerUrl, 'Runtime.evaluate', { expression: `({
    theme: document.documentElement.dataset.theme,
    prefersDark: matchMedia('(prefers-color-scheme: dark)').matches,
    background: getComputedStyle(document.body).backgroundColor,
    accent: getComputedStyle(document.querySelector('.prime') ?? document.querySelector('.splash-indeterminate span')).backgroundColor
  })`, returnByValue: true });
  return result.value;
}

function verifyPalette(values, selected) {
  const dark = selected === 'dark' || selected === 'system' && values.prefersDark;
  assert.equal(values.theme, selected);
  assert.equal(values.background, dark ? 'rgb(20, 24, 43)' : 'rgb(243, 245, 252)');
  assert.equal(values.accent, dark ? 'rgb(170, 184, 255)' : 'rgb(57, 74, 165)');
}

try {
  while (performance.now() - start < 25_000 && child.exitCode === null) {
    if (!debugPort) debugPort = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '')).split('\n')[0];
    if (!debugPort) { await pause(35); continue; }
    const targets = await fetch('http://127.0.0.1:' + debugPort + '/json/list', { signal: AbortSignal.timeout(1500) })
      .then(response => response.json()).catch(() => []);
    for (const target of targets) {
      if (target.url === 'mediaapp://ui/?splash' && !captured) {
        try {
          const { result } = await command(target.webSocketDebuggerUrl, 'Runtime.evaluate', { expression: 'document.querySelector(".splash-status")?.innerText', returnByValue: true });
          if (!result.value?.includes('확인하고 있습니다')) continue;
          if (theme) verifyPalette(await palette(target), theme);
          splashTime = performance.now() - start;
          const { data } = await command(target.webSocketDebuggerUrl, 'Page.captureScreenshot', { format: 'png' });
          await writeFile(join(out, 'startup.png'), Buffer.from(data, 'base64'));
          captured = true;
        } catch {}
      }
      if (target.url === 'mediaapp://ui/' && !mainTime) {
        try {
          const { result } = await command(target.webSocketDebuggerUrl, 'Runtime.evaluate', {
            expression: 'Boolean(document.querySelector(".sidebar nav [aria-current=page]"))', returnByValue: true,
          });
          if (result.value) {
            mainTarget = target;
            mainTime = performance.now() - start;
          }
        } catch {}
      }
    }
    if (mainTime) break;
    await pause(35);
  }
  assert.ok(mainTime, 'The main window did not render. ' + log);
  assert.ok(captured, 'The splash ended before it could be captured.');
  assert.equal(await readFile(join(profile, 'settings.json'), 'utf8'), state);
  if (theme) {
    await pause(150);
    verifyPalette(await palette(mainTarget), theme);
    const { data } = await command(mainTarget.webSocketDebuggerUrl, 'Page.captureScreenshot', { format: 'png' });
    await writeFile(join(out, 'main.png'), Buffer.from(data, 'base64'));
    const next = theme === 'dark' ? 'light' : 'dark';
    const { result } = await command(mainTarget.webSocketDebuggerUrl, 'Runtime.evaluate', {
      expression: `(async () => {
        const button = [...document.querySelectorAll('nav button')].find(item => item.textContent.includes('설정'));
        if (!button) return false;
        button.click();
        const label = '${next}' === 'dark' ? '다크' : '라이트';
        for (let i = 0; i < 30; i++) {
          const toggle = [...document.querySelectorAll('button[aria-pressed]')].find(item => item.textContent === label);
          if (toggle) { toggle.click(); return true; }
          await new Promise(resolve => setTimeout(resolve, 30));
        }
        return false;
      })()`,
      awaitPromise: true, returnByValue: true,
    });
    assert.equal(result.value, true);
    // Wait for the renderer to acknowledge the save before opening settings.json.
    for (let i = 0; i < 30; i++) {
      const { result: current } = await command(mainTarget.webSocketDebuggerUrl, 'Runtime.evaluate', {
        expression: 'document.documentElement.dataset.theme', returnByValue: true,
      });
      if (current.value === next) break;
      await pause(50);
    }
    const savedTheme = JSON.parse(await readFile(join(profile, 'settings.json'), 'utf8')).settings.theme;
    if (savedTheme !== next) {
      const { result: detail } = await command(mainTarget.webSocketDebuggerUrl, 'Runtime.evaluate', {
        expression: '({error:document.querySelector(".error")?.innerText, detail:document.querySelector(".error pre")?.textContent, theme:document.documentElement.dataset.theme})', returnByValue: true,
      });
      assert.fail('Theme preference was not saved: ' + JSON.stringify(detail.value));
    }
    await pause(150);
    const { result: background } = await command(mainTarget.webSocketDebuggerUrl, 'Runtime.evaluate', {
      expression: 'getComputedStyle(document.body).backgroundColor', returnByValue: true,
    });
    assert.equal(background.value, next === 'dark' ? 'rgb(20, 24, 43)' : 'rgb(243, 245, 252)');
    console.log('Verified ' + theme + ' palette on the splash and main window, and saved theme preference.');
  }
  console.log('Splash rendered in ' + Math.round(splashTime) + ' ms. Main rendered in ' + Math.round(mainTime) + ' ms.');
} finally {
  if (debugPort) {
    const browser = await fetch('http://127.0.0.1:' + debugPort + '/json/version', { signal: AbortSignal.timeout(1000) })
      .then(response => response.json()).catch(() => null);
    if (browser?.webSocketDebuggerUrl) await command(browser.webSocketDebuggerUrl, 'Browser.close').catch(() => {});
  }
  if (child.exitCode === null) {
    const closed = once(child, 'exit');
    const killer = spawn('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' });
    await Promise.race([once(killer, 'exit'), closed]).catch(() => {});
  }
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}
