import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

const [exe, evidence, tools] = process.argv.slice(2).map(path => resolve(path));
assert.ok(exe && evidence && tools, 'Give the unpacked executable, evidence folder and bundled tools folder.');
await mkdir(evidence, { recursive: true });
const profile = await mkdtemp(join(evidence, 'profile-'));
const output = join(evidence, 'samples');
await mkdir(output, { recursive: true });
await writeFile(join(profile, 'settings.json'), JSON.stringify({
  settings: { folder: output, theme: 'dark', checkAppUpdates: false, autoUpdateYt: false }, history: [],
}));
const child = spawn(exe, ['--user-data-dir=' + profile, '--remote-debugging-port=0'], { stdio: 'ignore' });
const audioUrl = 'https://music.youtube.com/watch?v=Z0fL8G5OnC8';
const videoUrl = 'https://www.youtube.com/watch?v=4NRXx6U8ABQ';

async function until(read, description, ms = 45000) {
  const deadline = performance.now() + ms;
  while (performance.now() < deadline) {
    const result = await read();
    if (result) return result;
    await pause(75);
  }
  throw new Error('Timed out: ' + description);
}

async function connect(url) {
  const socket = new WebSocket(url);
  let id = 0;
  await once(socket, 'open', { signal: AbortSignal.timeout(4000) });
  return { socket, call(method, params = {}) {
    const current = ++id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { socket.removeEventListener('message', receive); reject(new Error('Timed out: ' + method)); }, 45000);
      function receive(event) {
        const reply = JSON.parse(event.data);
        if (reply.id !== current) return;
        socket.removeEventListener('message', receive);
        clearTimeout(timer);
        if (reply.error) reject(new Error(reply.error.message)); else resolve(reply.result);
      }
      socket.addEventListener('message', receive);
      socket.send(JSON.stringify({ id: current, method, params }));
    });
  } };
}

