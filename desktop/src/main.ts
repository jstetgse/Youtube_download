import { app, BrowserWindow, clipboard, dialog, ipcMain, nativeImage, nativeTheme, Notification, protocol, shell, net } from 'electron';
import type { IpcMainInvokeEvent } from 'electron';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, extname, isAbsolute, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { canonical, compareVersions, Failure, inspect, localFile } from './tools';
import { AnalysisCache } from './analysis-cache';
import { cleanWorkDirectories, ensureWorkDirectory } from './local-work';
import { bundledYtVersion, cachedYtFile, cachedYtVersions } from './yt-binary';
import { freeSpace, publish, qualities, render, type Binaries } from './media';
import { Updater } from './updater';
import { DownloadQueue, queueMedia, type QueueEntry } from './queue';
import { imageKey, mbid, musicCover, musicOptions, savedMusic } from './music';
import { MusicJobs, savePortrait } from './music-jobs';
import { embeddedCover } from './music-tags';
import type { Job, JobInput, QueueAdd, QueueProgress, QueueRow, RecordItem, Reply, Settings, UpdateState } from './types';

const id = 'com.mediadownloader.desktop';
app.setAppUserModelId(id);
protocol.registerSchemesAsPrivileged([{ scheme: 'mediaapp', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
const hasLock = app.requestSingleInstanceLock();
let win: BrowserWindow | undefined;
let splash: BrowserWindow | undefined;
let updater: Updater;
let mainStarting = false;
let installerHandoff = false;
let settings: Settings;
let history: RecordItem[] = [];
let workRoot: string;
let statePath: string;
let toolsDir: string;
let bin: Binaries;
let pending: Promise<void> = Promise.resolve();
let active: { stop: AbortController; done: Promise<void>; queueId?: string } | undefined;
let queue: DownloadQueue;
let musicJobs: MusicJobs;
let queueProgress: QueueProgress | undefined;
let queueStarting: Promise<void> | undefined;
let confirmingClose = false;
let probing: AbortController | undefined;
let probeDone: Promise<unknown> | undefined;
let updating = false;
let closing = false;
let selectedFile: string | undefined;
const analysisCache = new AnalysisCache((url, signal) => inspect(url, bin.yt, bin.deno, signal));
const cachedVideo = (videoId: string) => analysisCache.peek(videoId, bin.ytVersion);
let windowIcon: Electron.NativeImage | undefined;

function applyWindowsIdentity(window: BrowserWindow) {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  const portable = process.env.PORTABLE_EXECUTABLE_FILE;
  const target = portable && isAbsolute(portable) && extname(portable).toLowerCase() === '.exe' && existsSync(portable)
    ? portable : process.execPath;
  window.setAppDetails({
    appId: id, appIconPath: target, appIconIndex: 0,
    relaunchCommand: '"' + target + '"', relaunchDisplayName: 'Media Downloader',
  });
}

function windowBackground() {
  return nativeTheme.shouldUseDarkColors ? '#14182b' : '#f3f5fc';
}

function applyWindowTheme() {
  for (const window of [splash, win]) {
    if (window && !window.isDestroyed()) window.setBackgroundColor(windowBackground());
  }
}

function text(input: unknown, size = 4096): string {
  if (typeof input !== 'string' || input.length > size) throw new Failure('입력값을 확인하세요.');
  return input;
}

function persist() {
  const data = JSON.stringify({ settings, history }, null, 2);
  const save = pending.catch(() => {}).then(async () => {
    await writeFile(statePath + '.partial', data, 'utf8');
    await rename(statePath + '.partial', statePath);
  });
  pending = save;
  return save;
}

function handle<T>(name: string, execute: (input: unknown) => T | Promise<T>, allowSplash = false) {
  ipcMain.handle(name, async (event: IpcMainInvokeEvent, input: unknown): Promise<Reply<T>> => {
    const frame = event.senderFrame;
    const owner = [win, allowSplash ? splash : undefined].find(window => window?.webContents === event.sender);
    if (!owner || frame !== owner.webContents.mainFrame || !frame.url.startsWith('mediaapp://ui/')) {
      return { ok: false, error: '요청 권한이 없습니다.' };
    }
    try { return { ok: true, value: await execute(input) }; }
    catch (error) {
      return error instanceof Failure ? { ok: false, error: error.message, detail: error.detail }
        : { ok: false, error: '작업을 처리하지 못했습니다.', detail: (error as NodeJS.ErrnoException)?.code ?? '입력 또는 도구 실행 오류' };
    }
  });
}

function assertIdle() {
  if (active || queueStarting || probing || updating || closing) throw new Failure('다른 작업이 진행 중입니다.');
}

async function recordSaved(item: RecordItem) {
  if (!history.some(other => item.id === other.id)) history = [item, ...history].slice(0, 200);
  await persist();
}

function send(channel: string, payload: unknown) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function pumpQueue() {
  if (queueStarting || active || probing || updating || closing) return;
  queueStarting = queue.next(() => !active && !probing && !updating && !closing).then(async row => {
    if (!row) return;
    if (closing || updating || !queue.snapshot().enabled) {
      await queue.finish(row.id, { status: 'waiting' }, recordSaved);
      return;
    }
    runJob({ ...row.options, source: 'youtube', input: 'https://www.youtube.com/watch?v=' + row.videoId }, row.folder, row);
  }).catch(() => {
    queue.stopWithError();
  }).finally(() => { queueStarting = undefined; });
}

async function start(value: unknown) {
  assertIdle();
  if (!value || typeof value !== 'object') throw new Failure('변환 입력을 확인하세요.');
  const { source, input, name, format, quality, mode, gpu, music } = value as JobInput;
  if ((source !== 'file' && source !== 'youtube') || (format !== 'mp4' && format !== 'mp3') ||
      !qualities[format].includes(quality) || (format === 'mp4' && (source === 'file' ? quality === 'best' : quality === 'original'))) {
    throw new Failure('지원되는 형식과 품질을 선택하세요.');
  }
  if ((mode !== undefined && mode !== 'original' && mode !== 'compatible') ||
      (gpu !== undefined && typeof gpu !== 'boolean')) throw new Failure('MP4 처리 방식을 확인하세요.');
  text(input);
  text(name, 180);
  if (source === 'youtube') {
    if (music !== undefined && (!settings.musicTagging || format !== 'mp3' || !musicOptions(music))) throw new Failure('음악 정보 설정을 확인하세요.');
    const added = await queue.add({ links: input, options: { name, format, quality, mode, gpu, music }, start: true }, settings.folder, cachedVideo);
    if (!added.added) throw new Failure(added.issues[0]?.error ?? '다운로드를 등록할 수 없습니다.');
    pumpQueue();
    return;
  }
  if (input !== selectedFile) throw new Failure('파일 선택 창 또는 드래그 앤 드롭으로 파일을 선택하세요.');
  runJob({ source, input, name, format, quality, mode, gpu }, settings.folder);
}

function runJob(options: JobInput, folder: string, queued?: QueueEntry) {
  const { source, input, name, format } = options;
  const stop = new AbortController();
  const work = join(workRoot, randomUUID());
  const started = Date.now();
  const binaries = { ...bin };
  let state: Job = { phase: 'preparing', progress: null, elapsed: 0, eta: null, speed: '' };
  let lastSent = 0;
  let title = '';
  let media = queued?.media;
  let music: ReturnType<MusicJobs['begin']> | undefined;
  let musicVideo: { path: string; duration: number } | undefined;
  let outcome: Pick<QueueRow, 'status' | 'item' | 'error' | 'detail'> | undefined;
  const report = (update: Partial<Job>) => {
    const now = Date.now();
    const transition = update.phase !== undefined && update.phase !== state.phase;
    state = { ...state, ...update, elapsed: (now - started) / 1000 };
    if (queued) queueProgress = { id: queued.id, job: state, title: title || undefined, media };
    if (!transition && !update.notice && now - lastSent < 250) return;
    lastSent = now;
    if (queued) send('queue-progress', queueProgress);
    else send('job', state);
  };
  const done = (async () => {
    let checking = false;
    const ticker = setInterval(() => {
      report({});
      if (checking || stop.signal.aborted) return;
      checking = true;
      void Promise.all([freeSpace(workRoot), freeSpace(folder)]).catch(() => stop.abort(new Failure('저장 공간을 확인하세요.')))
        .finally(() => { checking = false; });
    }, 1000);
    try {
      report({});
      if (source === 'file') await localFile(input);
      await Promise.all([freeSpace(workRoot), freeSpace(folder)]);
      await mkdir(work);
      let result = await render(options, binaries, work, report, stop.signal, {
        analysis: (url, signal, refresh) => analysisCache.get(url, binaries.ytVersion, signal, refresh),
        outputFolder: folder,
        onVideo: video => { title = video.title; media = queueMedia(video); },
        onMusic: options.music ? analysis => { music = musicJobs.begin(analysis, options.music!, stop.signal); } : undefined,
        onMusicVideo: options.music ? (path, duration) => { musicVideo = { path, duration }; } : undefined,
        onOutput: output => { if (media) media = queueMedia({ ...media, output }); },
      });
      let finishedMusic: Awaited<ReturnType<MusicJobs['finish']>> | undefined;
      if (music) {
        report({ phase: 'tagging', progress: null, eta: null, speed: '' });
        finishedMusic = await musicJobs.finish(result, work, binaries.ffmpeg, music, stop.signal, musicVideo);
        result = finishedMusic.path;
        if (media) media = { ...media, music: finishedMusic.summary };
      }
      report({ phase: 'saving', progress: null, eta: null, speed: '' });
      let item: RecordItem;
      let note: string | undefined;
      if (queued) ({ item, note } = await queue.publish(queued, result, title, stop.signal, recordSaved, media));
      else {
        const saved = await publish(result, folder, name || basename(input, extname(input)), format, stop.signal);
        item = { ...saved, format, id: randomUUID(), at: new Date().toISOString() };
        note = await recordSaved(item).then(() => undefined, () => '파일을 저장했지만 작업 기록을 기록할 수 없습니다.');
      }
      if (options.music?.portrait) {
        const portrait = await Promise.race([finishedMusic?.portraitTask, delay(1500, undefined, { ref: false })]);
        const saved = portrait && !stop.signal.aborted && await savePortrait(item.path, portrait).then(() => true, () => false);
        if (!saved) note = [note, '라이선스를 확인한 아티스트 사진을 별도로 저장하지 못했습니다.'].filter(Boolean).join(' ');
      }
      outcome = { status: 'done', item, error: note };
      report({ phase: 'done', progress: 100, eta: 0, item, error: note, notice: finishedMusic?.summary.notice });
      try {
        if (Notification.isSupported()) new Notification({ title: 'Media Downloader · 저장 완료', body: item.name,
          icon: windowIcon }).show();
      } catch { /* A toast failure cannot change the already-saved result. */ }
    } catch (error) {
      const problem = stop.signal.aborted ? stop.signal.reason : error;
      const cancelled = stop.signal.aborted && (!problem || problem?.name === 'AbortError');
      outcome = { status: cancelled ? (closing ? 'interrupted' : 'cancelled') : 'failed',
        error: problem instanceof Failure ? problem.message : stop.signal.aborted ? '작업을 취소했습니다.' : '미디어 작업을 완료하지 못했습니다.',
        detail: problem instanceof Failure ? problem.detail : (problem as NodeJS.ErrnoException)?.code };
      report({ phase: cancelled ? 'cancelled' : 'failed', progress: null, eta: null, speed: '', error: outcome.error, detail: outcome.detail });
    } finally {
      music?.stop.abort();
      clearInterval(ticker);
      const cleaned = await rm(work, { recursive: true, force: true, maxRetries: 3 }).then(() => true, () => false);
      if (!cleaned && queued) queue.stopWithError('임시 파일을 정리하지 못해 실행을 멈췄습니다.');
      if (queued && outcome) {
        await queue.finish(queued.id, { ...outcome, title: title || queued.title, media }, recordSaved).catch(() => queue.stopWithError());
        queueProgress = undefined;
      }
    }
  })().finally(() => { active = undefined; pumpQueue(); });
  active = { stop, done, queueId: queued?.id };
}

async function chooseUpdated(signal: AbortSignal) {
  const folder = join(app.getPath('userData'), 'updates');
  const bundledFile = join(toolsDir, 'yt-dlp.exe');
  bin.yt = bundledFile;
  const bundled = await bundledYtVersion(bundledFile, signal).catch(() => undefined);
  bin.ytVersion = bundled;
  for (const version of (await cachedYtVersions(folder)).slice(0, 3)) {
    signal.throwIfAborted();
    if (bundled && compareVersions(version, bundled) <= 0) break;
    const file = await cachedYtFile(folder, version, signal).catch(() => undefined);
    if (file) {
      bin.yt = file;
      bin.ytVersion = version;
      return version;
    }
  }
  return bundled || '실행할 수 없음';
}

async function initialize() {
  const dataDir = app.getPath('userData');
  await mkdir(dataDir, { recursive: true });
  workRoot = join(dataDir, 'media-work');
  await ensureWorkDirectory(workRoot);
  statePath = join(dataDir, 'settings.json');
  settings = { folder: app.getPath('downloads'), theme: 'system', checkAppUpdates: true, autoUpdateYt: true };
  try {
    const saved = JSON.parse(await readFile(statePath, 'utf8'));
    if (typeof saved.settings?.folder === 'string' && (await stat(saved.settings.folder).catch(() => null))?.isDirectory()) {
      settings.folder = saved.settings.folder;
    }
    if (['light', 'dark', 'system'].includes(saved.settings?.theme)) settings.theme = saved.settings.theme;
    if (saved.settings?.sidebar === 'compact' || saved.settings?.sidebar === 'expanded') settings.sidebar = saved.settings.sidebar;
    if (typeof saved.settings?.checkAppUpdates === 'boolean') settings.checkAppUpdates = saved.settings.checkAppUpdates;
    if (typeof saved.settings?.autoUpdateYt === 'boolean') settings.autoUpdateYt = saved.settings.autoUpdateYt;
    if (saved.settings?.musicConsent === true) {
      settings.musicConsent = true;
      settings.musicTagging = saved.settings.musicTagging === true;
    }
    if (Array.isArray(saved.history)) history = saved.history.filter((item: RecordItem) =>
      item && typeof item.id === 'string' && typeof item.name === 'string' && typeof item.path === 'string' &&
      typeof item.at === 'string' && ['mp4','mp3'].includes(item.format)).slice(0, 200);
  } catch {}
  queue = new DownloadQueue(join(dataDir, 'download-queue.json'), value => send('queue', value));
  musicJobs = new MusicJobs(join(dataDir, 'music-covers'),
    'MediaDownloader/' + app.getVersion() + ' (https://github.com/jstetgse/Media-Downloader-Releases/issues)', () => queue.musicCovers());
  await queue.initialize(recordSaved);
  nativeTheme.themeSource = settings.theme;
  toolsDir = app.isPackaged ? join(process.resourcesPath, 'tools') : join(app.getAppPath(), 'tools-bin');
  bin = { yt: join(toolsDir, 'yt-dlp.exe'), ffmpeg: join(toolsDir, 'ffmpeg.exe'),
    ffprobe: join(toolsDir, 'ffprobe.exe'), deno: join(toolsDir, 'deno.exe') };
  updater = new Updater(bin, settings, (state: UpdateState) => {
    for (const window of [splash, win]) if (window && !window.isDestroyed()) window.webContents.send('update-status', state);
  });
  handle('state', () => ({ settings, history }));
  handle('music-preference', async value => {
    const { enabled, consent } = (value ?? {}) as { enabled?: boolean; consent?: boolean };
    if (typeof enabled !== 'boolean' || typeof consent !== 'boolean' || (enabled && !settings.musicConsent && !consent)) {
      throw new Failure('자동 태깅 검색에 동의해 주세요.');
    }
    settings.musicConsent = settings.musicConsent === true || (enabled && consent);
    settings.musicTagging = enabled;
    await persist();
  });
  handle('music-preview', async value => {
    const { url, edition, id } = (value ?? {}) as { url?: string; edition?: string; id?: string };
    const row = id === undefined ? undefined : queue.musicRow(text(id, 64));
    if (id !== undefined ? !row?.options.music : !settings.musicTagging) throw new Failure('음악 정보 자동 추가를 먼저 켜세요.');
    if (edition !== undefined && (typeof edition !== 'string' || !mbid.test(edition))) throw new Failure('앨범 판본을 확인하세요.');
    const target = row ? 'https://www.youtube.com/watch?v=' + row.videoId : canonical(text(url, 2048)).url;
    const { analysis } = await analysisCache.get(target, bin.ytVersion, AbortSignal.timeout(35000));
    return musicJobs.preview(analysis, AbortSignal.timeout(8000), edition);
  });
  handle('music-cover', async () => {
    const result = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: '앨범 커버', extensions: ['png', 'jpg', 'jpeg'] }] });
    if (result.canceled || !result.filePaths[0]) return;
    return musicJobs.art.custom(result.filePaths[0]).catch(() => { throw new Failure('8 MB 이하의 JPEG 또는 PNG 이미지를 선택하세요.'); });
  });
  handle('music-youtube-cover', async value => {
    const { url, id } = (value ?? {}) as { url?: string; id?: string };
    const row = id === undefined ? undefined : queue.musicRow(text(id, 64));
    if (id !== undefined ? !row?.options.music : !settings.musicTagging) throw new Failure('음악 정보 자동 추가를 먼저 켜세요.');
    const target = row ? 'https://www.youtube.com/watch?v=' + row.videoId : canonical(text(url, 2048)).url;
    const signal = AbortSignal.timeout(12000);
    const { analysis } = await analysisCache.get(target, bin.ytVersion, signal);
    return musicJobs.art.youtube(analysis, signal);
  });
  handle('music-crop', async value => {
    const { cover, mode, rect } = (value ?? {}) as Partial<Parameters<import('./types').Desktop['musicCrop']>[0]>;
    const selected = musicCover(cover);
    if (!selected || (mode !== 'original' && mode !== 'auto' && mode !== 'square' && mode !== 'manual')) {
      throw new Failure('이미지 처리 방식을 확인하세요.');
    }
    return musicJobs.art.crop(selected, mode, rect).catch(() => { throw new Failure('커버를 처리할 수 없습니다. 이미지나 크롭 영역을 확인하세요.'); });
  });
  handle('music-cover-pins', value => {
    const { editor, covers } = (value ?? {}) as { editor?: string; covers?: unknown[] };
    if (typeof editor !== 'string' || !mbid.test(editor) || !Array.isArray(covers) || covers.length > 3) throw new Failure('커버 세션을 확인하세요.');
    musicJobs.art.pins(editor, covers.map(musicCover).filter(cover => cover !== undefined));
  });
  handle('music-cache-clear', () => musicJobs.art.clear());
  handle('music-queue-edit', async value => {
    const { id, music } = (value ?? {}) as { id?: string; music: unknown };
    const row = queue.musicRow(text(id, 64));
    if (!row || (!row.options.music && music !== null)) throw new Failure('음악 정보 자동 추가가 켜진 대기 작업만 수정할 수 있습니다.');
    const options = musicOptions(music);
    if (music !== null && !options) throw new Failure('음악 정보 설정을 확인하세요.');
    await queue.editMusic(row.id, options);
  });
  handle('theme', async (value) => {
    if (value !== 'system' && value !== 'light' && value !== 'dark') throw new Failure('테마 옵션을 확인하세요.');
    settings.theme = value;
    nativeTheme.themeSource = value;
    applyWindowTheme();
    await persist();
  });
  handle('sidebar', async (value) => {
    if (value !== 'compact' && value !== 'expanded') throw new Failure('사이드바 표시 옵션을 확인하세요.');
    settings.sidebar = value;
    await persist();
  });
  handle('folder', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'createDirectory'], defaultPath: settings.folder });
    if (canceled) return;
    settings.folder = filePaths[0];
    await persist();
    return filePaths[0];
  });
  handle('file', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win!, { properties: ['openFile'] });
    if (canceled) return;
    const path = await localFile(filePaths[0]);
    selectedFile = path;
    return path;
  });
  handle('drop', async (value) => {
    const path = await localFile(text(value));
    selectedFile = path;
    return path;
  });
  handle('paste', async () => (await clipboard.readText()).trim().slice(0, 2048));
  handle('copy', (value) => clipboard.writeText(text(value, 4000)));
  handle('inspect', async (value) => {
    assertIdle();
    const url = text(value, 2048);
    const stop = new AbortController();
    probing = stop;
    const task = analysisCache.get(url, bin.ytVersion, AbortSignal.any([stop.signal, AbortSignal.timeout(35000)]));
    probeDone = task;
    try { return (await task).analysis.video; }
    catch (error) {
      if (error instanceof Failure) throw error;
      throw new Failure(stop.signal.aborted ? '분석을 취소했습니다.' : '영상 정보를 읽을 수 없습니다.');
    } finally { probing = undefined; probeDone = undefined; pumpQueue(); }
  });
  handle('start', start);
  handle('cancel', async () => {
    probing?.abort();
    if (active && !active.queueId) {
      active.stop.abort();
      await active.done;
    }
  });
  handle('queue-state', () => ({ ...queue.snapshot(), active: queueProgress }));
  handle('queue-add', async (value) => {
    if (closing || installerHandoff) throw new Failure('프로그램이 종료 중입니다.');
    if (updating && (value as QueueAdd)?.start === true) throw new Failure('업데이트가 끝난 뒤 대기열을 시작하세요.');
    const input = value as QueueAdd;
    if (input?.options?.music !== undefined && !settings.musicTagging) throw new Failure('음악 정보 자동 추가를 먼저 켜세요.');
    const result = await queue.add(input, settings.folder, cachedVideo);
    pumpQueue();
    return result;
  });
  handle('queue-command', async (value) => {
    if (!value || typeof value !== 'object' || closing || installerHandoff) throw new Failure('실행할 수 없는 요청입니다.');
    const command = value as { action?: string; id?: unknown };
    const action = command.action;
    if (action === 'pause' || action === 'resume') {
      if (action === 'resume' && updating) throw new Failure('업데이트가 끝난 뒤 대기열을 시작하세요.');
      queue.enable(action === 'resume');
    }
    else if (action === 'up' || action === 'down' || action === 'remove' || action === 'retry') {
      await queue.edit(text(command.id, 64), action, recordSaved);
    } else if (action === 'cancel') {
      if (!active || active.queueId !== text(command.id, 64)) throw new Failure('진행 중인 작업을 찾을 수 없습니다.');
      const job = active;
      job.stop.abort();
      await job.done;
    } else throw new Failure('알 수 없는 요청입니다.');
    pumpQueue();
  });
  handle('reveal', async (value) => {
    const item = history.find((entry) => entry.id === text(value, 64));
    const result = item ?? queue.snapshot().rows.find(row => row.item?.id === value)?.item;
    if (!result || !(await stat(result.path).catch(() => null))?.isFile()) throw new Failure('저장된 파일을 찾을 수 없습니다.');
    shell.showItemInFolder(result.path);
  });
  handle('remove', async (value) => {
    history = history.filter((entry) => entry.id !== text(value, 64));
    await persist();
  });
  handle('update-state', () => updater.snapshot(), true);
  handle('update-preferences', async (value) => {
    const next = value as Partial<Settings> | undefined;
    if (typeof next?.checkAppUpdates !== 'boolean' || typeof next.autoUpdateYt !== 'boolean') {
      throw new Failure('업데이트 설정을 확인하세요.');
    }
    settings.checkAppUpdates = next.checkAppUpdates;
    settings.autoUpdateYt = next.autoUpdateYt;
    await persist();
  });
  handle('check-updates', async () => {
    assertIdle();
    updating = true;
    try { await updater.check(true, chooseUpdated); }
    finally { updating = false; pumpQueue(); }
  });
  handle('apply-update', async () => {
    if (updating || closing || installerHandoff) throw new Failure('이미 업데이트를 처리하고 있습니다.');
    updating = true;
    queue.enable(false);
    try {
      if (active || queueStarting || probeDone) send('update-wait', true);
      await Promise.allSettled([queueStarting, active?.done, probeDone]);
      if (closing) return;
      await updater.apply((win ?? splash)!, async () => { await queue.drain(); await pending; }, () => {
        installerHandoff = true;
        app.quit();
      });
    }
    finally { updating = false; send('update-wait', false); await showMainIfReady(); }
  }, true);
  handle('skip-update', async () => {
    if (updater.snapshot().busy) updater.skip();
    else { updater.dismiss(); await showMainIfReady(); }
  }, true);
}

