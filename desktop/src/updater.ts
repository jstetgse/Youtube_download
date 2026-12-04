import { app, BrowserWindow, dialog, shell } from 'electron';
import { spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { copyFile, mkdtemp, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Binaries } from './media';
import { freeSpace } from './media';
import type { AppUpdate, Settings, UpdateState } from './types';
import { checkAppRelease, checkYtRelease, downloadApp, installYt, releasePage, type Asset } from './releases';
import { compareVersions, digest, Failure, run } from './tools';
import { cleanWorkDirectories, ensureWorkDirectory } from './local-work';
import { pruneCachedYt, recoverCachedYt } from './yt-binary';

async function distribution(): Promise<AppUpdate['mode']> {
  if (process.env.PORTABLE_EXECUTABLE_FILE) return 'portable';
  if (!app.isPackaged || process.platform !== 'win32') return 'manual';
  const actual = (await realpath(process.execPath)).toLowerCase();
  const deadline = AbortSignal.timeout(3000);
  const registry = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'reg.exe');
  const entries = await Promise.all(['HKCU', 'HKLM'].map(async hive => {
    const result = await run(registry, ['query', hive + '\\Software\\MediaDownloader\\DesktopInstaller',
      '/v', 'InstallFolder', '/reg:64'], deadline).catch(() => '');
    const folder = result.match(/^\s*InstallFolder\s+REG_SZ\s+(.+)$/im)?.[1]?.trim();
    return folder ? (await realpath(join(folder, 'Media Downloader.exe')).catch(() => '')).toLowerCase() : '';
  }));
  return entries.includes(actual) ? 'installed' : 'manual';
}

export class Updater {
  private state: UpdateState;
  private stop?: AbortController;
  private offerFile?: Asset;
  private readonly folder: string;
  private readonly staging: string;
  private readonly statusFile = join(app.getPath('userData'), 'update-status.json');

  constructor(private readonly bin: Binaries, private readonly settings: Settings, private readonly changed: (value: UpdateState) => void) {
    this.folder = join(app.getPath('userData'), 'updates');
    this.staging = join(app.getPath('userData'), 'app-updates');
    this.state = {
      theme: settings.theme, versions: { 앱: app.getVersion() }, message: '프로그램을 준비하고 있습니다.',
      progress: null, busy: false, canSkip: false,
    };
  }

  snapshot() { return { ...this.state, theme: this.settings.theme }; }

  private report(value: Partial<UpdateState>) {
    this.state = { ...this.state, ...value };
    this.changed(this.snapshot());
  }

  skip() { this.stop?.abort(); }
  dismiss() { this.report({ offer: undefined }); this.offerFile = undefined; }

  async cleanStaging() {
    try {
      const saved = JSON.parse(await readFile(this.statusFile, 'utf8'));
      this.report({
        checkedAt: typeof saved.checkedAt === 'string' && Number.isFinite(Date.parse(saved.checkedAt)) ? saved.checkedAt : undefined,
        latestApp: typeof saved.latestApp === 'string' && /^\d{1,5}(?:\.\d{1,5}){2}$/.test(saved.latestApp) ? saved.latestApp : undefined,
        latestYt: typeof saved.latestYt === 'string' && /^\d{4}\.\d{2}\.\d{2}(?:\.\d{1,3})?$/.test(saved.latestYt) ? saved.latestYt : undefined,
      });
    } catch {}
    await Promise.all([
      recoverCachedYt(this.folder).then(() => cleanWorkDirectories(this.folder, /^\.yt-[a-z0-9]{6}$/i)),
      cleanWorkDirectories(this.staging, /^\.app-[a-z0-9]{6}$/i),
    ]);
  }

  private async saveCheck() {
    const { checkedAt, latestApp, latestYt } = this.state;
    const temporary = this.statusFile + '.partial';
    await writeFile(temporary, JSON.stringify({ checkedAt, latestApp, latestYt }), 'utf8');
    await rename(temporary, this.statusFile);
  }

