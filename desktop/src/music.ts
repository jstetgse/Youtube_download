import { setTimeout as delay } from 'node:timers/promises';
import type { Analyzed } from './tools';
import type { MusicCover, MusicDraft, MusicEdition, MusicOptions, MusicPreview, MusicTags, SavedMusic } from './types';
import { boundedRect } from './cover-crop';

export const mbid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const imageKey = /^[0-9a-f]{64}$/;
export const tagFields = ['title', 'artist', 'album', 'albumArtist', 'year', 'track', 'genre', 'composer'] as const;

export function musicCover(value: unknown): MusicCover | undefined {
  if (!value || typeof value !== 'object') return;
  const { key, source, original, width, height, rect, mode } = value as MusicCover;
  if (typeof key !== 'string' || !imageKey.test(key) || !['archive', 'youtube', 'custom', 'frame'].includes(source)) return;
  const size = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0 && n <= 24000;
  const origin = original && typeof original.key === 'string' && imageKey.test(original.key) &&
    size(original.width) && size(original.height) ? { key: original.key, width: original.width, height: original.height } : undefined;
  return { key, source, original: origin, width: size(width) ? width : undefined, height: size(height) ? height : undefined,
    rect: origin ? boundedRect(rect, origin.width, origin.height) : undefined,
    mode: mode && ['original', 'auto', 'square', 'manual'].includes(mode) ? mode : undefined };
}

export function field(value: unknown, max = 256) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) || undefined : undefined;
}

export function musicOptions(value: unknown): MusicOptions | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const { draft, cover, portrait } = value as MusicOptions;
  if ((cover !== undefined && cover !== 'none' && cover !== 'youtube') || (portrait !== undefined && typeof portrait !== 'boolean')) return;
  if (draft === undefined) return { cover, portrait };
  if (!draft || typeof draft !== 'object' || !draft.tags || typeof draft.tags !== 'object') return;
  const tags: MusicTags = {};
  for (const key of tagFields) {
    const text = field(draft.tags[key]);
    if (text && (key !== 'year' || /^\d{4}$/.test(text)) && (key !== 'track' || /^\d{1,4}(?:\/\d{1,4})?$/.test(text))) tags[key] = text;
  }
  return { cover, portrait, draft: { tags, cover: musicCover(draft.cover),
  artistId: typeof draft.artistId === 'string' && mbid.test(draft.artistId) ? draft.artistId : undefined } };
}

export function savedMusic(value: unknown): SavedMusic | undefined {
  if (!value || typeof value !== 'object') return;
  const { title, artist, cover, notice } = value as SavedMusic;
  return { title: field(title), artist: field(artist), cover: cover === true, notice: field(notice) };
}

type Credit = { name?: string; joinphrase?: string; artist?: { id?: string; name?: string } };
type Track = { number?: string; position?: number; recording?: { id?: string }; 'artist-credit'?: Credit[] };
type Release = { id: string; title: string; date?: string; country?: string; status?: string; disambiguation?: string;
  'artist-credit'?: Credit[]; 'release-group'?: { 'secondary-types'?: string[] }; media?: {
    format?: string; tracks?: Track[]; track?: Track[];
  }[] };
type Recording = { id: string; title: string; length?: number; disambiguation?: string; video?: boolean; releases?: Release[];
  'artist-credit'?: Credit[]; genres?: { name: string; count: number }[];
  relations?: { type?: string; work?: { relations?: { type?: string; artist?: { name: string }; 'target-credit'?: string }[] } }[] };
type RecordingSearch = { count: number; recordings: Recording[] };
type Releases = { 'release-count': number; releases: Release[] };

const normalized = (value = '') => value.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{S}\s]+/gu, ' ').trim();
const artistKey = (value = '') => normalized(value.replace(/\b(?:feat(?:uring)?|ft|and|with|x)\b/gi, ' '));
const variant = /\b(?:live|remix(?:ed)?|mix|cover|remaster(?:ed)?|acoustic|instrumental|karaoke|demo|sped up|slowed|edit|re recording)\b|ライヴ|ライブ|リミックス|カバー|リマスター|라이브|리믹스|커버|리마스터/gi;
const version = (value = '') => [...new Set(normalized(value).match(variant) ?? [])].map(word =>
  /remaster|リマスター|리마스터/.test(word) ? 'remaster' :
    /remix|リミックス|리믹스/.test(word) ? 'remix' :
      /cover|カバー|커버/.test(word) ? 'cover' : /live|ライブ|ライヴ|라이브/.test(word) ? 'live' : word).sort().join('|');
