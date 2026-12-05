import { nativeImage } from 'electron';
import { createHash } from 'node:crypto';
import { lstat, mkdir, readdir, readFile, rename, rm, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { boundedBody, checkedFetch, field, imageKey, mbid, type MusicBrainz } from './music';
import { albumBounds, boundedRect, squareBounds } from './cover-crop';
import { youtubeThumbnail, type Analyzed } from './tools';
import type { CoverMode, CoverRect, MusicCover } from './types';

const maxSource = 8 * 1024 * 1024;
const maxCover = 1024 * 1024;
const budget = 64 * 1024 * 1024;
const archiveHost = (host: string) => host === 'coverartarchive.org' || host === 'archive.org' || host.endsWith('.archive.org');
const commonsHost = (host: string) => ['commons.wikimedia.org', 'upload.wikimedia.org', 'www.wikidata.org'].includes(host);
const readPicture = async (path: string) => {
  const info = await lstat(path);
  if (!info.isFile() || !info.size || info.size > maxSource) throw new Error('Invalid image file');
  return readFile(path);
};

export function pictureFormat(bytes: Buffer) {
  if (bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) return 'jpg';
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'png';
}

function encodedSize(data: Buffer) {
  if (pictureFormat(data) === 'png' && data.length >= 24) return [data.readUInt32BE(16), data.readUInt32BE(20)];
  if (pictureFormat(data) !== 'jpg') return [];
  let at = 2;
  while (at + 4 < data.length && data[at++] === 255) {
    while (at < data.length && data[at] === 255) at++;
    const marker = data[at++];
    if (at + 7 >= data.length || marker === 0xda || marker === 0xd9) break;
    const length = data.readUInt16BE(at);
    if (length < 2 || at + length > data.length) break;
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker) && length >= 8) {
      return [data.readUInt16BE(at + 5), data.readUInt16BE(at + 3)];
    }
    at += length;
  }
  return [];
}

export class MusicArt {
  private readonly keys = new Map<string, MusicCover>();
  private readonly recent = new Map<string, number>();
  private readonly editors = new Map<string, string[]>();
  private loaded?: Promise<void>;
  private tail = Promise.resolve();
  constructor(private readonly folder: string, private readonly agent: string,
    private readonly protectedKeys: () => ReadonlySet<string>) {}

  private serial<T>(step: () => Promise<T>) {
    const result = this.tail.then(step);
    this.tail = result.then(() => {}, () => {});
    return result;
  }

  private index() { return join(this.folder, 'index.json'); }

  pins(editor: string, covers: MusicCover[]) {
    if (!covers.length) { this.editors.delete(editor); return; }
    this.editors.set(editor, [...new Set(covers.flatMap(cover => [cover.key, cover.original?.key]).filter((key): key is string => Boolean(key)))]);
    if (this.editors.size > 16) this.editors.delete(this.editors.keys().next().value!);
  }

  private protect(key: string) {
    this.recent.delete(key);
    this.recent.set(key, Date.now() + 60_000);
    if (this.recent.size > 64) this.recent.delete(this.recent.keys().next().value!);
  }

  private loadIndex() {
    return this.loaded ??= this.serial(async () => {
      try {
        if ((await lstat(this.index())).size > 160 * 1024) return;
        const entries = JSON.parse(await readFile(this.index(), 'utf8')) as [string, MusicCover][];
        for (const [url, value] of entries.slice(-512)) {
          if (typeof url === 'string' && url.length <= 200 && value &&
            imageKey.test(value.key) && ['archive', 'youtube'].includes(value.source)) this.keys.set(url, value);
        }
      } catch { /* Unreadable cache can be repopulated. */ }
    });
  }

  private async saveIndex() {
    const partial = this.index() + '.partial';
    await writeFile(partial, JSON.stringify([...this.keys]));
    await rename(partial, this.index());
  }