let cdp;
try {
  const port = await until(async () => (await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '')).split('\n')[0], 'debug port');
  const origin = 'http://127.0.0.1:' + port;
  const target = await until(async () => (await fetch(origin + '/json/list').then(res => res.json()).catch(() => []))
    .find(page => page.url === 'mediaapp://ui/'), 'main app');
  cdp = await connect(target.webSocketDebuggerUrl);
  async function evaluate(expression) {
    const response = await cdp.call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description ?? expression);
    return response.result.value;
  }
  await until(() => evaluate('!!document.querySelector(".entry-options") && !!window.desktop'), 'download manager');
  const preference = await evaluate('(async () => {const s=(await desktop.state()).value.settings; return {enabled:s.musicTagging===true, unconfirmed:(await desktop.musicPreference({enabled:true,consent:false})).ok};})()');
  assert.deepEqual(preference, { enabled: false, unconfirmed: false });
  await evaluate(`(() => {
    const input = document.querySelector('#url');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(audioUrl)});
    input.dispatchEvent(new Event('input',{bubbles:true}));
  })()`);
  await until(() => evaluate('!document.querySelector(".link-controls .prime").disabled'), 'analysis button');
  await evaluate('document.querySelector(".link-controls .prime").click()');
  await until(() => evaluate('document.querySelector(".video strong")?.textContent'), 'actual audio analyzed');
  await evaluate(`(() => {
    const [format, quality] = document.querySelectorAll('.entry-options select');
    format.value='mp3'; format.dispatchEvent(new Event('change',{bubbles:true}));
    queueMicrotask(() => { quality.value='320';quality.dispatchEvent(new Event('change',{bubbles:true})); });
  })()`);
  await until(() => evaluate('document.querySelector(".music-toggle input") !== null'), 'MP3 toggle');
  await evaluate('document.querySelector(".music-toggle input").click()');
  await until(() => evaluate('!!document.querySelector(".music-consent button.prime")'), 'consent panel');
  const began = performance.now();
  await evaluate('document.querySelector(".music-consent button.prime").click()');
  const status = await until(() => evaluate(`(() => {
    const text = document.querySelector('.music-heading [role=status]')?.textContent;
    return text?.includes('검색 중') ? '' : text;
  })()`), 'MusicBrainz result');
  const firstLookupMs = Math.round(performance.now() - began);
  const editions = await evaluate(`[...document.querySelectorAll('.music-editor select option')].map(o=>({id:o.value,label:o.textContent})).filter(o=>o.id)`);
  const choose = editions.find(item => /^After Hours · 2020/.test(item.label)) ?? editions.find(item => /^After Hours/.test(item.label));
  let editionMs;
  if (choose) {
    const start = performance.now();
    await evaluate(`(() => {const select=document.querySelector('.music-editor select');select.value=${JSON.stringify(choose.id)};select.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await until(() => evaluate('!document.querySelector(".music-heading [role=status]").textContent.includes("검색 중")'), 'album selection');
    editionMs = Math.round(performance.now() - start);
  }
  const metadata = await evaluate(`(() => ({
    status:document.querySelector('.music-heading [role=status]').textContent,
    fields:Object.fromEntries([...document.querySelectorAll('.music-fields input')].map(i=>[i.parentElement.firstChild.textContent,i.value])),
    cover:document.querySelector('.music-artwork img')?.src, coverWidth:document.querySelector('.music-artwork img')?.naturalWidth
  }))()`);
  if (metadata.cover) metadata.coverWidth = await until(() => evaluate('document.querySelector(".music-artwork img")?.naturalWidth'), 'downloaded cover');
  await cdp.call('Emulation.setDeviceMetricsOverride', { width: 1120, height: 1600, deviceScaleFactor: 1, mobile: false });
  const clip = await evaluate(`(() => {
    const rect = document.querySelector('.music-editor').getBoundingClientRect();
    const start = document.querySelector('.download-entry > .music-toggle').getBoundingClientRect().top;
    const end = document.querySelector('.entry-actions').getBoundingClientRect().bottom;
    return {x:rect.left+scrollX-8,y:start+scrollY-8,width:rect.width+16,height:end-start+16,scale:1};
  })()`);
  const screenshot = await cdp.call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip });
  await writeFile(join(evidence, 'music-information.png'), Buffer.from(screenshot.data, 'base64'));
  console.log(JSON.stringify({ status, firstLookupMs, editionMs, editionCount: editions.length, chosen: choose, metadata }));

  const timed = async (label, submit) => {
    const start = performance.now();
    await submit();
    const row = await until(() => evaluate(`(async()=>{const row=(await desktop.queueState()).value.rows.find(row=>row.item?.name.startsWith(${JSON.stringify(label)})); return row?.status==='done' ? row : undefined;})()`), label, 80000);
    return { row, elapsedMs: Math.round(performance.now() - start) };
  };
  const queue = (url, options) => evaluate(`(async()=>{ const result=await desktop.queueAdd(${JSON.stringify({ links: url, options, start: true })}); if (!result.ok || !result.value.added) throw Error(JSON.stringify(result)); })()`);
  const base = { format: 'mp3', quality: '320' };
  await evaluate(`(() => {
    const quality=document.querySelectorAll('.entry-options select')[1];
    quality.value='320';quality.dispatchEvent(new Event('change',{bubbles:true}));
    document.querySelector('.entry-advanced').open=true;
    const name=document.querySelector('#name');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(name,'Tagged actual track');
    name.dispatchEvent(new Event('input',{bubbles:true}));
  })()`);
  const tagged = await timed('Tagged actual track', () => evaluate('document.querySelector(".entry-actions .prime").click()'));
  const untagged = await timed('Baseline audio', () => queue(audioUrl, { ...base, name: 'Baseline audio' }));
  const rejected = await evaluate(`(async()=>{ const a=await desktop.inspect(${JSON.stringify(videoUrl)});const start=performance.now();const lookup=await desktop.musicPreview({url:${JSON.stringify(videoUrl)}});return {analysis:a,lookup,elapsedMs:Math.round(performance.now()-start)};})()`);
  const ffmpeg = join(tools, 'ffmpeg.exe');
  const ffprobe = join(tools, 'ffprobe.exe');
  const hash = path => execFileSync(ffmpeg, ['-v', 'error', '-i', path, '-map', '0:a:0', '-c', 'copy', '-f', 'streamhash', '-'], { encoding: 'utf8' }).trim();
  const streamHashes = { tagged: hash(tagged.row.item.path), baseline: hash(untagged.row.item.path) };
  const probe = JSON.parse(execFileSync(ffprobe, ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', tagged.row.item.path], { encoding: 'utf8' }));
  await writeFile(join(evidence, 'actual-track-probe.json'), JSON.stringify(probe, null, 2));
  await writeFile(join(evidence, 'live-results.json'), JSON.stringify({ audioUrl, videoUrl, status, firstLookupMs, editionMs,
    editions, chosen: choose, metadata, tagged, untagged, rejected, streamHashes }, null, 2));
  assert.equal(streamHashes.tagged, streamHashes.baseline, 'Tagged and baseline MP3 audio stream hashes differ');
  assert.ok(tagged.row.item.music?.cover && probe.streams.some(stream => stream.disposition.attached_pic === 1), 'Real album cover was not embedded');
  assert.ok(['unmatched', 'unavailable'].includes(rejected.lookup.value.status), 'Video cut must not use the studio recording metadata');
  assert.equal(rejected.lookup.value.draft.cover, undefined);
  assert.equal(rejected.lookup.value.draft.tags.album, undefined);
  console.log(JSON.stringify({ taggedMs: tagged.elapsedMs, untaggedMs: untagged.elapsedMs, audioHash: streamHashes.tagged, rejected: rejected.lookup.value.status }));
} finally {
  cdp?.socket.close();
  if (child.exitCode === null && child.pid) {
    const closed = once(child, 'exit');
    child.kill();
    await closed;
  }
}
