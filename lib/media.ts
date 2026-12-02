import { spawn } from 'node:child_process';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createWriteStream, createReadStream } from 'node:fs';
import { mkdir, rm, stat } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { Settings } from './config';

export class MediaError extends Error {
  constructor(public code: string, public status = 422) { super(code); }
}

type Phase = 'waiting' | 'uploading' | 'probing' | 'converting' | 'ready' | 'failed' | 'cancelled' | 'expired';
type Job = {
  id: string; owner: string; dir: string; format: 'mp4' | 'mp3'; quality: string;
  name: string; phase: Phase; started: number; ended?: number; converting?: number;
  progress: number; eta: number | null; inputBytes: number; outputBytes: number; expires: number;
  readers: number; remove: boolean; once: boolean; error?: string; stop: AbortController;
};

const jobs = new Map<string, Job>();
let active: Job | undefined;
let startup: Promise<void> | undefined;
const output = (job: Job) => join(job.dir, 'result.' + job.format);

function run(bin: string, args: string[], abort: AbortSignal, onData?: (chunk: string) => void) {
  return new Promise<string>((resolve, reject) => {
    const child = spawn(bin, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], signal: abort });
    let stdout = '';
    let failure: Error | undefined;
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      if (onData) onData(chunk);
      else if (stdout.length < 262144) stdout += chunk;
    });
    child.on('error', (error) => { failure = error; });
    child.on('close', (code) => failure ? reject(failure) : code === 0 ? resolve(stdout) : reject(new Error(bin + '_exit')));
  });
}

export function initialize(settings: Settings) {
  startup ??= (async () => {
    const signal = AbortSignal.timeout(15000);
    const [encoders] = await Promise.all([
      run('ffmpeg', ['-hide_banner', '-encoders'], signal),
      run('ffprobe', ['-version'], signal),
    ]);
    for (const encoder of ['libx264', 'aac', 'libmp3lame']) {
      if (!encoders.split(/\s+/).includes(encoder)) throw new Error('Missing encoder ' + encoder);
    }
    await rm(settings.root, { recursive: true, force: true });
    await mkdir(settings.root, { recursive: true, mode: 0o700 });
    setInterval(() => {
      for (const job of jobs.values()) {
        if (job.expires > Date.now()) continue;
        if (job.phase === 'waiting') void cancel(job).catch(() => log(job, 'cleanup_failed'));
        if (job.phase === 'ready' && !job.readers) void expire(job).catch(() => log(job, 'cleanup_failed'));
        if (['failed', 'cancelled', 'expired'].includes(job.phase) && active !== job) jobs.delete(job.id);
      }
    }, 1000).unref();
  })();
  return startup;
}

function log(job: Job, event: string) {
  console.info(JSON.stringify({ event, jobId: job.id, format: job.format, bytes: job.inputBytes, ms: Date.now() - job.started }));
}

export function find(id: string, owner: string) {
  const job = jobs.get(id);
  if (!job || job.owner !== owner) throw new MediaError('not_found', 404);
  return job;
}

export function status(job: Job) {
  return { id: job.id, phase: job.phase, progress: job.progress, eta: job.eta, error: job.error,
    elapsed: job.converting ? Math.max(0, ((job.ended ?? Date.now()) - job.converting) / 1000) : 0 };
}

export async function create(owner: string, body: Record<string, unknown>, settings: Settings) {
  const { format, quality, name } = body;
  if ((format !== 'mp4' && format !== 'mp3') || typeof quality !== 'string' ||
      !(format === 'mp4' ? ['original', '1080', '720', '480', '360'] : ['128', '192', '256', '320']).includes(quality) ||
      typeof name !== 'string' || name.length > 255) throw new MediaError('bad_options', 400);
  if (active) throw new MediaError('busy', 409);
  const id = randomUUID();
  const job: Job = {
    id, owner, dir: join(settings.root, id), format, quality, name: name.replace(/[\\/\u0000-\u001f\u007f]/g, '_'),
    phase: 'waiting', started: Date.now(), progress: 0, eta: null, inputBytes: 0, outputBytes: 0,
    expires: Date.now() + 60000, readers: 0, remove: false, once: false, stop: new AbortController(),
  };
  active = job;
  jobs.set(id, job);
  try { await mkdir(job.dir, { mode: 0o700 }); }
  catch { active = undefined; jobs.delete(id); throw new MediaError('storage', 507); }
  log(job, 'created');
  return job;
}