const releaseVersion = (title: string) => version((normalized(title).match(/\b(?:remaster(?:ed)?|deluxe|expanded|anniversary|live|remix)\b.*$/i) ?? [])[0]);
const credits = (items: Credit[] = []) => field(items.map(item => (item.name || item.artist?.name || '') + (item.joinphrase || '')).join(''));
const matchingTitle = (title = '') => normalized(title.replace(/\s*[(\[]\s*(?:official (?:music )?(?:video|audio)|lyrics?|lyric video|visualizer|HD|4K)\s*[)\]]\s*$/gi, ''));

function sourceHint(analysis: Analyzed) {
  const raw = analysis.music;
  const parts = analysis.video.title.split(/\s+[-–—]\s+/);
  const inferred = parts.length === 2 && parts.every(part => part.trim().length > 0);
  const title = raw?.track ?? (inferred ? parts[1] : undefined);
  const artist = raw?.artist ?? (inferred ? parts[0] : undefined);
  const proven: MusicTags = raw?.track && raw.artist ? { title: raw.track, artist: raw.artist } : {};
  return { title: field(title), artist: field(artist), album: raw?.album, proven,
    editionSignal: version(analysis.video.title) || version(title) };
}

function recordingCandidates(analysis: Analyzed, search: RecordingSearch) {
  const { title, artist, editionSignal } = sourceHint(analysis);
  if (!title || !artist) return [];
  return search.recordings.filter(item => mbid.test(item.id) && item.video !== true &&
    matchingTitle(title) === matchingTitle(item.title) && artistKey(artist) === artistKey(credits(item['artist-credit'])) &&
    Number.isFinite(item.length) && Math.abs(item.length! - analysis.video.duration * 1000) <= 5000 &&
    editionSignal === version(item.title + ' ' + (item.disambiguation ?? '')));
}

export function matchRecording(analysis: Analyzed, search: RecordingSearch, candidates = recordingCandidates(analysis, search)) {
  return candidates.length === 1 && search.count <= search.recordings.length ? candidates[0] : undefined;
}

function editionLabel(release: Release, recordingId: string): MusicEdition {
  const { id, title, date, country, media } = release;
  const medium = media?.find(item => item.tracks?.some(track => track.recording?.id === recordingId));
  const track = medium?.tracks?.find(item => item.recording?.id === recordingId) ?? media?.find(item => item.track?.length)?.track?.[0];
  return { id, title, date, country, format: medium?.format ?? media?.[0]?.format, editionNote: field(release.disambiguation, 96),
    track: track ? (/^\d+$/.test(track.number ?? '') ? track.number : track.position ? String(track.position) : undefined) : undefined };
}

export async function checkedFetch(url: URL, signal: AbortSignal, agent: string, allowed: (host: string) => boolean) {
  for (let count = 0; count <= 4; count++) {
    if (url.protocol === 'http:' && allowed(url.hostname) && !url.port) url = new URL(url.toString().replace(/^http:/, 'https:'));
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !allowed(url.hostname)) throw new Error('Unexpected provider address');
    const response = await fetch(url, { signal, redirect: 'manual', headers: { 'User-Agent': agent } });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    void response.body?.cancel().catch(() => {});
    const address = response.headers.get('location');
    if (!address) break;
    url = new URL(address, url);
  }
  throw new Error('Invalid provider redirect');
}

export async function boundedBody(response: Response, limit: number) {
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit) {
    void response.body?.cancel().catch(() => {});
    throw new Error('Provider response unavailable');
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) return Buffer.concat(chunks, bytes);
      bytes += next.value.length;
      if (bytes > limit) throw new Error('Provider response too large');
      chunks.push(next.value);
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}

