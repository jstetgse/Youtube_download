import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { constants, createReadStream } from 'node:fs';
import { copyFile, link, lstat, mkdir, open, readFile, rename, rm, rmdir, stat } from 'node:fs/promises';
import { basename, isAbsolute, join } from 'node:path';
import { promisify } from 'node:util';
import { freeSpace, qualities, safeName } from './media';
import { Failure } from './tools';
import { musicOptions, savedMusic } from './music';
import type { MusicOptions, QueueAdd, QueueAddResult, QueueMedia, QueueOptions, QueueRow, QueueState, RecordItem, Video } from './types';
import { videoId } from './youtube';

const limit = 100;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const idPattern = /^[\w-]{11}$/;
const moveFile = promisify(execFile);
const code = (error: unknown) => (error as NodeJS.ErrnoException)?.code;
const statuses = ['waiting', 'running', 'done', 'failed', 'cancelled', 'interrupted'];
const live = (row: QueueRow) => row.status === 'waiting' || row.status === 'running';
const linkUnavailable = ['EXDEV', 'EPERM', 'EACCES', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EINVAL'];
type Receipt = { name: string; bytes: number; sha256: string; at: string };
export type QueueEntry = QueueRow & { options: QueueOptions; folder: string; staging?: boolean; receipt?: Receipt };
type Data = { schema: 1; revision: number; rows: QueueEntry[] };
type RecordSaved = (item: RecordItem) => Promise<void>;

export function queueMedia(value: unknown): QueueMedia | undefined {
  if (!value || typeof value !== 'object') return;
  const { title, channel, duration, output, music } = value as QueueMedia;
  if (typeof title !== 'string' || typeof channel !== 'string' || !Number.isFinite(duration) || duration <= 0) return;
  return { title: title.slice(0, 512), channel: channel.slice(0, 256), duration, ...(music ? { music: savedMusic(music) } : {}),
    output: output && Number.isInteger(output.height) && output.height > 0 ? {
      height: output.height,
      fps: typeof output.fps === 'number' && Number.isFinite(output.fps) && output.fps > 0 ? output.fps : undefined,
      hdr: output.hdr === true,
    } : undefined,
  };
}

function trimHistory(rows: QueueEntry[]) {
  const finished = rows.filter(row => !live(row) && !row.staging);
  const discard = new Set(finished.slice(0, Math.max(0, finished.length - limit)).map(row => row.id));
  return rows.filter(row => !discard.has(row.id));
}

export function validOptions(input: unknown): input is QueueOptions {
  if (!input || typeof input !== 'object') return false;
  const { format, quality, name, mode, gpu, music } = input as QueueOptions;
  return (format === 'mp3' || format === 'mp4') && qualities[format].includes(quality) && quality !== 'original' &&
    typeof name === 'string' && name.length <= 180 && (mode === undefined || mode === 'original' || mode === 'compatible') &&
    (gpu === undefined || typeof gpu === 'boolean') && (music === undefined || format === 'mp3' && musicOptions(music) !== undefined);
}

function validRow(value: unknown): value is QueueEntry {
  if (!value || typeof value !== 'object') return false;
  const row = value as QueueEntry;
  if (typeof row.id !== 'string' || !uuid.test(row.id) || typeof row.videoId !== 'string' || !idPattern.test(row.videoId) ||
    typeof row.folder !== 'string' || !isAbsolute(row.folder) || !validOptions(row.options) ||
    !statuses.includes(row.status) || row.format !== row.options.format || row.quality !== row.options.quality ||
    (row.staging !== undefined && row.staging !== true)) return false;
  for (const value of [row.title, row.error, row.detail]) if (value !== undefined && typeof value !== 'string') return false;
  const receipt = row.receipt;
  if (receipt !== undefined && (!row.staging || !receipt || typeof receipt.name !== 'string' ||
    basename(receipt.name) !== receipt.name || /[<>:"/\\|?*\x00-\x1f]/.test(receipt.name) ||
    !receipt.name.endsWith('.' + row.format) || !Number.isSafeInteger(receipt.bytes) || receipt.bytes <= 0 ||
    typeof receipt.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(receipt.sha256) ||
    typeof receipt.at !== 'string' || !Number.isFinite(Date.parse(receipt.at)))) return false;
  const item = row.item;
  return item === undefined || Boolean(item && item.id === row.id && item.format === row.format &&
    typeof item.name === 'string' && basename(item.name) === item.name && item.path === join(row.folder, item.name) &&
    typeof item.at === 'string' && Number.isFinite(Date.parse(item.at)));
}

async function load(path: string) {
  try {
    if ((await stat(path)).size > 4 * 1024 * 1024) return null;
    const data = JSON.parse(await readFile(path, 'utf8')) as Data;
    if (data?.schema !== 1 || !Number.isSafeInteger(data.revision) || data.revision < 0 ||
      !Array.isArray(data.rows) || data.rows.length > limit * 2 || !data.rows.every(validRow) ||
      new Set(data.rows.map(row => row.id)).size !== data.rows.length) return null;
    for (const row of data.rows) {
      row.media = queueMedia(row.media);
      if (row.options.music) row.options.music = musicOptions(row.options.music);
      if (row.item?.music) row.item.music = savedMusic(row.item.music);
    }
    return data;
  } catch (error) { return code(error) === 'ENOENT' ? undefined : null; }
}

async function replace(path: string, content: Data) {
  const partial = path + '.partial';
  await rm(partial, { force: true });
  const file = await open(partial, 'wx');
  try {
    await file.writeFile(JSON.stringify(content), 'utf8');
    await file.sync();
  } finally { await file.close(); }
  await rename(partial, path);
}

function stageDir(row: QueueEntry) { return join(row.folder, '.media-downloader-' + row.id); }
function stageFile(row: QueueEntry) { return join(stageDir(row), 'result.' + row.format); }

async function fingerprint(path: string, signal?: AbortSignal) {
  const file = await lstat(path);
  if (!file.isFile() || file.isSymbolicLink() || !file.size) throw new Failure('결과 파일을 확인할 수 없습니다.');
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path, { signal })) hash.update(chunk);
  return { bytes: file.size, sha256: hash.digest('hex') };
}