function retained(job: Job) {
  let bytes = 0;
  for (const other of jobs.values()) if (other !== job) bytes += other.outputBytes;
  return bytes;
}

async function finish(job: Job, error: string) {
  job.error = error;
  job.ended = Date.now();
  job.phase = error === 'cancelled' ? 'cancelled' : 'failed';
  job.expires = Date.now() + 60000;
  await rm(job.dir, { recursive: true, force: true, maxRetries: 3 });
  job.outputBytes = 0;
  if (active === job) active = undefined;
  log(job, error);
}

export async function cancel(job: Job) {
  if (['cancelled', 'failed', 'expired'].includes(job.phase)) return;
  if (job.phase === 'ready') throw new MediaError('already_ready', 409);
  job.stop.abort();
  if (job.phase === 'waiting') await finish(job, 'cancelled');
}

export async function upload(job: Job, request: Request, settings: Settings) {
  if (job.phase !== 'waiting') throw new MediaError('bad_state', 409);
  job.phase = 'uploading';
  const signal = AbortSignal.any([request.signal, job.stop.signal, AbortSignal.timeout(240000)]);
  const input = join(job.dir, 'source');
  try {
    if (Number(request.headers.get('content-length')) > settings.maxUpload) throw new MediaError('too_large', 413);
    if (!request.body) throw new MediaError('empty', 400);
    await pipeline(Readable.fromWeb(request.body as import('node:stream/web').ReadableStream), new Transform({
      transform(chunk: Buffer, _encoding, done) {
        job.inputBytes += chunk.length;
        if (job.inputBytes > settings.maxUpload) return done(new MediaError('too_large', 413));
        if (job.inputBytes >= settings.maxTemp - retained(job)) return done(new MediaError('storage', 507));
        done(null, chunk);
      },
    }), createWriteStream(input, { flags: 'wx', mode: 0o600 }), { signal });
    signal.throwIfAborted();
    if (!job.inputBytes) throw new MediaError('empty', 400);
  } catch (error) {
    const problem = error instanceof MediaError ? error : new MediaError(
      job.stop.signal.aborted || request.signal.aborted ? 'cancelled' : signal.aborted ? 'upload_timeout' : 'upload_failed', 400);
    await finish(job, problem.code);
    throw problem;
  }
  job.phase = 'probing';
  void convert(job, input, settings).catch(() => log(job, 'cleanup_failed'));
}

const inputArgs = ['-protocol_whitelist', 'file', '-format_whitelist', 'mov,matroska,webm,avi,mpegts,mpeg,flv,ogg,mp3,wav,aac,flac'];

