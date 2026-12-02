import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { makeYoutubeMp4 } from '../src/mp4';
import { render } from '../src/media';
import { run } from '../src/tools';

async function main() {
  const work = await mkdtemp(join(tmpdir(), 'media-regression-'));
  const toolRoot = resolve(process.argv[2] ?? 'tools-bin');
  const bin = Object.fromEntries(Object.entries({ yt: 'yt-dlp', ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', deno: 'deno' })
    .map(([key, name]) => [key, join(toolRoot, name + '.exe')])) as { yt: string; ffmpeg: string; ffprobe: string; deno: string };
  const deadline = AbortSignal.timeout(45_000);
  const ffmpeg = (...args: string[]) => run(bin.ffmpeg, ['-hide_banner', '-v', 'error', '-nostdin', ...args], deadline);
  const probe = async (path: string) => JSON.parse(await run(bin.ffprobe,
    ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,height,r_frame_rate', '-of', 'json', path], deadline)).streams;
  try {
    const audio = join(work, 'audio.m4a');
    await ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=880:sample_rate=44100', '-t', '0.8', '-c:a', 'aac', audio);
    for (const height of [720, 1080]) {
      const width = height === 720 ? 1280 : 1920;
      const video = join(work, height + '.mp4');
      await ffmpeg('-f', 'lavfi', '-i', `testsrc2=size=${width}x${height}:rate=60`, '-t', '0.8',
        '-threads', '2', '-c:v', 'libx264', '-preset', 'ultrafast', '-an', video);
      const output = join(work, 'merged-' + height);
      await mkdir(output);
      const phases = new Set<string>();
      const merged = await makeYoutubeMp4([video, audio], { mode: 'original' }, bin, output,
        event => { if (event.phase) phases.add(event.phase); }, deadline, height, 0.8);
      const streams = await probe(merged);
      assert.ok(phases.has('merging'));
      assert.ok(![...phases].some(value => value.startsWith('encoding') || value === 'checking_gpu'));
      assert.ok(streams.some(stream => stream.codec_name === 'h264' && stream.height === height && stream.r_frame_rate === '60/1'));
      assert.ok(streams.some(stream => stream.codec_name === 'aac'));
      console.log(height + 'p60 stream-copy merge verified.');
    }
    const converted = await render({ source: 'file', input: audio, format: 'mp3', quality: '192', name: 'fixture' },
      bin, work, () => {}, deadline);
    assert.ok((await probe(converted)).some(stream => stream.codec_name === 'mp3'));
    console.log('Local AAC → MP3 conversion verified.');
  } finally { await rm(work, { recursive: true, force: true }); }
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