async function cleanStage(row: QueueEntry) {
  const directory = await lstat(stageDir(row)).catch(error => {
    if (code(error) === 'ENOENT') return undefined;
    throw error;
  });
  if (!directory) return;
  if (!directory.isDirectory() || directory.isSymbolicLink()) throw new Failure('작업 폴더의 위치를 확인하세요.');
  const file = await lstat(stageFile(row)).catch(error => {
    if (code(error) === 'ENOENT') return undefined;
    throw error;
  });
  if (file?.isFile() && !file.isSymbolicLink()) await rm(stageFile(row), { force: true });
  await rmdir(stageDir(row)).catch(error => {
    if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(code(error) ?? '')) throw error;
  });
}

async function moveWithoutReplacing(source: string, destination: string) {
  try { await link(source, destination); }
  catch (error) {
    if (process.platform !== 'win32' || !linkUnavailable.includes(code(error) ?? '')) throw error;
    // File.Move's two-argument overload publishes inside the destination volume without overwriting.
    try {
      await moveFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
        "$ErrorActionPreference='Stop'; [IO.File]::Move($env:MD_STAGE_FILE,$env:MD_FINAL_FILE)"],
      { windowsHide: true, env: { ...process.env, MD_STAGE_FILE: source, MD_FINAL_FILE: destination }, timeout: 15000 });
    } catch (moveError) {
      const [staged, final] = await Promise.all([source, destination].map(path => lstat(path).catch(() => undefined)));
      if (staged && final) throw Object.assign(new Error('Destination exists'), { code: 'EEXIST' });
      throw moveError;
    }
  }
}

export class DownloadQueue {
  private data: Data = { schema: 1, revision: 0, rows: [] };
  private tail: Promise<unknown> = Promise.resolve();
  private revision = 0;
  private enabled = false;
  private issue?: string;
  private blocked = false;

  constructor(private readonly path: string, private readonly changed: (state: QueueState) => void) {}