  async read(key: string) {
    if (!imageKey.test(key)) return;
    const path = join(this.folder, key + '.jpg');
    try {
      const stat = await lstat(path);
      if (!stat.isFile() || stat.size > maxSource) return;
      const bytes = await readFile(path);
      if (createHash('sha256').update(bytes).digest('hex') !== key) return;
      const now = new Date();
      void utimes(path, now, now).catch(() => {});
      return bytes;
    } catch { return; }
  }

  private async prune(incoming: number, all = false, keep?: string) {
    const pinned = new Set([...this.protectedKeys(), ...[...this.editors.values()].flat()]);
    const now = Date.now();
    for (const [key, expiry] of this.recent) {
      if (expiry > now) pinned.add(key);
      else this.recent.delete(key);
    }
    const entries = await Promise.all((await readdir(this.folder)).filter(name => /^[a-f0-9]{64}\.jpg$/.test(name))
      .map(async name => {
        const { size, mtimeMs } = await lstat(join(this.folder, name));
        return { name, size, mtimeMs };
      }));
    let total = entries.reduce((sum, entry) => sum + entry.size, 0);
    for (const entry of entries.sort((a, b) => a.mtimeMs - b.mtimeMs)) {
      if (!all && total + incoming <= budget) break;
      if (entry.name === keep || pinned.has(entry.name.slice(0, -4))) continue;
      await rm(join(this.folder, entry.name));
      total -= entry.size;
    }
    if (total + incoming > budget) throw new Error('Cover cache is full');
  }

  clear() {
    return this.serial(async () => {
      await mkdir(this.folder, { recursive: true });
      await this.prune(0, true);
      this.keys.clear();
      await this.saveIndex();
    });
  }

  private async store(jpg: Buffer, protect = true) {
    if (!jpg.length || jpg.length > maxSource) throw new Error('Invalid cover size');
    const key = createHash('sha256').update(jpg).digest('hex');
    return this.serial(async () => {
      await mkdir(this.folder, { recursive: true });
      const name = key + '.jpg';
      const path = join(this.folder, name);
      if (!await this.read(key)) {
        await this.prune(jpg.length, false, name);
        if ((await lstat(path).catch(() => undefined))?.isFile()) {
          const partial = path + '.partial';
          await writeFile(partial, jpg, { flag: 'wx' });
          try { await rename(partial, path); } finally { await rm(partial, { force: true }); }
        } else await writeFile(path, jpg, { flag: 'wx' });
      }
      if (protect) this.protect(key);
      return key;
    });
  }

  private decode(data: Buffer) {
    const [encodedWidth, encodedHeight] = encodedSize(data);
    if (!encodedWidth || !encodedHeight || encodedWidth * encodedHeight > 24_000_000 || data.length > maxSource) {
      throw new Error('Unsupported picture');
    }
    const image = nativeImage.createFromBuffer(data);
    const { width, height } = image.getSize();
    if (image.isEmpty() || width * height > 24_000_000) throw new Error('Invalid picture');
    return image;
  }

  private auto(image: Electron.NativeImage) {
    const { width, height } = image.getSize();
    if (width === height) return;
    const small = Math.max(width, height) > 256 ? image.resize(width >= height ? { width: 256 } : { height: 256 }) : image;
    const sample = small.getSize();
    const bounds = albumBounds(small.toBitmap(), sample.width, sample.height);
    if (!bounds) return;
    const x = Math.floor(bounds.x * width / sample.width), y = Math.floor(bounds.y * height / sample.height);
    return { x, y, width: Math.ceil((bounds.x + bounds.width) * width / sample.width) - x,
      height: Math.ceil((bounds.y + bounds.height) * height / sample.height) - y };
  }

