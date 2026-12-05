import { useEffect, useId, useRef, useState, type PointerEvent } from 'react';
import { squareBounds } from './cover-crop';
import type { CoverMode, CoverRect, MusicCover } from './types';

const modes: [CoverMode, string][] = [['original', '원본 유지'], ['auto', '자동 여백 제거'],
  ['square', '중앙 정사각형'], ['manual', '수동 크롭']];
const sourceNames = { archive: 'Cover Art Archive', youtube: 'YouTube 썸네일', custom: '선택한 이미지', frame: '영상 프레임' };
const dimensions = (w: number, h: number) => w + ' × ' + h + ' px';
export const coverPath = (key: string) => './music-cover/' + key;
export const coverSource = (cover: MusicCover) => sourceNames[cover.source];

export function CoverEditor({ cover, onApply, onClose }: {
  cover: MusicCover; onApply: (cover: MusicCover) => void; onClose: () => void;
}) {
  const group = useId();
  const editId = useRef(crypto.randomUUID());
  const [mode, setMode] = useState<CoverMode>(cover.mode ?? 'original');
  const [rect, setRect] = useState(cover.rect);
  const [prepared, setPrepared] = useState<{ request: string; cover: MusicCover }>();
  const [error, setError] = useState('');
  const drag = useRef<{ x: number; y: number } | undefined>(undefined);
  const request = JSON.stringify([mode, mode === 'manual' ? rect : null]);
  const current = prepared?.request === request ? prepared.cover : undefined;
  const origin = prepared?.cover.original ?? cover.original;
  const overlay = mode === 'manual' ? rect : current?.rect;

  useEffect(() => {
    let active = true;
    setError('');
    const timer = window.setTimeout(async () => {
      const result = await window.desktop.musicCrop({ cover, mode, rect });
      if (!active) return;
      if (result.ok) setPrepared({ request, cover: result.value });
      else setError(result.error);
    }, mode === 'manual' ? 140 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [cover, request]);
  useEffect(() => {
    const editor = editId.current;
    void window.desktop.musicCoverPins({ editor, covers: prepared ? [cover, prepared.cover] : [cover] });
    return () => { void window.desktop.musicCoverPins({ editor, covers: [] }); };
  }, [cover, prepared]);

  function pixel(event: PointerEvent<SVGSVGElement>) {
    const matrix = event.currentTarget.getScreenCTM();
    if (!origin || !matrix) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    return { x: Math.min(origin.width, Math.max(0, Math.round(point.x))),
      y: Math.min(origin.height, Math.max(0, Math.round(point.y))) };
  }

  function changeRect(event: PointerEvent<SVGSVGElement>) {
    const first = drag.current;
    const next = pixel(event);
    if (!first || !next || first.x === next.x || first.y === next.y) return;
    setRect({ x: Math.min(first.x, next.x), y: Math.min(first.y, next.y), width: Math.abs(first.x - next.x), height: Math.abs(first.y - next.y) });
  }

  function field(key: keyof CoverRect, raw: string) {
    if (!origin || !rect || !raw.trim()) return;
    const value = Math.max(0, Math.min(24000, Math.round(Number(raw))));
    if (!Number.isFinite(value)) return;
    const x = Math.min(origin.width - 1, key === 'x' ? value : rect.x);
    const y = Math.min(origin.height - 1, key === 'y' ? value : rect.y);
    setRect({ x, y, width: Math.min(origin.width - x, Math.max(1, key === 'width' ? value : rect.width)),
      height: Math.min(origin.height - y, Math.max(1, key === 'height' ? value : rect.height)) });
  }
  return <section className="cover-edit" aria-label="앨범 커버 편집">
    <h4>앨범 커버 편집</h4>
    <div className="cover-comparison">
      <figure>
        <div className="cover-canvas">{origin && <svg viewBox={`0 0 ${origin.width} ${origin.height}`}
          className={mode === 'manual' ? 'manual-cover' : undefined} aria-label="원본 커버 이미지" role="img"
          onPointerDown={event => {
            if (mode !== 'manual' || event.button !== 0) return;
            drag.current = pixel(event);
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={changeRect} onPointerUp={event => { changeRect(event); drag.current = undefined; }}
          onPointerCancel={() => { drag.current = undefined; }}>
          <image href={coverPath(origin.key)} width={origin.width} height={origin.height} />
          {overlay && <rect {...overlay} className="cover-crop-outline" vectorEffect="non-scaling-stroke" />}
        </svg>}</div>
        <figcaption>원본 이미지 {origin && <span>{dimensions(origin.width, origin.height)}</span>}</figcaption>
      </figure>
      <figure>
        <div className="cover-canvas">{current ? <img src={coverPath(current.key)} alt="저장될 커버" /> :
          <span role="status">{error ? '미리보기를 표시할 수 없습니다.' : '커버 처리 중…'}</span>}</div>
        <figcaption>저장될 커버 {current?.width && current.height && <span>{dimensions(current.width, current.height)}</span>}</figcaption>
      </figure>
    </div>
    <fieldset className="cover-modes"><legend>이미지 처리 방식</legend>
      {modes.map(([value, label]) => <label key={value}><input type="radio" name={group} checked={mode === value}
        disabled={value === 'manual' && !origin} onChange={() => {
          if (value === 'manual' && origin && !rect) setRect(current?.rect ?? squareBounds(origin.width, origin.height));
          setMode(value);
        }} />{label}</label>)}
    </fieldset>
    {mode === 'manual' && rect && <div className="cover-coordinates">
      {([['x', '왼쪽'], ['y', '위'], ['width', '너비'], ['height', '높이']] as const).map(([key, label]) =>
        <label key={key}>{label} (px)<input type="number" min={key === 'width' || key === 'height' ? 1 : 0} step={1}
          value={rect[key]} onChange={event => field(key, event.target.value)} /></label>)}
    </div>}
    {error && <p role="alert">{error}</p>}
    <div className="row between cover-footer">
      <span>{coverSource(cover)}</span>
      <div className="row">
        <button className="muted-button" onClick={onClose}>취소</button>
        <button className="sub" onClick={() => { setMode(cover.mode ?? 'original'); setRect(cover.rect); }}>초기화</button>
        <button className="prime" disabled={!current} onClick={() => { if (current) onApply(current); }}>커버 적용</button>
      </div>
    </div>
  </section>;
}
