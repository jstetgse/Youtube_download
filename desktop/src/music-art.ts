import { nativeImage } from 'electron';
import { createHash } from 'node:crypto';
import { lstat, mkdir, readdir, readFile, rename, rm, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { boundedBody, checkedFetch, field, imageKey, mbid, type MusicBrainz } from './music';
import type { MusicCover } from './types';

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

export class MusicArt {
  private readonly keys = new Map<string, MusicCover>();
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
      if (!stat.isFile() || stat.size > maxCover) return;
      const bytes = await readFile(path);
      const now = new Date();
      void utimes(path, now, now).catch(() => {});
      return bytes;
    } catch { return; }
  }

  private async prune(incoming: number, all = false, keep?: string) {
    const pinned = this.protectedKeys();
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

  private async store(data: Buffer, source: MusicCover['source']) {
    if (!pictureFormat(data)) throw new Error('Unsupported picture');
    const image = nativeImage.createFromBuffer(data);
    if (image.isEmpty()) throw new Error('Invalid picture');
    const { width, height } = image.getSize();
    if (width * height > 36_000_000) throw new Error('Picture too large');
    const options = width >= height ? { width: 500 } : { height: 500 };
    const jpg = (Math.max(width, height) > 500 ? image.resize({ ...options, quality: 'best' }) : image).toJPEG(88);
    if (!jpg.length || jpg.length > maxCover) throw new Error('Invalid cover size');
    const key = createHash('sha256').update(jpg).digest('hex');
    return this.serial(async (): Promise<MusicCover> => {
      await mkdir(this.folder, { recursive: true });
      const name = key + '.jpg';
      const path = join(this.folder, name);
      if (!await this.read(key)) {
        await this.prune(jpg.length, false, name);
        await writeFile(path, jpg, { flag: 'wx' });
      }
      return { key, source };
    });
  }

  custom(path: string) { return readPicture(path).then(data => this.store(data, 'custom')); }

  private async remote(url: URL, source: MusicCover['source'], allowed: (host: string) => boolean, signal: AbortSignal) {
    await this.loadIndex();
    signal.throwIfAborted();
    const known = this.keys.get(url.href);
    if (known && await this.read(known.key)) return known;
    const data = await boundedBody(await checkedFetch(url, signal, this.agent, allowed), maxSource);
    signal.throwIfAborted();
    const result = await this.store(data, source);
    await this.serial(async () => {
      if (this.keys.size >= 512) this.keys.delete(this.keys.keys().next().value!);
      this.keys.set(url.href, result);
      await this.saveIndex().catch(() => {});
    });
    return result;
  }

  archive(id: string, signal: AbortSignal) {
    if (!mbid.test(id)) throw new Error('Invalid release');
    return this.remote(new URL('https://coverartarchive.org/release/' + id + '/front-500'), 'archive', archiveHost, signal);
  }

  youtube(id: string, signal: AbortSignal) {
    if (!/^[\w-]{11}$/.test(id)) throw new Error('Invalid video');
    return this.remote(new URL('https://i.ytimg.com/vi/' + id + '/hqdefault.jpg'), 'youtube', host => host === 'i.ytimg.com', signal);
  }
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