async function convert(job: Job, input: string, settings: Settings) {
  const timeout = AbortSignal.timeout(settings.conversionMs);
  const signal = AbortSignal.any([job.stop.signal, timeout]);
  try {
    let data;
    try {
      data = JSON.parse(await run('ffprobe', ['-v', 'error', ...inputArgs, '-show_entries',
        'format=duration:stream=codec_type:stream_disposition=attached_pic', '-of', 'json', input], signal));
    } catch { throw new MediaError('invalid_media'); }
    const duration = Number(data.format?.duration);
    const streams: { codec_type: string; disposition?: { attached_pic?: number } }[] = data.streams ?? [];
    const audio = streams.some((stream) => stream.codec_type === 'audio');
    const video = streams.some((stream) => stream.codec_type === 'video' && !stream.disposition?.attached_pic);
    if (job.format === 'mp3' && !audio) throw new MediaError('no_audio');
    if (job.format === 'mp4' && !video) throw new MediaError('no_video');
    if (!Number.isFinite(duration) || duration <= 0) throw new MediaError('invalid_media');
    const limit = settings.maxTemp - job.inputBytes - retained(job);
    if (limit <= 0) throw new MediaError('storage', 507);
    const args = job.format === 'mp3'
      ? ['-map', '0:a:0', '-vn', '-c:a', 'libmp3lame', '-b:a', job.quality + 'k']
      : ['-map', '0:V:0', '-map', '0:a:0?', '-c:v', 'libx264', '-preset', 'veryfast', '-c:a', 'aac',
          '-pix_fmt', 'yuv420p', '-vf', job.quality === 'original' ? 'pad=ceil(iw/2)*2:ceil(ih/2)*2'
            : "scale=-2:'max(2,trunc(min(ih," + job.quality + ")/2)*2)'"];
    job.phase = 'converting';
    job.converting = Date.now();
    let pending = '';
    await run('ffmpeg', ['-nostdin', '-hide_banner', '-loglevel', 'error', '-filter_threads', '1',
      '-threads', '2', ...inputArgs, '-i', input, ...args, '-map_metadata', '-1', '-map_chapters', '-1',
      '-threads', '2', '-fs', String(limit), '-progress', 'pipe:1', '-nostats', output(job)], signal, (chunk) => {
      pending += chunk;
      const lines = pending.split('\n');
      pending = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.startsWith('out_time_us=')) continue;
        const seconds = Number(line.slice(12)) / 1e6;
        if (!Number.isFinite(seconds) || seconds <= 0) continue;
        job.progress = Math.max(job.progress, Math.min(99, seconds / duration * 100));
        const elapsed = (Date.now() - job.converting!) / 1000;
        if (elapsed >= 2) job.eta = Math.max(0, Math.round((duration - seconds) * elapsed / seconds));
      }
    });
    const result = await stat(output(job));
    if (!result.size || result.size >= limit || (result.size > limit * 0.98 && job.progress < 98)) throw new MediaError('storage', 507);
    await rm(input, { force: true });
    signal.throwIfAborted();
    job.outputBytes = result.size;
    job.phase = 'ready';
    job.ended = Date.now();
    job.progress = 100;
    job.eta = 0;
    job.expires = Date.now() + settings.resultMs;
    active = undefined;
    log(job, 'ready');
  } catch (error) {
    await finish(job, job.stop.signal.aborted ? 'cancelled' : timeout.aborted ? 'conversion_timeout'
      : error instanceof MediaError ? error.code : 'conversion_failed');
  }
}

async function expire(job: Job) {
  job.phase = 'expired';
  await rm(job.dir, { recursive: true, force: true, maxRetries: 3 });
  job.outputBytes = 0;
}

export function download(job: Job, request: Request, once: boolean) {
  if (job.phase !== 'ready' || job.expires <= Date.now() || job.remove || job.once || (once && job.readers)) {
    throw new MediaError('download_unavailable', 409);
  }
  job.once = once;
  job.readers++;
  let complete = false;
  const file = createReadStream(output(job));
  const abort = () => file.destroy();
  request.signal.addEventListener('abort', abort, { once: true });
  if (request.signal.aborted) abort();
  file.once('end', () => { complete = !request.signal.aborted; });
  file.once('close', () => {
    request.signal.removeEventListener('abort', abort);
    job.readers--;
    if (once && complete) job.remove = true;
    job.once = false;
    if (!job.readers && (job.remove || job.expires <= Date.now())) void expire(job).catch(() => log(job, 'cleanup_failed'));
  });
  const stem = job.name.replace(/\.[^.]+$/, '') || 'media';
  return new Response(Readable.toWeb(file) as unknown as ReadableStream, { headers: {
    'content-type': job.format === 'mp4' ? 'video/mp4' : 'audio/mpeg',
    'content-length': String(job.outputBytes), 'cache-control': 'no-store',
    'content-disposition': "attachment; filename=media." + job.format + "; filename*=UTF-8''" +
      encodeURIComponent(stem.toWellFormed() + '.' + job.format).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16)),
  } });
}
