import { rm, stat, writeFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { freeSpace } from './media';
import { MusicBrainz } from './music';
import { artistPortrait, MusicArt } from './music-art';
import { tagMp3 } from './music-tags';
import type { Analyzed } from './tools';
import type { MusicOptions, MusicPreview, SavedMusic } from './types';

export class MusicJobs {
  readonly art: MusicArt;
  private readonly brainz: MusicBrainz;

  constructor(folder: string, agent: string, protectedKeys: () => ReadonlySet<string>) {
    this.art = new MusicArt(folder, agent, protectedKeys);
    this.brainz = new MusicBrainz(agent);
  }

  async preview(analysis: Analyzed, signal: AbortSignal, edition?: string): Promise<MusicPreview> {
    const result = await this.brainz.preview(analysis, signal, edition);
    if (result.edition) result.draft.cover = await this.art.archive(result.edition, signal).catch(() => undefined);
    return result;
  }

  begin(analysis: Analyzed, options: MusicOptions, parent: AbortSignal) {
    const stop = new AbortController();
    const signal = AbortSignal.any([stop.signal, parent, AbortSignal.timeout(8000)]);
    const task = (async () => {
      const preview = options.draft ? undefined : await this.preview(analysis, signal);
      const draft = options.draft ?? preview!.draft;
      const tags = draft.tags;
      const picture = options.cover === 'none' ? undefined : options.cover === 'youtube'
        ? await this.art.youtube(analysis.video.id, signal).catch(() => undefined) : draft.cover;
      const wantsCover = options.cover !== 'none' && Boolean(draft.cover || options.cover === 'youtube');
      const portraitTask = options.portrait && draft.artistId
        ? artistPortrait(draft.artistId, this.brainz, signal).catch(() => undefined) : undefined;
      const cover = picture && await this.art.read(picture.key);
      return { tags, cover, wantsCover, status: preview?.status, portraitTask };
    })().catch(() => undefined);
    return { task, stop };
  }

  async finish(input: string, folder: string, ffmpeg: string, request: ReturnType<MusicJobs['begin']>, parent: AbortSignal) {
    const wait = new AbortController();
    const timeout = delay(2000, undefined, { signal: AbortSignal.any([wait.signal, parent]), ref: false });
    const music = await Promise.race([request.task, timeout]).finally(() => wait.abort());
    parent.throwIfAborted();
    if (!music) {
      request.stop.abort();
      return { path: input, summary: { notice: '음악 정보를 제시간에 가져오지 못해 MP3만 저장했습니다.' } as SavedMusic };
    }
    const { tags, cover, status, wantsCover, portraitTask } = music;
    const notice = wantsCover && !cover ? '선택한 커버를 가져오지 못했습니다.' :
      status === 'choose' ? '앨범 판본이 여러 개여서 확인된 곡 정보만 저장했습니다.' :
        status === 'unmatched' || status === 'unavailable' ? '정식 음악 정보를 확인하지 못했습니다.' : undefined;
    try {
      if (Object.values(tags).some(Boolean) || cover) await freeSpace(folder, (await stat(input)).size + (cover?.length ?? 0));
      const path = await tagMp3(ffmpeg, input, folder, tags, cover, parent);
      const summary: SavedMusic = { title: tags.title, artist: tags.artist, cover: Boolean(cover), notice };
      return { path, summary, portraitTask };
    } catch {
      parent.throwIfAborted();
      return { path: input, summary: { notice: '음악 정보를 삽입하지 못해 MP3만 저장했습니다.' } as SavedMusic, portraitTask };
    }
  }
}

export async function savePortrait(path: string, portrait: NonNullable<Awaited<ReturnType<typeof artistPortrait>>>) {
  const stem = path.slice(0, -extname(path).length) + ' - artist';
  for (let index = 0; index < 100; index++) {
    const prefix = stem + (index ? ' (' + index + ')' : '');
    const image = prefix + '.' + portrait.extension;
    const credit = prefix + '.txt';
    let wroteImage = false;
    try {
      await writeFile(image, portrait.bytes, { flag: 'wx' });
      wroteImage = true;
      await writeFile(credit, portrait.attribution, { flag: 'wx' });
      return;
    } catch (error) {
      if (wroteImage) await rm(image, { force: true }).catch(() => {});
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
  throw new Error('No available artist image filename');
}