function windowSecurity(window: BrowserWindow) {
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.webContents.session.setPermissionRequestHandler((_web, _permission, callback) => callback(false));
}

const webPreferences = { preload: join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false };

async function showMainIfReady() {
  const state = updater.snapshot();
  if (!splash || closing || installerHandoff || mainStarting || state.busy || state.offer) return;
  mainStarting = true;
  win = new BrowserWindow({ width: 1080, height: 790, minWidth: 630, minHeight: 560, show: false,
    autoHideMenuBar: true, icon: windowIcon, backgroundColor: windowBackground(), webPreferences });
  applyWindowsIdentity(win);
  windowSecurity(win);
  win.on('close', event => {
    if (closing || installerHandoff || (!active && !queueStarting && !probing)) return;
    event.preventDefault();
    if (confirmingClose || !win) return;
    confirmingClose = true;
    void dialog.showMessageBox(win, {
      type: 'question', title: 'Media Downloader', message: '진행 중인 작업이 있습니다.',
      detail: '지금 종료하면 현재 작업이 중단됩니다. 대기 목록과 저장된 파일은 보존됩니다.',
      buttons: ['계속 사용', '중단하고 종료'], defaultId: 0, cancelId: 0, noLink: true,
    }).then(({ response }) => { if (response === 1) app.quit(); }).finally(() => { confirmingClose = false; });
  });
  try {
    await win.loadURL('mediaapp://ui/');
    win.show();
    splash.destroy();
    splash = undefined;
  } catch {
    dialog.showErrorBox('Media Downloader', '프로그램 화면을 열 수 없습니다.');
    app.quit();
  }
}