  private async prepared(data: Buffer, source: MusicCover['source'], mode: CoverMode, rect?: CoverRect): Promise<MusicCover> {
    const image = this.decode(data);
    const { width, height } = image.getSize();
    const crop = mode === 'manual' ? boundedRect(rect, width, height) :
      mode === 'square' ? squareBounds(width, height) : mode === 'auto' && source !== 'archive' ? this.auto(image) : undefined;
    if (mode === 'manual' && !crop) throw new Error('Invalid crop rectangle');
    const originalBytes = pictureFormat(data) === 'jpg' ? data : image.toJPEG(95);
    const original = { key: await this.store(originalBytes), width, height };
    let result = crop && (crop.width !== width || crop.height !== height) ? image.crop(crop) : image;
    let jpg = result === image ? originalBytes : result.toJPEG(94);
    if (jpg.length > maxCover) jpg = result.toJPEG(90);
    if (jpg.length > maxCover && source !== 'archive') {
      const size = result.getSize();
      if (Math.max(size.width, size.height) > 1200) {
        result = result.resize(size.width >= size.height ? { width: 1200, quality: 'best' } : { height: 1200, quality: 'best' });
        jpg = result.toJPEG(91);
      }
    }
    if (jpg.length > maxCover) throw new Error('Cover exceeds APIC size limit');
    return { key: await this.store(jpg), source, original, ...result.getSize(), rect: crop, mode };
  }

  async crop(cover: MusicCover, mode: CoverMode, rect?: CoverRect) {
    const data = await this.read(cover.original?.key ?? cover.key);
    if (!data) throw new Error('Cover is unavailable');
    return this.prepared(data, cover.source, mode, rect);
  }

  custom(path: string) { return readPicture(path).then(data => this.prepared(data, 'custom', 'original')); }

  private async remote(url: URL, source: MusicCover['source'], allowed: (host: string) => boolean, signal: AbortSignal) {
    await this.loadIndex();
    signal.throwIfAborted();
    const indexKey = 'v2:' + source + ':' + createHash('sha256').update(url.href).digest('hex');
    const known = this.keys.get(indexKey);
    if (known && await this.read(known.key) && (!known.original || await this.read(known.original.key))) {
      this.protect(known.key);
      if (known.original) this.protect(known.original.key);
      return known;
    }
    const data = await boundedBody(await checkedFetch(url, signal, this.agent, allowed), maxSource);
    signal.throwIfAborted();
    const result = await this.prepared(data, source, source === 'youtube' ? 'auto' : 'original');
    await this.serial(async () => {
      if (this.keys.size >= 512) this.keys.delete(this.keys.keys().next().value!);
      this.keys.set(indexKey, result);
      await this.saveIndex().catch(() => {});
    });
    return result;
  }

  archive(id: string, signal: AbortSignal) {
    if (!mbid.test(id)) throw new Error('Invalid release');
    return this.remote(new URL('https://coverartarchive.org/release/' + id + '/front-500'), 'archive', archiveHost, signal);
  }

  async youtube(analysis: Analyzed, signal: AbortSignal) {
    const { id } = analysis.video;
    if (!/^[\w-]{11}$/.test(id)) return;
    const areas = (item: { width?: number; height?: number }) => (item.width ?? 0) * (item.height ?? 0);
    const candidates = (analysis.thumbnails ?? []).filter(item => youtubeThumbnail(item.url, id));
    const square = candidates.filter(item => (item.width ?? 0) >= 500 && item.width === item.height);
    const best = candidates.filter(item => item.width !== item.height && (item.height ?? 0) >= 500);
    const endpoint = 'https://i.ytimg.com/vi/' + id + '/';
    const urls = [...new Set([...square.sort((a, b) => areas(b) - areas(a)).slice(0, 2).map(item => item.url),
      ...best.sort((a, b) => areas(b) - areas(a)).slice(0, 2).map(item => item.url), endpoint + 'maxresdefault.jpg', endpoint + 'hqdefault.jpg'])];
    let bestImage: MusicCover | undefined;
    for (const url of urls) {
      if (signal.aborted) break;
      const attempt = AbortSignal.any([signal, AbortSignal.timeout(2200)]);
      const address = new URL(url);
      const cover = await this.remote(address, 'youtube', host => host === address.hostname, attempt).catch(() => undefined);
      if (!cover) continue;
      const { width = 0, height = 0 } = cover;
      if (Math.min(width, height) >= 500 && (width === height || cover.rect)) return cover;
      if (!bestImage || Math.min(width, height) > Math.min(bestImage.width ?? 0, bestImage.height ?? 0)) bestImage = cover;
    }
    return bestImage;
  }