const term = (value: string) => '"' + value.replace(/["\\]/g, '\\$&') + '"';
const fallback = (analysis: Analyzed, status: MusicPreview['status']): MusicPreview =>
  ({ draft: { tags: sourceHint(analysis).proven }, status, editions: [] });

export class MusicBrainz {
  private next = 0;
  private tail = Promise.resolve();
  private readonly cache = new Map<string, { expires: number; value: unknown }>();
  private readonly requests = new Map<string, { done: Promise<unknown>; stop: AbortController; clients: number }>();

  constructor(readonly agent: string) {}

  async get<T>(entity: string, params: Record<string, string>, signal: AbortSignal): Promise<T> {
    signal.throwIfAborted();
    const url = new URL('https://musicbrainz.org/ws/2/' + entity);
    url.search = new URLSearchParams({ ...params, fmt: 'json' }).toString();
    const key = url.href;
    const cached = this.cache.get(key);
    this.cache.delete(key);
    if (cached && cached.expires > Date.now()) {
      this.cache.set(key, cached);
      return cached.value as T;
    }
    let shared = this.requests.get(key);
    if (!shared || shared.stop.signal.aborted) {
      const stop = new AbortController();
      const jobSignal = AbortSignal.any([stop.signal, AbortSignal.timeout(8000)]);
      const fetchValue = async (canRetry = true): Promise<unknown> => {
        await delay(Math.max(0, this.next - performance.now()), undefined, { signal: jobSignal });
        this.next = performance.now() + 1050;
        const response = await checkedFetch(url, jobSignal, this.agent, host => host === 'musicbrainz.org');
        if (response.status === 429 || response.status === 503) {
          const retry = response.headers.get('retry-after');
          const wait = !retry ? 1500 : /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - Date.now();
          const waitMs = Number.isFinite(wait) ? Math.max(1100, wait) : 1500;
          this.next = Math.max(this.next, performance.now() + waitMs);
          if (canRetry && waitMs <= 2500) {
            void response.body?.cancel().catch(() => {});
            return fetchValue(false);
          }
        }
        const value: unknown = JSON.parse((await boundedBody(response, 2 * 1024 * 1024)).toString());
        if (this.cache.size >= 128) this.cache.delete(this.cache.keys().next().value!);
        this.cache.set(key, { expires: Date.now() + 86400_000, value });
        return value;
      };
      const done = this.tail.then(() => fetchValue());
      this.tail = done.then(() => {}, () => {});
      shared = { done, stop, clients: 0 };
      this.requests.set(key, shared);
      const entry = shared;
      void done.finally(() => { if (this.requests.get(key) === entry) this.requests.delete(key); }).catch(() => {});
    }
    const request = shared;
    request.clients++;
    let abort: () => void = () => {};
    try {
      return await Promise.race([request.done as Promise<T>, new Promise<never>((_, reject) => {
        abort = () => reject(signal.reason);
        signal.addEventListener('abort', abort, { once: true });
        if (signal.aborted) abort();
      })]);
    } finally {
      signal.removeEventListener('abort', abort);
      if (--request.clients === 0) request.stop.abort();
    }
  }

  async preview(analysis: Analyzed, signal: AbortSignal, edition?: string): Promise<MusicPreview> {
    const input = sourceHint(analysis);
    if (!input.title || !input.artist) return fallback(analysis, 'unmatched');
    const expected = Math.round(analysis.video.duration * 1000);
    const title = input.title.replace(/\s*[(\[]\s*(?:official (?:music )?(?:video|audio)|lyrics?|lyric video|visualizer|HD|4K)\s*[)\]]\s*$/gi, '');
    try {
      const query = 'recording:' + term(title) + ' AND artist:' + term(input.artist) +
        ' AND dur:[' + Math.max(0, expected - 5000) + ' TO ' + (expected + 5000) + ']';
      const search = await this.get<RecordingSearch>('recording', { query, limit: '25' }, signal);
      const candidates = recordingCandidates(analysis, search);
      const related = new Map<string, { recording: Recording; release: Release }>();
      const conflicting = new Set<string>();
      for (const candidate of candidates) {
        for (const release of candidate.releases ?? []) {
          if (!mbid.test(release.id) || release.status !== 'Official') continue;
          const previous = related.get(release.id);
          if (previous && previous.recording.id !== candidate.id) conflicting.add(release.id);
          related.set(release.id, { recording: candidate, release });
        }
      }
      for (const id of conflicting) related.delete(id);
      const recording = matchRecording(analysis, search, candidates) ?? (edition ? related.get(edition)?.recording : undefined);
      const relatedEditions = [...related.values()]
        .sort((a, b) => Number(normalized(b.release.title) === normalized(input.album)) - Number(normalized(a.release.title) === normalized(input.album)) ||
          (a.release.date ?? '9999').localeCompare(b.release.date ?? '9999'))
        .slice(0, 60)
        .map(({ recording, release }) => editionLabel(release, recording.id));
      if (!recording) return relatedEditions.length
        ? { ...fallback(analysis, 'choose'), editions: relatedEditions } : fallback(analysis, 'unmatched');
      const firstCredit = recording['artist-credit']?.[0]?.artist?.id;
      const draft: MusicDraft = { tags: { title: field(recording.title), artist: credits(recording['artist-credit']) },
        artistId: firstCredit && mbid.test(firstCredit) ? firstCredit : undefined };
      const explicit = edition && related.get(edition)?.recording.id === recording.id;
      const listing = explicit ? undefined : await this.get<Releases>('release', {
        recording: recording.id, status: 'official', inc: 'artist-credits+release-groups+media', limit: '100',
      }, signal).catch(() => undefined);
      const releases = (listing?.releases ?? recording.releases ?? []).filter(release => mbid.test(release.id) && release.status === 'Official');
      const versionsMatch = (release: Release) => releaseVersion(release.title + ' ' + (release.disambiguation ?? '')) === releaseVersion(input.album ?? '') &&
        !(release['release-group']?.['secondary-types'] ?? []).some(type => /^(live|remix|compilation)$/i.test(type) && !version(input.album ?? ''));
      const named = input.album ? releases.filter(release => normalized(input.album) === normalized(release.title) && versionsMatch(release)) : [];
      const full = listing && listing['release-count'] <= listing.releases.length;
      const automatic = !full ? undefined : input.album ? (named.length === 1 ? named[0]?.id : undefined) :
        releases.length === 1 && versionsMatch(releases[0]) ? releases[0].id : undefined;
      const selected = edition ? releases.find(release => release.id === edition)?.id ?? related.get(edition)?.release.id : automatic;
      const ordered = [...releases].sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999') || a.id.localeCompare(b.id));
      const editions = [...new Map([...relatedEditions, ...ordered.map(release => editionLabel(release, recording.id))]
        .map(entry => [entry.id, entry])).values()];
      const [details, extra] = await Promise.all([
        selected && this.get<Release>('release/' + selected, { inc: 'recordings+artist-credits+media' }, signal).catch(() => undefined),
        this.get<Recording>('recording/' + recording.id, { inc: 'genres+work-rels+work-level-rels+artist-rels' }, signal).catch(() => undefined),
      ]);
      const genre = [...(extra?.genres ?? [])].sort((a, b) => b.count - a.count)[0]?.name;
      const composers = extra?.relations?.flatMap(relation => relation.type === 'performance'
        ? (relation.work?.relations ?? []).filter(item => item.type === 'composer').map(item => item['target-credit'] || item.artist?.name) : []) ?? [];
      draft.tags.genre = field(genre);
      draft.tags.composer = field([...new Set(composers.filter(Boolean))].join(', '));
      if (details && details.media?.some(medium => medium.tracks?.some(track => track.recording?.id === recording.id))) {
        const item = editionLabel(details, recording.id);
        draft.tags.album = field(item.title);
        draft.tags.albumArtist = credits(details['artist-credit']);
        draft.tags.year = item.date?.match(/^\d{4}/)?.[0];
        draft.tags.track = item.track;
        return { draft, editions: [item, ...editions.filter(entry => entry.id !== item.id).slice(0, 59)], edition: item.id, status: 'matched' };
      }
      return { draft, editions: editions.slice(0, 60), status: editions.length ? 'choose' : listing ? 'matched' : 'unavailable' };
    } catch {
      return fallback(analysis, 'unavailable');
    }
  }
}
