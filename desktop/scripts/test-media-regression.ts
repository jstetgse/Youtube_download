import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { makeYoutubeMp4 } from '../src/mp4';
import { render } from '../src/media';
import { run } from '../src/tools';
import type { VideoQuality } from '../src/types';

async function main() {
  const work = await mkdtemp(join(tmpdir(), 'media-regression-'));
  const toolRoot = resolve(process.argv[2] ?? 'tools-bin');
  const bin = Object.fromEntries(Object.entries({ yt: 'yt-dlp', ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', deno: 'deno' })
    .map(([key, name]) => [key, join(toolRoot, name + '.exe')])) as { yt: string; ffmpeg: string; ffprobe: string; deno: string };
  const deadline = AbortSignal.timeout(90_000);
  const ffmpeg = (...args: string[]) => run(bin.ffmpeg, ['-hide_banner', '-v', 'error', '-nostdin', ...args], deadline);
  const probe = async (path: string) => JSON.parse(await run(bin.ffprobe,
    ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,height,r_frame_rate,pix_fmt,color_space,color_transfer,color_primaries,bit_rate',
      '-of', 'json', path], deadline)).streams;
  const videoHash = (file: string, codec: 'h264' | 'hevc') =>
    ffmpeg('-i', file, '-map', '0:v:0', '-c', 'copy', '-bsf:v', codec + '_mp4toannexb', '-f', 'streamhash', '-');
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
      let quality: VideoQuality | undefined;
      const merged = await makeYoutubeMp4([video, audio], { mode: 'original' }, bin, output,
        event => { if (event.phase) phases.add(event.phase); }, deadline, height, 0.8, result => { quality = result; });
      const streams = await probe(merged);
      assert.ok(phases.has('merging'));
      assert.ok(![...phases].some(value => value.startsWith('encoding') || value === 'checking_gpu'));
      assert.ok(streams.some(stream => stream.codec_name === 'h264' && stream.height === height && stream.r_frame_rate === '60/1'));
      assert.ok(streams.some(stream => stream.codec_name === 'aac'));
      assert.equal(await videoHash(merged, 'h264'), await videoHash(video, 'h264'));
      assert.deepEqual(quality, { height, fps: 60, hdr: false });
      console.log(height + 'p60 stream-copy merge verified.');
    }
    const hdr = join(work, 'hdr.mp4');
    await ffmpeg('-f', 'lavfi', '-i', 'testsrc2=size=3840x2160:rate=60', '-t', '0.4', '-an', '-c:v', 'libx265',
      '-pix_fmt', 'yuv420p10le', '-preset', 'ultrafast', '-threads', '2', '-x265-params',
      'pools=2:log-level=error:colorprim=bt2020:transfer=smpte2084:colormatrix=bt2020nc:hdr10=1',
      '-color_primaries', 'bt2020', '-color_trc', 'smpte2084', '-colorspace', 'bt2020nc', '-movflags', '+write_colr', hdr);
    const hdrWork = join(work, 'merged-hdr');
    await mkdir(hdrWork);
    let hdrQuality: VideoQuality | undefined;
    const mergedHdr = await makeYoutubeMp4([hdr, audio], { mode: 'original' }, bin, hdrWork, () => {}, deadline, 2160, undefined,
      output => { hdrQuality = output; });
    const [before] = await probe(hdr);
    const [after] = await probe(mergedHdr);
    for (const key of ['codec_name', 'height', 'r_frame_rate', 'pix_fmt', 'color_space', 'color_transfer', 'color_primaries']) {
      assert.equal(after[key], before[key], key);
    }
    assert.equal(after.color_transfer, 'smpte2084');
    assert.equal(await videoHash(mergedHdr, 'hevc'), await videoHash(hdr, 'hevc'));
    assert.deepEqual(hdrQuality, { height: 2160, fps: 60, hdr: true });
    console.log('4K60 HDR metadata and HEVC stream hash verified.');
    for (const quality of ['128', '192', '256', '320']) {
      const output = join(work, 'mp3-' + quality);
      await mkdir(output);
      const converted = await render({ source: 'file', input: audio, format: 'mp3', quality, name: 'fixture' },
        bin, output, () => {}, deadline);
      assert.ok((await probe(converted)).some(stream => stream.codec_name === 'mp3' && Number(stream.bit_rate) === Number(quality) * 1000));
    }
    console.log('All four local MP3 bit rates verified.');
  } finally { await rm(work, { recursive: true, force: true }); }
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