if (!hasLock) app.quit();
else {
  nativeTheme.on('updated', applyWindowTheme);
  app.on('second-instance', () => { const window = splash ?? win; if (window?.isMinimized()) window.restore(); window?.show(); window?.focus(); });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', (event) => {
    if (!installerHandoff) updater?.skip();
    if (closing || !queue) return;
    event.preventDefault();
    closing = true;
    queue.enable(false);
    active?.stop.abort();
    probing?.abort();
    void Promise.allSettled([active?.done, queueStarting, probeDone, queue.drain(), pending]).then(() => app.quit());
  });
  void app.whenReady().then(async () => {
    const dist = join(app.getAppPath(), 'dist');
    protocol.handle('mediaapp', async (request) => {
      const url = new URL(request.url);
      if (url.hostname === 'ui' && request.method === 'GET') {
        const cover = url.pathname.match(/^\/music-cover\/([^/]+)$/)?.[1];
        const record = url.pathname.match(/^\/saved-cover\/([\da-f-]{36})$/)?.[1];
        if (cover || record) {
          const item = record && (history.find(item => item.id === record) ?? queue?.snapshot().rows.find(row => row.item?.id === record)?.item);
          const data = cover && imageKey.test(cover) ? await musicJobs?.art.read(cover) :
            item && item.format === 'mp3' && item.music?.cover && isAbsolute(item.path) && extname(item.path).toLowerCase() === '.mp3'
              ? await embeddedCover(item.path).catch(() => undefined) : undefined;
          return data ? new Response(new Uint8Array(data), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' } })
            : new Response(null, { status: 404 });
        }
      }
      const path = resolve(dist, '.' + decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
      if (url.hostname !== 'ui' || !path.startsWith(dist + sep)) return new Response(null, { status: 404 });
      return net.fetch(pathToFileURL(path).toString());
    });
    await initialize();
    const icon = nativeImage.createFromPath(app.isPackaged ? join(process.resourcesPath, 'icon.ico') : join(dist, 'icon.ico'));
    if (!icon.isEmpty()) windowIcon = icon;
    splash = new BrowserWindow({ width: 510, height: 355, show: false, resizable: false, maximizable: false,
      autoHideMenuBar: true, title: 'Media Downloader 시작', icon: windowIcon,
      backgroundColor: windowBackground(), webPreferences });
    applyWindowsIdentity(splash);
    windowSecurity(splash);
    splash.once('ready-to-show', () => splash?.show());
    splash.on('close', event => {
      if (installerHandoff || !updater.snapshot().busy) return;
      event.preventDefault();
      updater.skip();
    });
    await splash.loadURL('mediaapp://ui/?splash');
    const outcome = process.argv.find(arg => /^--md-update-result=(success|failed)$/.test(arg))?.split('=')[1];
    await Promise.all([updater.cleanStaging(), cleanWorkDirectories(workRoot,
      /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i)]);
    await updater.check(false, chooseUpdated, outcome);
    await showMainIfReady();
  }).catch(() => { dialog.showErrorBox('Media Downloader', '프로그램 데이터를 초기화할 수 없습니다.'); app.quit(); });
}
