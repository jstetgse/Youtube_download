import { memo, useEffect, useState } from 'react';
import type { MusicOptions, QueueCommand, QueueMedia, QueueProgress, QueueRow, QueueState, Reply } from './types';
import { MusicEditor, savedCover } from './music-ui';

const api = window.desktop;
const status = { waiting: '대기 중', running: '진행 중', done: '저장 완료', failed: '실패', cancelled: '취소됨', interrupted: '중단됨' };
type Accept = <T>(reply: Reply<T>) => reply is { ok: true; value: T };
type JobLabels = { phases: Record<string, string>; time: (seconds: number) => string };
const filters = [
  ['all', '전체'], ['running', '진행 중'], ['waiting', '대기 중'], ['done', '완료'], ['failed', '실패'],
] as const;
type Filter = typeof filters[number][0];

export function useQueue() {
  const [state, setState] = useState<QueueState>({ revision: -1, rows: [], enabled: false, blocked: false });
  useEffect(() => {
    const receive = (value: QueueState) => setState(old => old.revision > value.revision ? old : value);
    const unsubscribe = api.onQueue(receive);
    void api.queueState().then(reply => {
      if (reply.ok) {
        const { active: _active, ...value } = reply.value;
        receive(value);
      }
    });
    return unsubscribe;
  }, []);
  return state;
}

const ActiveRow = memo(function ActiveRow({ row, phases, time, cancel }: JobLabels & { row: QueueRow; cancel: () => void }) {
  const [progress, setProgress] = useState<QueueProgress>();
  useEffect(() => {
    const unsubscribe = api.onQueueProgress(next => { if (next.id === row.id) setProgress(next); });
    void api.queueState().then(reply => {
      if (reply.ok) {
        const current = reply.value.active;
        if (current?.id === row.id) setProgress(previous => previous ?? current);
      }
    });
    return unsubscribe;
  }, [row.id]);
  const job = progress?.job;
  const phase = job ? phases[job.phase] ?? status.running : '작업 준비 중';
  const finalizing = job && ['done', 'failed', 'cancelled'].includes(job.phase);
  return <li className="queue-item active-item">
    <div className="row between queue-item-line">
      <RowMedia row={row} title={progress?.title} media={progress?.media ?? row.media} time={time} />
      <button className="sub" disabled={Boolean(finalizing)} onClick={cancel}>취소</button>
    </div>
    <div className="row between queue-job-status">
      <span role="status">{phase}</span>
      {job?.progress != null && <span>{Math.round(job.progress)}%</span>}
    </div>
    <progress max={100} value={job?.progress ?? undefined} aria-label={phase} />
    {job && <p className="queue-timing">경과 {time(job.elapsed)}{job.eta != null && !finalizing && ' · 남은 시간 ' + time(job.eta)}{job.speed && ' · ' + job.speed}</p>}
    {job?.notice && <p className="queue-timing">{job.notice}</p>}
  </li>;
});

function quality(row: QueueRow, media?: QueueMedia) {
  if (row.format === 'mp4' && media?.output && (row.status === 'running' || row.status === 'done')) {
    const { height, fps, hdr } = media.output;
    const rate = fps ? (Math.abs(fps - Math.round(fps)) < .01 ? Math.round(fps) : Number(fps.toFixed(2))) : undefined;
    return 'MP4 · ' + (row.status === 'done' ? '저장 ' : '출력 ') + height + 'p' + (rate ? ' · ' + rate + ' FPS' : '') + (hdr ? ' · HDR' : '');
  }
  const value = row.format === 'mp3' ? row.quality + ' kbps' : row.quality === 'best' ? '최고 가용 화질' : row.quality + 'p';
  return row.format.toUpperCase() + ' · ' + (row.format === 'mp3' && row.status === 'done' ? '저장 ' : '선택 ') + value;
}

function RowMedia({ row, media, title, time }: { row: QueueRow; media?: QueueMedia; title?: string; time: JobLabels['time'] }) {
  const [thumbnailFailed, setThumbnailFailed] = useState(false);
  const caption = row.item?.music?.title || row.music?.draft?.tags.title || media?.title || title || row.title || row.item?.name || row.videoId;
  const artist = row.item?.music?.artist || row.music?.draft?.tags.artist || media?.channel;
  const art = row.item?.music?.cover ? savedCover(row.item.id) :
    row.music?.cover !== 'none' && row.music?.draft?.cover ? './music-cover/' + row.music.draft.cover.key : undefined;
  const showThumbnail = Boolean(media && !thumbnailFailed && /^[\w-]{11}$/.test(row.videoId));
  return <div className="queue-media">
    <div className="queue-thumbnail" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        {row.format === 'mp3' ? <path d="M9 18V6l11-2v12M9 18a3 2 0 1 1-6 0 3 2 0 0 1 6 0Zm11-2a3 2 0 1 1-6 0 3 2 0 0 1 6 0Z" /> : <path d="M4 5h16v14H4zM10 9l5 3-5 3z" />}
      </svg>
      {(art || showThumbnail) && !thumbnailFailed && <img alt="" loading="lazy" decoding="async" src={art ?? 'https://i.ytimg.com/vi/' + row.videoId + '/mqdefault.jpg'}
        onError={() => setThumbnailFailed(true)} />}
    </div>
    <div className="queue-identity">
      <strong title={caption}>{caption}</strong>
      <p>{quality(row, media)}{row.status !== 'running' && <span className={'queue-label ' + row.status}>{status[row.status]}</span>}</p>
      {(media || artist) && <p className="queue-channel" title={artist}>{artist}{artist && media && ' · '}{media && time(media.duration)}</p>}
    </div>
  </div>;
}

