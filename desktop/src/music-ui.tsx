import { useEffect, useRef, useState } from 'react';
import { CoverEditor, coverPath, coverSource } from './cover-editor';
import type { MusicCover, MusicDraft, MusicOptions, MusicPreview, MusicTags, Reply, Settings } from './types';

const api = window.desktop;
type Accept = <T>(reply: Reply<T>) => reply is { ok: true; value: T };

export function MusicToggle({ settings, update, disabled = false }: {
  settings: Settings; update: (enabled: boolean, consent: boolean) => Promise<boolean>; disabled?: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  async function change(enabled: boolean, consent = false) {
    if (enabled && !consent && !settings.musicConsent) { setConfirming(true); return; }
    setSaving(true);
    try { if (await update(enabled, consent)) setConfirming(false); }
    finally { setSaving(false); }
  }
  return <div className="music-toggle">
    <label className="update-toggle"><input type="checkbox" checked={settings.musicTagging === true} disabled={disabled || saving}
      onChange={event => { if (confirming) setConfirming(false); else void change(event.target.checked); }} />음악 정보 자동 추가</label>
    {confirming && <div className="music-consent" role="group" aria-label="음악 검색 동의">
      <p>음악을 검색할 때 곡명, 아티스트, 재생 시간이 MusicBrainz에 전송됩니다.</p>
      <div className="row"><button className="sub" disabled={saving} onClick={() => setConfirming(false)}>취소</button>
        <button className="prime" disabled={disabled || saving} onClick={() => void change(true, true)}>동의하고 켜기</button></div>
    </div>}
  </div>;
}

export function savedCover(id: string) { return './saved-cover/' + encodeURIComponent(id); }
const labels: Record<keyof MusicTags, string> = {
  title: '곡 제목', artist: '아티스트', album: '앨범', year: '발매 연도', albumArtist: '앨범 아티스트',
  track: '트랙 번호', genre: '장르', composer: '작곡가',
};
const statusText: Record<MusicPreview['status'], string> = {
  matched: '일치하는 음악 발견', choose: '앨범 판본 선택', unmatched: '정확한 일치 항목 없음', unavailable: '음악 정보 조회 실패',
};

export function MusicEditor({ url, videoId, rowId, quality, initial, disabled, accepted, onChange }: {
  url: string; videoId: string; rowId?: string; quality: string; initial?: MusicOptions; disabled?: boolean;
  accepted: Accept; onChange: (value: MusicOptions) => void;
}) {
  const [choice, setChoice] = useState<MusicOptions>(initial ?? {});
  const [result, setResult] = useState<MusicPreview>();
  const [searching, setSearching] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const [editingCover, setEditingCover] = useState<MusicCover>();
  const [loadingCover, setLoadingCover] = useState(false);
  const editor = useRef(crypto.randomUUID());
  const sequence = useRef(0);
  const choiceRef = useRef(choice);
  const onUpdate = useRef(onChange);
  onUpdate.current = onChange;

  function change(next: MusicOptions) {
    choiceRef.current = next;
    setChoice(next);
    onUpdate.current(next);
  }

  async function lookup(edition?: string) {
    const request = ++sequence.current;
    setSearching(true);
    try {
      const response = await api.musicPreview({ url, edition, id: rowId });
      if (request !== sequence.current) return;
      if (accepted(response)) {
        setResult(response.value);
        const current = choiceRef.current;
        if (edition && response.value.edition !== edition) return;
        if (response.value.status === 'unavailable' && !edition) return;
        const draft = response.value.draft;
        if (current.draft?.cover?.source === 'custom') draft.cover = current.draft.cover;
        else if (!draft.cover && current.cover === 'youtube' && current.draft?.cover?.source === 'youtube') draft.cover = current.draft.cover;
        if (edition) {
          const editedArtist = current.draft?.tags.artist !== undefined && current.draft.tags.artist !== draft.tags.artist;
          // Switching editions replaces release fields and leaves recording edits alone.
          for (const key of ['title', 'artist', 'genre', 'composer'] as const) {
            if (current.draft && current.draft.tags[key] !== undefined) draft.tags[key] = current.draft.tags[key];
          }
          if (editedArtist) draft.artistId = current.draft?.artistId;
        }
        change({ ...current, draft, cover: edition ? undefined : current.cover });
        setImageFailed(false);
      }
    } finally {
      if (request === sequence.current) setSearching(false);
    }
  }

  useEffect(() => {
    if (!initial?.draft) void lookup();
    return () => { sequence.current++; };
  }, [videoId, rowId]);

  const fallback = choice.cover === 'youtube';
  const draft = choice.draft ?? result?.draft;
  const cover = choice.cover === 'none' ? undefined : draft?.cover;
  useEffect(() => {
    if (!fallback || cover) { setLoadingCover(false); return; }
    let active = true;
    setLoadingCover(true);
    void api.musicYoutubeCover({ url, id: rowId }).then(response => {
      if (!active) return;
      const current = choiceRef.current;
      if (response.ok && response.value && current.cover === 'youtube' && !current.draft?.cover) {
        change({ ...current, draft: { ...(current.draft ?? { tags: {} }), cover: response.value } });
      }
    }).finally(() => { if (active) setLoadingCover(false); });
    return () => { active = false; };
  }, [fallback, cover?.key, url, rowId]);
  useEffect(() => {
    const id = editor.current;
    if (cover) void api.musicCoverPins({ editor: id, covers: [cover] });
    return () => { void api.musicCoverPins({ editor: id, covers: [] }); };
  }, [cover]);
  useEffect(() => { setImageFailed(false); }, [cover?.key]);

  function edit(key: keyof MusicTags, value: string) {
    const base: MusicDraft = choice.draft ?? result?.draft ?? { tags: {} };
    const cover = (key === 'artist' || key === 'title' || key === 'album') && base.cover?.source === 'archive' ? undefined : base.cover;
    const artistId = key === 'artist' ? undefined : base.artistId;
    change({ ...choice, portrait: artistId ? choice.portrait : false,
      draft: { tags: { ...base.tags, [key]: value }, cover, artistId } });
  }

  async function customCover() {
    setUploading(true);
    try {
      const response = await api.musicCover();
      if (accepted(response) && response.value) {
        const current = choiceRef.current;
        change({ ...current, cover: undefined, draft: { ...(current.draft ?? { tags: {} }), cover: response.value } });
        setImageFailed(false);
      }
    } finally { setUploading(false); }
  }

  const tags = draft?.tags ?? {};
  const src = cover && coverPath(cover.key);
  const input = (key: keyof MusicTags) => <label key={key}>{labels[key]}<input value={tags[key] ?? ''} maxLength={key === 'year' ? 4 : 256}
    inputMode={key === 'year' || key === 'track' ? 'numeric' : undefined} onChange={event => edit(key, event.target.value)} /></label>;
  return <section className="music-editor" aria-label="음악 정보">
    <div className="row between music-heading"><h3>음악 정보</h3><span className={result?.status === 'matched' ? 'music-match' : 'hint'} role="status">
      {searching ? '음악 정보 검색 중…' : result ? statusText[result.status] : ''}</span></div>
    <div className="music-preview">
      <div className="music-artwork">{src && !imageFailed
        ? <img src={src} alt="앨범 커버" onError={() => setImageFailed(true)} /> : <span aria-hidden="true">♫</span>}</div>
      <div><strong>{tags.title || '곡 제목'}</strong>
        {tags.artist && <p>{tags.artist}</p>}{tags.album && <p>{tags.album}</p>}
        {(tags.year || tags.track) && <p>{[tags.year, tags.track && '트랙 ' + tags.track].filter(Boolean).join(' · ')}</p>}
        <span>MP3 · {quality} kbps</span>
      </div>
    </div>
    <fieldset disabled={disabled || searching || uploading}>
      {Boolean(result?.editions.length) && <label>앨범 판본<select value={result?.edition ?? ''} onChange={event => {
        if (event.target.value) void lookup(event.target.value);
        else {
          const current = choiceRef.current;
          const { album: _album, albumArtist: _artist, year: _year, track: _track, ...remaining } = tags;
          setResult(previous => previous && { ...previous, edition: undefined, status: 'choose' });
          change({ ...current, draft: { tags: remaining, artistId: draft?.artistId, cover: cover?.source === 'custom' ? cover : undefined } });
        }
      }}><option value="">앨범 정보 제외</option>{result?.editions.map(edition => <option value={edition.id} key={edition.id}>
        {[edition.title, edition.date, edition.country, edition.format, edition.track && '트랙 ' + edition.track, edition.editionNote].filter(Boolean).join(' · ')}
      </option>)}</select></label>}
      <div className="music-fields">{input('title')}{input('artist')}{input('album')}{input('year')}</div>
      <details><summary>추가 태그</summary><div className="music-fields">
        {input('albumArtist')}{input('track')}{input('genre')}{input('composer')}
      </div></details>
      <div className="row between music-cover-controls">
        <span>{cover ? coverSource(cover) : loadingCover ? '썸네일 확인 중…' :
          fallback ? '저장 시 사용 가능한 커버 확인' : '앨범 커버 없음'}</span>
        <div className="row">
          {cover && <button className="sub" onClick={() => setEditingCover(cover)}>커버 편집</button>}
          <button className="sub" onClick={() => void customCover()}>커버 변경</button>
          {(src || fallback) && <button className="muted-button" onClick={() => { setEditingCover(undefined); change({ ...choice, cover: 'none' }); }}>커버 제외</button>}</div>
      </div>
      {(!cover || cover.source === 'youtube') && <label className="update-toggle">
        <input type="checkbox" checked={fallback || cover?.source === 'youtube'} onChange={event => {
          setImageFailed(false);
          change({ ...choice, cover: event.target.checked ? 'youtube' : 'none' });
        }} />YouTube 이미지 대체 사용</label>}
      {draft?.artistId && <label className="update-toggle"><input type="checkbox" checked={choice.portrait === true}
        onChange={event => change({ ...choice, portrait: event.target.checked })} />아티스트 사진 별도 저장</label>}
      {(result?.status === 'unavailable' || initial?.draft) && <button className="muted-button" onClick={() => void lookup()}>음악 정보 다시 검색</button>}
    </fieldset>
    {editingCover && <CoverEditor cover={editingCover} onClose={() => setEditingCover(undefined)} onApply={cover => {
      const current = choiceRef.current;
      change({ ...current, cover: undefined, draft: { ...(current.draft ?? { tags: {} }), cover } });
      setEditingCover(undefined);
    }} />}
    <p className="hint">태그를 추가할 때 MP3 오디오를 다시 인코딩하지 않습니다.</p>
  </section>;
}