  snapshot(): QueueState {
    const rows = this.data.rows.map(({ id, videoId, title, media, format, quality, status, error, detail, item, options }) =>
      ({ id, videoId, title, media, format, quality, status, error, detail, item,
        ...(status === 'waiting' && options.music ? { music: options.music } : {}) }));
    return { revision: this.revision, enabled: this.enabled, rows, issue: this.issue, blocked: this.blocked };
  }

  private emit() { this.revision++; this.changed(this.snapshot()); }
  private serial<T>(action: () => Promise<T>): Promise<T> {
    const next = this.tail.then(action);
    this.tail = next.catch(() => {});
    return next;
  }

  private async store(rows: QueueEntry[], both = false) {
    if (this.blocked) throw new Failure('대기열 파일을 복구할 수 없어 변경을 저장할 수 없습니다.');
    const next: Data = { schema: 1, revision: this.data.revision + 1, rows };
    await replace(this.path + '.bak', next);
    this.data = next;
    try { await replace(this.path, next); this.issue = undefined; }
    catch (error) {
      this.issue = '대기열을 백업에 저장했습니다. 기본 대기열 파일의 쓰기 권한을 확인하세요.';
      if (both) throw error;
    } finally { this.emit(); }
  }

  async initialize(record: RecordSaved) {
    const [primary, backup] = await Promise.all([load(this.path), load(this.path + '.bak')]);
    if (!primary && !backup) {
      if (primary === null || backup === null) {
        this.blocked = true;
        this.issue = '대기열 파일과 백업을 읽을 수 없습니다. 기존 파일을 보존했습니다.';
      }
      return;
    }
    this.data = primary && (!backup || primary.revision >= backup.revision) ? primary : backup!;
    const rows: QueueEntry[] = [];
    for (const row of this.data.rows) {
      rows.push(row.staging ? await this.recover(row, record) : row.status === 'running'
        ? { ...row, status: 'interrupted', error: '프로그램이 종료되어 작업이 중단되었습니다.' } : row);
    }
    if (rows.some((row, index) => row !== this.data.rows[index]) || this.data !== primary || !backup) {
      await this.store(rows).catch(() => { this.data = { ...this.data, rows }; this.issue = '복구한 대기열을 저장하지 못했습니다.'; });
    }
  }

  enable(enabled: boolean) {
    if (enabled && this.blocked) throw new Failure('대기열 파일 복구가 필요합니다.');
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    this.emit();
  }

  stopWithError(message = '대기열에 변경 사항을 저장하지 못해 실행을 멈췄습니다.') {
    this.enabled = false;
    this.issue = message;
    this.emit();
  }

  drain() { return this.tail; }

  add(value: QueueAdd, folder: string, lookup?: (id: string) => Video | undefined): Promise<QueueAddResult> {
    return this.serial(async () => {
      if (!value || typeof value.links !== 'string' || value.links.length > 65536 ||
        typeof value.start !== 'boolean' || !validOptions(value.options)) throw new Failure('링크와 다운로드 옵션을 확인하세요.');
      const { format, quality, name, mode, gpu, music } = value.options;
      const options: QueueOptions = { format, quality, name, mode: format === 'mp4' ? mode ?? 'original' : undefined,
        gpu: format === 'mp4' && mode === 'compatible' && gpu === true, music: musicOptions(music) };
      const rows = [...this.data.rows];
      const result: QueueAddResult = { added: 0, issues: [] };
      const lines = value.links.split(/\r?\n/);
      if (lines.length > 250) throw new Failure('한 번에 250줄까지 확인할 수 있습니다.');
      for (const [index, line] of lines.entries()) {
        if (!line.trim()) continue;
        const id = line.length <= 2048 ? videoId(line.trim()) : null;
        const row: QueueEntry | undefined = id ? { id: randomUUID(), videoId: id, title: name || undefined,
          status: 'waiting', format, quality, options, folder } : undefined;
        const saved = row && rows.find(other => other.status === 'done' && other.item && other.folder === folder && this.same(other, row))?.item;
        const error = !row ? '유효한 단일 YouTube 영상 링크를 입력하세요.'
          : rows.some(other => (live(other) || other.staging) && this.same(other, row)) ? '이미 등록되었거나 이전 결과 확인을 기다리는 작업입니다.'
          : saved && await lstat(saved.path).then(file => file.isFile(), () => false) ? '같은 옵션으로 저장한 파일이 이미 있습니다.'
          : rows.filter(live).length >= limit || rows.length >= limit * 2 ? '대기열 한도에 도달했습니다. 완료된 항목을 정리하거나 작업이 끝날 때까지 기다리세요.' : undefined;
        if (error) result.issues.push({ line: index + 1, error });
        else if (row) {
          row.media = queueMedia(lookup?.(row.videoId));
          rows.push(row);
          result.added++;
        }
      }
      if (result.added) {
        await this.store(rows);
        if (value.start) this.enable(true);
      }
      return result;
    });
  }

