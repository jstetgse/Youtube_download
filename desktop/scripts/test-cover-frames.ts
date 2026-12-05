import assert from 'node:assert/strict';
import { app } from 'electron';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { MusicJobs } from '../src/music-jobs';
import { embeddedCover } from '../src/music-tags';
import { run } from '../src/tools';

async function testFrames() {
  const root = await mkdtemp(join(tmpdir(), 'md-frame-test-'));
  const ffmpeg = resolve('tools-bin/ffmpeg.exe');
  const signal = AbortSignal.timeout(30000);
  const runFfmpeg = (...args: string[]) => run(ffmpeg, ['-nostdin', '-v', 'error', ...args], signal);
  const audio = join(root, 'tone.mp3');
  const movie = join(root, 'received.mp4');

  try {
    await runFfmpeg('-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100', '-t', '3',
      '-c:a', 'libmp3lame', '-b:a', '192k', audio);
    await runFfmpeg('-f', 'lavfi', '-i', 'color=c=0x184021:s=1280x720:r=24', '-t', '3',
      '-vf', 'drawbox=x=280:y=0:w=720:h=720:color=0x07900A:t=fill,drawbox=x=470:y=150:w=360:h=40:color=white:t=fill',
      '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-preset', 'ultrafast', '-threads', '2', movie);
    const music = new MusicJobs(join(root, 'cache'), 'MediaDownloader test', () => new Set());
    const request = () => ({
      stop: new AbortController(),
      task: Promise.resolve({ tags: { title: 'Local frame check' }, picture: undefined, wantsCover: true, allowFallback: true,
        status: undefined, portraitTask: undefined }),
    });
    function audioHash(path: string) {
      return runFfmpeg('-i', path, '-map', '0:a:0', '-c', 'copy', '-f', 'streamhash', '-');
    }
    const audioOnly = join(root, 'audio-only');
    await mkdir(audioOnly);
    const noFrame = await music.finish(audio, audioOnly, ffmpeg, request(), signal);
    assert.equal(noFrame.summary.cover, false);
    assert.equal(await audioHash(noFrame.path), await audioHash(audio));
    const fromMovie = join(root, 'frame');
    await mkdir(fromMovie);
    const start = performance.now();
    const result = await music.finish(audio, fromMovie, ffmpeg, request(), signal, { path: movie, duration: 3 });
    assert.equal(result.summary.cover, true, result.summary.notice);
    assert.ok((await embeddedCover(result.path))?.length);
    assert.equal(await audioHash(result.path), await audioHash(audio));
    console.log(JSON.stringify({ audioOnlySkipped: true, frameCachedAndEmbedded: true,
      extractionAndTagMs: Math.round(performance.now() - start) }));
  } finally { await rm(root, { recursive: true, force: true }); }
}

void app.whenReady().then(testFrames).then(() => app.exit(0), error => { console.error(error); app.exit(1); });
