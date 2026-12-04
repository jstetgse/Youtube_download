import { open, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { run } from './tools';
import type { MusicTags } from './types';

const id3: Record<keyof MusicTags, string> = { title: 'title', artist: 'artist', album: 'album',
  albumArtist: 'album_artist', year: 'date', track: 'track', genre: 'genre', composer: 'composer' };

export async function tagMp3(ffmpeg: string, input: string, folder: string, tags: MusicTags, cover: Buffer | undefined, signal: AbortSignal) {
  const metadata = Object.entries(tags).flatMap(([key, value]) =>
    value && Object.hasOwn(id3, key) ? ['-metadata', id3[key as keyof MusicTags] + '=' + value] : []);
  if (!metadata.length && !cover) return input;
  const output = join(folder, 'tagged.mp3');
  const image = join(folder, 'front-cover.jpg');
  if (cover) await writeFile(image, cover);
  await run(ffmpeg, ['-nostdin', '-v', 'error', '-protocol_whitelist', 'file', '-f', 'mp3', '-i', input,
    ...(cover ? ['-protocol_whitelist', 'file', '-f', 'mjpeg', '-i', image] : []),
    '-map', '0:a:0', ...(cover ? ['-map', '1:v:0'] : []), '-c', 'copy', '-map_metadata', '-1', '-map_chapters', '-1',
    '-id3v2_version', '3', ...metadata, ...(cover ? ['-disposition:v:0', 'attached_pic',
      '-metadata:s:v:0', 'title=Album cover', '-metadata:s:v:0', 'comment=Cover (front)'] : []), output], signal, undefined, folder);
  if (!(await stat(output)).size) throw new Error('Empty tagged MP3');
  return output;
}

export async function embeddedCover(path: string) {
  const file = await open(path, 'r');
  try {
    const header = Buffer.alloc(10);
    if ((await file.read(header, 0, 10, 0)).bytesRead !== 10 || header.toString('latin1', 0, 4) !== 'ID3\x03' || header[5] !== 0) return;
    const size = header.subarray(6).reduce((total, value) => total * 128 + value, 0);
    if (size < 10 || size > 2 * 1024 * 1024) return;
    const frames = Buffer.alloc(size);
    if ((await file.read(frames, 0, size, 10)).bytesRead !== size) return;
    for (let offset = 0; offset + 10 < size;) {
      const name = frames.toString('ascii', offset, offset + 4);
      const length = frames.readUInt32BE(offset + 4);
      const end = offset + 10 + length;
      if (!length || end > size) return;
      if (name === 'APIC') {
        const body = frames.subarray(offset + 10, end);
        const mimeEnd = body.indexOf(0, 1);
        if (mimeEnd < 0 || body.toString('ascii', 1, mimeEnd) !== 'image/jpeg' || body[mimeEnd + 1] !== 3) return;
        const start = mimeEnd + 2;
        const step = body[0] === 1 || body[0] === 2 ? 2 : 1;
        for (let at = start; at + step < body.length; at += step) {
          if (!body[at] && (step === 1 || !body[at + 1])) {
            const input = body.subarray(at + step);
            if (input[0] === 255 && input[1] === 216 && input[2] === 255) return input;
            break;
          }
        }
      }
      offset = end;
    }
  } finally { await file.close(); }
}