  private same(first: QueueEntry, second: QueueEntry) {
    return first.videoId === second.videoId && first.format === second.format && first.quality === second.quality &&
      first.options.mode === second.options.mode && first.options.gpu === second.options.gpu &&
      JSON.stringify(first.options.music) === JSON.stringify(second.options.music);
  }

  musicRow(id: string) {
    return this.data.rows.find(row => row.id === id && row.status === 'waiting' && row.format === 'mp3' && !row.staging);
  }

  musicCovers() {
    return new Set(this.data.rows.filter(row => row.status !== 'done')
      .flatMap(row => {
        const cover = row.options.music?.draft?.cover;
        return cover ? [cover.key, ...(cover.original ? [cover.original.key] : [])] : [];
      }));
  }

  editMusic(id: string, music: MusicOptions | undefined) {
    return this.serial(async () => {
      const row = this.musicRow(id);
      if (!row) throw new Failure('대기 중인 MP3 작업만 수정할 수 있습니다.');
      const updated = { ...row, options: { ...row.options, music } };
      if (this.data.rows.some(other => other.id !== id && live(other) && this.same(other, updated))) {
        throw new Failure('같은 옵션의 작업이 이미 대기열에 있습니다.');
      }
      await this.store(this.data.rows.map(other => other.id === id ? updated : other));
    });
  }

  edit(id: string, action: 'up' | 'down' | 'remove' | 'retry', record: RecordSaved) {
    return this.serial(async () => {
      const rows = [...this.data.rows];
      const index = rows.findIndex(row => row.id === id);
      let row = rows[index];
      if (!row || row.status === 'running') throw new Failure('이 작업은 변경할 수 없습니다.');
      if (row.staging) {
        row = await this.recover(row, record);
        rows[index] = row;
        await this.store(rows);
        if (row.staging) throw new Failure('이전 결과 파일을 확인한 뒤 다시 시도하세요.');
      }
      if (action === 'remove') rows.splice(index, 1);
      else if (action === 'retry') {
        if (live(row) || row.status === 'done') throw new Failure('이미 등록되었거나 완료된 작업입니다.');
        if (rows.filter(live).length >= limit || rows.some(other => live(other) && this.same(other, row))) {
          throw new Failure('대기열이 가득 찼거나 같은 작업이 이미 등록되어 있습니다.');
        }
        rows.splice(index, 1);
        rows.push({ ...row, media: row.media && { ...row.media, output: undefined }, status: 'waiting', error: undefined, detail: undefined });
      } else {
        if (row.status !== 'waiting') throw new Failure('대기 중인 작업만 이동할 수 있습니다.');
        const offset = action === 'up' ? -1 : 1;
        let neighbor = index + offset;
        while (rows[neighbor] && rows[neighbor].status !== 'waiting') neighbor += offset;
        if (!rows[neighbor]) return;
        [rows[index], rows[neighbor]] = [rows[neighbor], rows[index]];
      }
      await this.store(rows);
    });
  }

  next(canStart: () => boolean) {
    return this.serial(async () => {
      if (!this.enabled || this.blocked || !canStart() || this.data.rows.some(row => row.status === 'running')) return;
      const row = this.data.rows.find(row => row.status === 'waiting');
      if (!row) { this.enable(false); return; }
      const running: QueueEntry = { ...row, status: 'running' };
      await this.store(this.data.rows.map(other => other.id === row.id ? running : other));
      return running;
    });
  }