  async check(manual: boolean, refreshTools: (signal: AbortSignal) => Promise<string>, outcome?: string) {
    if (this.stop) throw new Failure('업데이트를 확인하고 있습니다.');
    const controller = this.stop = new AbortController();
    const signal = controller.signal;
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(5000)]);
    this.dismiss();
    this.report({ busy: true, canSkip: true, progress: null,
      notice: outcome === 'failed' ? '프로그램 업데이트가 완료되지 않아 이전 버전으로 실행했습니다.' :
        outcome === 'success' ? '프로그램 업데이트를 완료했습니다.' : undefined,
      message: '최신 버전과 실행 도구를 확인하고 있습니다.' });
    const probe = async (file: string, arg: string) =>
      (await run(file, [arg], deadline).catch(() => '실행할 수 없음')).split(/\r?\n/)[0];
    try {
      const [appRelease, ytRelease, versions] = await Promise.all([
        (manual || (this.settings.checkAppUpdates && outcome !== 'failed')) ?
          checkAppRelease(app.getVersion(), deadline).catch(() => null) : undefined,
        (manual || this.settings.autoUpdateYt) ? checkYtRelease(deadline).catch(() => null) : undefined,
        Promise.all([
          refreshTools(deadline).catch(() => '실행할 수 없음'),
          probe(this.bin.ffmpeg, '-version'), probe(this.bin.ffprobe, '-version'), probe(this.bin.deno, '--version'),
        ]),
      ]);
      const result = { 앱: app.getVersion(), 'yt-dlp': versions[0], FFmpeg: versions[1], FFprobe: versions[2], Deno: versions[3] };
      this.report({ versions: result, latestApp: appRelease?.version ?? this.state.latestApp,
        latestYt: ytRelease?.version ?? this.state.latestYt,
        checkedAt: appRelease !== undefined || ytRelease !== undefined ? new Date().toISOString() : this.state.checkedAt });
      if (appRelease !== undefined || ytRelease !== undefined) await this.saveCheck().catch(() => {});
      signal.throwIfAborted();
      if (ytRelease && (result['yt-dlp'] === '실행할 수 없음' || compareVersions(ytRelease.version, result['yt-dlp']) > 0)) {
        this.report({ message: 'yt-dlp 업데이트를 다운로드하고 있습니다.' });
        try {
          await ensureWorkDirectory(this.folder);
          await freeSpace(this.folder, ytRelease.bytes);
          this.bin.yt = await installYt(ytRelease, this.folder, signal, progress => this.report({ progress }));
          this.bin.ytVersion = ytRelease.version;
          this.report({ versions: { ...result, 'yt-dlp': ytRelease.version }, notice: 'yt-dlp를 업데이트했습니다.' });
          await pruneCachedYt(this.folder, ytRelease.version, AbortSignal.timeout(3000)).catch(() => {});
        } catch (error) {
          this.report({ notice: error instanceof Failure ? error.message :
            'yt-dlp 업데이트를 완료하지 못했습니다. 기존 버전으로 계속합니다.' });
        }
      }
      signal.throwIfAborted();
      if (appRelease?.manifest) {
        const mode = await distribution().catch(() => 'manual' as const);
        signal.throwIfAborted();
        const { manifest } = appRelease;
        this.offerFile = manifest.assets[mode === 'portable' ? 'portable' : 'installed'];
        this.report({ offer: { version: manifest.version, notes: manifest.notes, bytes: this.offerFile.bytes, mode } });
      }
      if (!this.state.notice) this.report({ notice: appRelease === null || ytRelease === null
        ? '일부 최신 버전을 확인하지 못했습니다. 기존 버전으로 계속합니다.' : this.state.offer ? undefined : '사용 가능한 업데이트가 없습니다.' });
    } catch (error) {
      this.report({ notice: signal.aborted ? '업데이트 확인을 건너뛰었습니다.' : '업데이트를 확인하지 못했습니다. 기존 버전으로 계속합니다.' });
    } finally {
      this.stop = undefined;
      this.report({ busy: false, canSkip: false, progress: null, message: 'Media Downloader를 시작하고 있습니다.' });
    }
  }

  async apply(owner: BrowserWindow, beforeHandoff: () => Promise<void>, exitForInstaller: () => void) {
    const { offer } = this.state;
    const file = this.offerFile;
    if (!offer || !file || this.stop) throw new Failure('사용 가능한 업데이트가 없습니다.');
    if (offer.mode === 'manual') {
      await shell.openExternal(releasePage);
      this.dismiss();
      return;
    }
    const controller = this.stop = new AbortController();
    let work: string | undefined;
    let handoff = false;
    try {
      let target: string | undefined;
      if (offer.mode === 'portable') {
        const extension = '.exe';
        const destination = await dialog.showSaveDialog(owner, {
          title: '새 포터블 파일 저장',
          defaultPath: join(app.getPath('downloads'), 'Media-Downloader-Portable-' + offer.version + extension),
          filters: [{ name: 'Windows 실행 파일', extensions: ['exe'] }],
        });
        if (destination.canceled || !destination.filePath) { this.dismiss(); return; }
        target = destination.filePath;
      }
      this.report({ busy: true, canSkip: true, progress: null, notice: undefined, message: 'Media Downloader 업데이트를 다운로드하고 있습니다.' });
      await ensureWorkDirectory(this.staging);
      if (target) {
        const parent = dirname(target);
        const [sourceVolume, targetVolume] = await Promise.all([stat(this.staging), stat(parent)]);
        await freeSpace(this.staging, file.bytes * (sourceVolume.dev === targetVolume.dev ? 2 : 1));
        if (sourceVolume.dev !== targetVolume.dev) await freeSpace(parent, file.bytes);
      } else await freeSpace(this.staging, file.bytes);
      work = await mkdtemp(join(this.staging, '.app-'));
      const exe = join(work, file.name);
      await downloadApp(offer.version, file, exe, controller.signal, progress => this.report({ progress }));
      if (target) {
        controller.signal.throwIfAborted();
        await copyFile(exe, target, constants.COPYFILE_EXCL);
        if (controller.signal.aborted) {
          await rm(target, { force: true });
          controller.signal.throwIfAborted();
        }
        this.report({ notice: '새 포터블 파일을 저장했습니다.' });
        this.dismiss();
        shell.showItemInFolder(target);
      } else {
        await beforeHandoff();
        if (await digest(exe) !== file.sha256) throw new Failure('설치 파일의 SHA-256을 다시 확인하지 못했습니다.');
        controller.signal.throwIfAborted();
        this.report({ canSkip: false, message: 'Windows 설치 프로그램을 시작하고 있습니다.' });
        const child = spawn(exe, ['-passive', '-norestart', 'MDUpdateParent=' + process.pid], {
          detached: true, stdio: 'ignore', cwd: work,
        });
        await new Promise<void>((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject); });
        child.unref();
        handoff = true;
        exitForInstaller();
      }
    } catch (error) {
      this.report({ notice: controller.signal.aborted ? '업데이트를 취소했습니다.' :
        error instanceof Failure ? error.message : '업데이트를 완료하지 못했습니다. 기존 버전으로 계속합니다.' });
      this.dismiss();
    } finally {
      if (!handoff && work) await rm(work, { recursive: true, force: true }).catch(() => {});
      this.stop = undefined;
      if (!handoff) this.report({ busy: false, canSkip: false, progress: null, message: 'Media Downloader를 시작하고 있습니다.' });
    }
  }
}