export function QueuePanel({ state, phases, time, accepted, needsUpdate }: JobLabels & {
  state: QueueState; accepted: Accept; needsUpdate: boolean;
}) {
  const [acting, setActing] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [editing, setEditing] = useState<{ id: string; music: MusicOptions }>();
  const active = state.rows.find(row => row.status === 'running');
  const waiting = state.rows.filter(row => row.status === 'waiting');
  const terminal = state.rows.filter(row => row.status !== 'running' && row.status !== 'waiting').reverse();
  const complete = terminal.filter(row => row.status === 'done').length;
  const failed = (row: QueueRow) => row.status === 'failed' || row.status === 'interrupted';
  const counts = { all: state.rows.length, running: active ? 1 : 0, waiting: waiting.length, done: complete, failed: terminal.filter(failed).length };
  const show = (status: Filter) => filter === 'all' || filter === status;
  async function command(value: QueueCommand) {
    setActing(true);
    try { accepted(await api.queueCommand(value)); } finally { setActing(false); }
  }
  const disabled = acting || state.blocked;
  return <section className="queue-panel" aria-labelledby="queue-heading">
    <div className="row between queue-heading">
      <h2 id="queue-heading">다운로드 목록</h2>
      {state.enabled && (waiting.length > 0 || active) ?
        <button className="sub" disabled={disabled} onClick={() => void command({ action: 'pause' })}>다음 작업부터 멈춤</button> :
        <button className="sub" disabled={disabled || needsUpdate || !waiting.length} onClick={() => void command({ action: 'resume' })}>대기열 시작</button>}
    </div>
    <div className="queue-filters" role="group" aria-label="작업 상태 필터">
      {filters.map(([key, label]) => <button key={key} type="button" aria-pressed={filter === key}
        onClick={() => setFilter(key)}>{label} <span>{counts[key]}</span></button>)}
    </div>
    {state.issue && <p className="queue-error" role="status">{state.issue}</p>}
    {!counts[filter] && <p className="queue-empty">{filter === 'all' ? '등록된 작업이 없습니다.' : '이 상태의 작업이 없습니다.'}</p>}
    <ul className="queue-list">
      {active && show('running') && <ActiveRow key={active.id} row={active} phases={phases} time={time} cancel={() => void command({ action: 'cancel', id: active.id })} />}
      {show('waiting') && waiting.map((row, i) => <li className="queue-item" key={row.id}>
        <div className="queue-item-line row between">
          <RowMedia row={row} media={row.media} time={time} />
          <div className="row queue-row-actions">
            {row.music && editing?.id !== row.id && <button className="sub" disabled={disabled}
              onClick={() => setEditing({ id: row.id, music: row.music! })}>음악 정보</button>}
            <button className="sub queue-arrow" disabled={disabled || i === 0} title="위로 이동" aria-label={row.videoId + ' 위로 이동'} onClick={() => void command({ action: 'up', id: row.id })}>↑</button>
            <button className="sub queue-arrow" disabled={disabled || i + 1 === waiting.length} title="아래로 이동" aria-label={row.videoId + ' 아래로 이동'} onClick={() => void command({ action: 'down', id: row.id })}>↓</button>
            <button className="muted-button" disabled={disabled} onClick={() => void command({ action: 'remove', id: row.id })}>제거</button>
          </div>
        </div>
        {row.music && editing?.id === row.id && <>
          <MusicEditor key={row.id} url="" rowId={row.id} videoId={row.videoId} quality={row.quality}
            initial={row.music} disabled={disabled} accepted={accepted} onChange={music => setEditing({ id: row.id, music })} />
          <div className="row music-queue-actions">
            <button className="sub" onClick={() => setEditing(undefined)}>닫기</button>
            <button className="muted-button" disabled={disabled} onClick={async () => {
              if (accepted(await api.musicQueueEdit({ id: row.id, music: null }))) setEditing(undefined);
            }}>이 작업의 태그 제외</button>
            <button className="prime" disabled={disabled} onClick={async () => {
              if (accepted(await api.musicQueueEdit(editing))) setEditing(undefined);
            }}>음악 정보 저장</button>
          </div>
        </>}
      </li>)}
      {terminal.filter(row => filter === 'all' || (filter === 'done' && row.status === 'done') || (filter === 'failed' && failed(row)))
        .map(row => <li className="queue-item" key={row.id}>
        <div className="queue-item-line row between">
          <RowMedia row={row} media={row.media} time={time} />
          <div className="row queue-row-actions">
            {row.item && <button className="sub" onClick={async () => { accepted(await api.reveal(row.item!.id)); }}>폴더 열기</button>}
            {row.status !== 'done' && <button className="sub" disabled={disabled} onClick={() => void command({ action: 'retry', id: row.id })}>재시도</button>}
            <button className="muted-button" disabled={disabled} onClick={() => void command({ action: 'remove', id: row.id })}>제거</button>
          </div>
        </div>
        {row.error && <p className="queue-error">{row.error}</p>}
        {row.item?.music?.notice && <p className="queue-timing">{row.item.music.notice}</p>}
        {row.detail && <details><summary>오류 상세 정보</summary><pre>{row.detail}</pre><button className="sub" onClick={async () => { accepted(await api.copy(row.error + '\n' + row.detail)); }}>복사</button></details>}
      </li>)}
    </ul>
  </section>;
}