  private patch(id: string, change: Partial<QueueEntry>, both = false) {
    return this.serial(async () => {
      const rows = this.data.rows.map(row => row.id === id ? { ...row, ...change } : row);
      await this.store(trimHistory(rows), both);
    });
  }

  async publish(row: QueueEntry, source: string, title: string, signal: AbortSignal, record: RecordSaved, media?: QueueMedia) {
    signal.throwIfAborted();
    await this.patch(row.id, { title, media, staging: true }, true);
    await mkdir(stageDir(row));
    const staged = stageFile(row);
    try { await link(source, staged); }
    catch (error) {
      if (!linkUnavailable.includes(code(error) ?? '')) throw error;
      await freeSpace(row.folder, (await stat(source)).size);
      signal.throwIfAborted();
      await copyFile(source, staged, constants.COPYFILE_EXCL);
    }
    const file = await open(staged, 'r+');
    try { await file.sync(); } finally { await file.close(); }
    const digest = await fingerprint(staged, signal);
    for (let n = 0; n < 10000; n++) {
      const name = safeName(row.options.name || title || row.videoId) + (n ? ' (' + n + ')' : '') + '.' + row.format;
      const path = join(row.folder, name);
      if (await lstat(path).then(() => true, error => { if (code(error) === 'ENOENT') return false; throw error; })) continue;
      const receipt = { ...digest, name, at: new Date().toISOString() };
      await this.patch(row.id, { receipt }, true);
      signal.throwIfAborted();
      try { await moveWithoutReplacing(staged, path); }
      catch (error) {
        if (code(error) === 'EEXIST') { await this.patch(row.id, { receipt: undefined }, true); continue; }
        throw error;
      }
      const item = this.saved({ ...row, media }, receipt);
      let note: string | undefined;
      try {
        await record(item);
        await cleanStage(row);
        await this.patch(row.id, { status: 'done', item, receipt: undefined, staging: undefined });
      } catch { note = '파일을 저장했습니다. 작업 기록은 다시 실행할 때 확인합니다.'; }
      return { item, note };
    }
    throw new Failure('사용할 수 있는 파일 이름을 찾지 못했습니다.');
  }

  private saved(row: QueueEntry, receipt: Receipt): RecordItem {
    return { name: receipt.name, path: join(row.folder, receipt.name), at: receipt.at, id: row.id, format: row.format,
      ...(row.media?.music ? { music: row.media.music } : {}) };
  }

  private async recover(row: QueueEntry, record: RecordSaved): Promise<QueueEntry> {
    try {
      if (!(await stat(row.folder)).isDirectory()) throw new Error('Destination unavailable');
      const receipt = row.receipt;
      const item = receipt && this.saved(row, receipt);
      if (item && receipt) {
        const file = await lstat(item.path).catch(error => { if (code(error) === 'ENOENT') return undefined; throw error; });
        if (file?.isFile() && !file.isSymbolicLink() && file.size === receipt.bytes &&
          (await fingerprint(item.path)).sha256 === receipt.sha256) {
          await record(item);
          await cleanStage(row);
          return { ...row, status: 'done', item, receipt: undefined, staging: undefined, error: undefined, detail: undefined };
        }
      }
      await cleanStage(row);
      return { ...row, status: 'interrupted', receipt: undefined, staging: undefined, error: '저장이 중단되었습니다. 다시 시작하려면 재시도를 선택하세요.' };
    } catch {
      return { ...row, status: 'interrupted', error: '이전 결과를 확인하지 못했습니다. 저장 폴더를 연결한 뒤 재시도하세요.' };
    }
  }

  finish(id: string, outcome: Pick<QueueRow, 'status' | 'error' | 'detail' | 'item' | 'title' | 'media'>, record: RecordSaved) {
    return this.serial(async () => {
      const row = this.data.rows.find(item => item.id === id);
      if (!row || row.status !== 'running') return;
      let finished: QueueEntry = { ...row, ...outcome };
      if (row.staging && outcome.status !== 'done') {
        const recovered = await this.recover(row, record);
        finished = recovered.status === 'done' || recovered.staging ? recovered
          : { ...recovered, ...outcome };
      }
      const rows = this.data.rows.map(item => item.id === id ? finished : item);
      await this.store(trimHistory(rows));
    });
  }
}