  frame(data: Buffer) { return this.prepared(data, 'frame', 'auto'); }
}

export async function artistPortrait(artistId: string, mb: MusicBrainz, signal: AbortSignal) {
  if (!mbid.test(artistId)) return;
  const artist = await mb.get<{ relations?: { type: string; url?: { resource: string } }[] }>('artist/' + artistId, { inc: 'url-rels' }, signal);
  const item = artist.relations?.find(relation => relation.type === 'wikidata')?.url?.resource
    ?.match(/^https?:\/\/(?:www\.)?wikidata\.org\/wiki\/(Q\d+)$/)?.[1];
  if (!item) return;
  const get = async <T>(address: URL): Promise<T> =>
    JSON.parse((await boundedBody(await checkedFetch(address, signal, mb.agent, commonsHost), 2 * 1024 * 1024)).toString());
  const wikidata = new URL('https://www.wikidata.org/w/api.php');
  wikidata.search = new URLSearchParams({ action: 'wbgetclaims', entity: item, property: 'P18', format: 'json' }).toString();
  const claims = await get<{ claims?: { P18?: { rank?: string; mainsnak?: { datavalue?: { value?: string } } }[] } }>(wikidata);
  const file = claims.claims?.P18?.find(claim => claim.rank === 'preferred') ??
    claims.claims?.P18?.find(claim => claim.rank === 'normal');
  const name = file?.mainsnak?.datavalue?.value;
  if (typeof name !== 'string' || !/\.(?:jpe?g|png)$/i.test(name)) return;
  const commons = new URL('https://commons.wikimedia.org/w/api.php');
  commons.search = new URLSearchParams({ action: 'query', titles: 'File:' + name, prop: 'imageinfo',
    iiprop: 'url|extmetadata', iiextmetadatafilter: 'Artist|LicenseShortName|LicenseUrl|Credit', format: 'json', formatversion: '2' }).toString();
  const result = await get<{ query?: { pages?: { imageinfo?: { url: string; descriptionurl: string;
    extmetadata?: Record<string, { value?: string }> }[] }[] } }>(commons);
  const info = result.query?.pages?.[0]?.imageinfo?.[0];
  const metadata = info?.extmetadata;
  const author = field(metadata?.Artist?.value?.replace(/<[^>]*>/g, ''), 500);
  const license = field(metadata?.LicenseShortName?.value);
  const licenseUrl = field(metadata?.LicenseUrl?.value, 500);
  if (!info || !author || !license || !/^(?:CC BY(?:-SA)? [234]\.0|CC0|Public domain)$/i.test(license)) return;
  if (/^CC BY/i.test(license) && !/^https?:\/\/creativecommons\.org\/(?:licenses|publicdomain)\//.test(licenseUrl ?? '')) return;
  const bytes = await boundedBody(await checkedFetch(new URL(info.url), signal, mb.agent, commonsHost), maxSource);
  const extension = pictureFormat(bytes);
  if (!extension) return;
  const credit = field(metadata?.Credit?.value?.replace(/<[^>]*>/g, ''), 500);
  return { bytes, extension, attribution: ['아티스트 사진', '파일: ' + name, '저작자: ' + author, '라이선스: ' + license,
    licenseUrl, '출처: ' + info.descriptionurl, credit && '제공: ' + credit].filter(Boolean).join('\n') + '\n' };
}
