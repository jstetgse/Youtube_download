import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { canonical, run, type Analyzed } from '../src/tools';
import { matchRecording, MusicBrainz, musicOptions } from '../src/music';
import { embeddedCover, tagMp3 } from '../src/music-tags';
import { DownloadQueue } from '../src/queue';

const video = { id: 'Z0fL8G5OnC8', title: 'Blinding Lights', channel: 'The Weeknd', duration: 202, heights: [1080], audio: true };
const recording = { id: 'aabbccdd-0000-0000-0000-123456789abc', title: video.title, length: 200000, 'artist-credit': [{ name: video.channel }] };
const analysis: Analyzed = { video, formats: [], music: { track: video.title, artist: video.channel, album: 'After Hours' } };
const audioHash = async (exe: string, path: string, signal: AbortSignal) =>
  (await run(exe, ['-v', 'error', '-i', path, '-map', '0:a:0', '-c', 'copy', '-f', 'streamhash', '-'], signal)).trim();

test('Music links normalize and only a unique matching recording is accepted', () => {
  assert.equal(canonical('https://music.youtube.com/watch?v=Z0fL8G5OnC8&list=RDAM').id, video.id);
  assert.throws(() => canonical('https://music.youtube.com/playlist?list=RDAM'));
  const alternative = { ...recording, id: '11223344-0000-0000-0000-123456789abc' };
  assert.equal(matchRecording(analysis, { count: 2, recordings: [recording, { ...alternative, disambiguation: 'Dolby Atmos mix' }] }), recording);
  assert.equal(matchRecording(analysis, { count: 2, recordings: [recording, alternative] }), undefined);
  assert.equal(matchRecording(analysis, { count: 2, recordings: [recording] }), undefined);
  assert.equal(matchRecording({ ...analysis, video: { ...video, duration: 263 } }, { count: 1, recordings: [recording] }), undefined);
  for (const name of ['live', 'remix', 'cover', 'remaster']) {
    const version = { ...analysis, video: { ...video, title: video.title + ' (' + name + ')' } };
    assert.equal(matchRecording(version, { count: 1, recordings: [recording] }), undefined);
  }
});

test('A provider failure preserves only the explicit source tags', async () => {
  const client = new MusicBrainz('MediaDownloader test');
  client.get = async () => { throw new Error('503'); };
  const result = await client.preview(analysis, AbortSignal.timeout(1000));
  assert.equal(result.status, 'unavailable');
  assert.deepEqual(result.draft.tags, { title: video.title, artist: video.channel });
  assert.equal(result.draft.cover, undefined);
});

test('Queue snapshots retain Unicode changes; old jobs and MP4 remain valid', async () => {
  const root = await mkdtemp(join(tmpdir(), 'md-music-queue-'));
  try {
    const path = join(root, 'queue.json');
    const queue = new DownloadQueue(path, () => {});
    const record = async () => {};
    await queue.initialize(record);
    const links = 'https://music.youtube.com/watch?v=' + video.id;
    const base = { quality: '320', name: '테스트', format: 'mp3' } as const;
    await queue.add({ links, start: false, options: base }, root);
    await queue.add({ links, start: false, options: { ...base, music: {} } }, root);
    const enabled = queue.snapshot().rows.find(row => row.music);
    assert.ok(enabled);
    const tags = { title: '푸른 밤 · 星の歌', artist: '가수 feat. 宇多田ヒカル' };
    const options = musicOptions({ draft: { tags } })!;
    await queue.editMusic(enabled.id, options);
    const reload = new DownloadQueue(path, () => {});
    await reload.initialize(record);
    assert.equal(reload.snapshot().rows[0].music, undefined);
    assert.deepEqual(reload.snapshot().rows[1].music?.draft?.tags, tags);
    await assert.rejects(() => reload.add({ links, start: false,
      options: { format: 'mp4', quality: 'best', name: '', music: {} } }, root));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('ID3v2.3 preserves audio packets, Unicode tags and front art', async () => {
  const root = await mkdtemp(join(tmpdir(), 'md-music-tags-'));
  try {
    const ffmpeg = resolve('tools-bin/ffmpeg.exe');
    const ffprobe = resolve('tools-bin/ffprobe.exe');
    const signal = AbortSignal.timeout(30000);
    const args = ['-nostdin', '-v', 'error'];
    const input = join(root, 'source.mp3');
    const picture = join(root, 'picture.jpg');
    await run(ffmpeg, [...args, '-f', 'lavfi', '-i', 'color=s=500x500:c=navy', '-frames:v', '1', picture], signal);
    const encodingStart = performance.now();
    await run(ffmpeg, [...args, '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100', '-t', '180', '-c:a', 'libmp3lame', '-b:a', '320k', input], signal);
    const encodedMs = performance.now() - encodingStart;
    const tags = { title: '푸른 밤 · 星の歌', artist: '가수 feat. 宇多田ヒカル', album: '音楽 앨범', albumArtist: '音楽', year: '2020', track: '9',
      genre: 'Synth-pop', composer: '작곡가 / 作曲家' };
    const jpeg = await readFile(picture);
    const taggingStart = performance.now();
    const output = await tagMp3(ffmpeg, input, root, tags, jpeg, signal);
    const taggedMs = performance.now() - taggingStart;
    const probe = JSON.parse(await run(ffprobe, ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', output], signal));
    const audio = probe.streams.find((stream: { codec_type: string }) => stream.codec_type === 'audio');
    const image = probe.streams.find((stream: { codec_type: string }) => stream.codec_type === 'video');
    assert.equal(audio.bit_rate, '320000');
    assert.equal(image.disposition.attached_pic, 1);
    assert.equal(image.width, 500);
    assert.equal(probe.format.tags.album_artist, tags.albumArtist);
    assert.equal(probe.format.tags.artist, tags.artist);
    assert.equal(probe.format.tags.title, tags.title);
    assert.equal(probe.format.tags.composer, tags.composer);
    assert.equal(probe.format.tags.date, tags.year);
    assert.equal(probe.format.tags.track, tags.track);
    assert.deepEqual(await embeddedCover(output), jpeg);
    const hash = await audioHash(ffmpeg, input, signal);
    assert.equal(await audioHash(ffmpeg, output, signal), hash);
    const artifactFolder = process.env.MEDIA_TAG_TEST_RESULTS;
    if (artifactFolder) {
      await mkdir(artifactFolder, { recursive: true });
      await writeFile(join(artifactFolder, 'multilingual-probe.json'), JSON.stringify({
        source: 'Generated 180-second audio fixture', encodedMs, taggedMs, audioStreamHash: hash, ...probe,
      }, null, 2));
    }
    console.log(JSON.stringify({ encodedMs, taggedMs, hash }));
  } finally { await rm(root, { recursive: true, force: true }); }
});
