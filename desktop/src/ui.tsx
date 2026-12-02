import { useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import type { Format, Job, Mp4Mode, RecordItem, Reply, Settings, Theme, UpdateState, Video } from './types';
import './ui.css';

const api = window.desktop;
type Tab = 'youtube' | 'file' | 'history' | 'settings';
const labels = { youtube: '유튜브 다운로드', file: '파일 변환', history: '다운로드 기록', settings: '설정' };
const symbols = {
  wave: 'M3 12h4l3-6 4 12 3-8 2 2h2',
  youtube: 'm9 6 10 6-10 6zM3 4h18v16H3z',
  file: 'M4 6h16v12H4zM8 6v12m8-12v12',
  history: 'M3 11a9 9 0 1 1 2 7M3 5v6h6m3-5v6l3 2',
  settings: 'M4 6h16M4 12h16M4 18h16M8 4v4m8 2v4m-7 2v4',
  folder: 'M3 7h7l2 2h9v10H3z',
  down: 'M12 3v12m-4-4 4 4 4-4M4 18v3h16v-3',
};
function Icon({ name }: { name: keyof typeof symbols }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" width="19" height="19" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" fill="none"><path d={symbols[name]} /></svg>;
}
const phases: Record<string, string> = {
  preparing: '작업 준비 중', analyzing: '영상 분석 중', receiving: '다운로드 중', merging: '영상 및 음원 병합 중',
  checking_gpu: 'GPU 인코더 확인 중', encoding_video: '영상 재인코딩 중', encoding_audio: '음원 변환 중',
  encoding_both: '영상 재인코딩 및 음원 변환 중',
  probing: '파일 검사 중', converting: '파일 변환 중', saving: '결과 저장 중', done: '저장 완료', cancelled: '작업 취소됨', failed: '작업 실패',
};
function time(seconds: number) {
  if (!Number.isFinite(seconds)) return '—';
  const s = Math.floor(Math.max(0, seconds));
  const minutes = Math.floor(s / 60);
  return minutes + ':' + String(s % 60).padStart(2, '0');
}
const localVideo = ['original','1080','720','480','360'];
const audio = ['128','192','256','320'];
type Issue = { error: string; detail?: string };

function useUpdates() {
  const [state, setState] = useState<UpdateState>();
  useEffect(() => {
    const unsubscribe = api.onUpdate(setState);
    void api.updateState().then(result => { if (result.ok) setState(previous => previous ?? result.value); });
    return unsubscribe;
  }, []);
  return state;
}

function UpdateOffer({ state, disabled = false, apply, skip }: {
  state: UpdateState; disabled?: boolean; apply: () => void; skip: () => void;
}) {
  const offer = state.offer;
  if (!offer || state.busy) return null;
  return <div className="update-offer">
    <strong>Media Downloader {offer.version}</strong>
    <span className="update-size">{(offer.bytes / 1_000_000).toFixed(1)} MB</span>
    {offer.notes && <p className="update-notes">{offer.notes}</p>}
    {offer.mode === 'manual' && <p>공식 릴리스에서 새 WPF 설치 파일을 받을 수 있습니다.</p>}
    <div className="row update-actions">
      <button className="sub" disabled={disabled} onClick={skip}>나중에</button>
      <button className="prime" disabled={disabled} onClick={apply}>
        {offer.mode === 'portable' ? '새 파일 저장' : offer.mode === 'manual' ? '릴리스 열기' : '업데이트'}
      </button>
    </div>
  </div>;
}

function Splash() {
  const updates = useUpdates();
  const [error, setError] = useState('');
  const [applying, setApplying] = useState(false);
  useEffect(() => { document.documentElement.dataset.theme = updates?.theme ?? 'system'; }, [updates?.theme]);
  const status = updates?.message ?? '프로그램을 준비하고 있습니다.';
  function apply() {
    setApplying(true);
    void api.applyUpdate().then(result => { if (!result.ok) setError(result.error); }).finally(() => setApplying(false));
  }
  return <main className="splash">
    <div className="splash-brand"><span className="splash-logo"><Icon name="wave" /></span><h1>Media Downloader</h1></div>
    <div className="splash-status" aria-live="polite">
      {updates?.offer && !updates.busy
        ? <UpdateOffer state={updates} disabled={applying} apply={apply} skip={() => { void api.skipUpdate(); }} />
        : <>
          <div className="row between"><p>{status}</p>{updates?.progress != null && <span>{updates.progress}%</span>}</div>
          {updates?.progress == null
            ? <div className="splash-indeterminate" role="progressbar" aria-label={status}><span /></div>
            : <progress max={100} value={updates.progress} aria-label={status} />}
          {updates?.canSkip && <button className="muted-button" onClick={() => { void api.skipUpdate(); }}>건너뛰기</button>}
        </>}
      {error && <p role="alert">{error}</p>}
    </div>
  </main>;
}

function App() {
  const [tab, setTab] = useState<Tab>('youtube');
  const [settings, setSettings] = useState<Settings>({ folder: '', theme: 'system', checkAppUpdates: true, autoUpdateYt: true });
  const [history, setHistory] = useState<RecordItem[]>([]);
  const [url, setUrl] = useState('');
  const [video, setVideo] = useState<Video>();
  const [file, setFile] = useState('');
  const [format, setFormat] = useState<Format>('mp4');
  const [quality, setQuality] = useState('best');
  const [mode, setMode] = useState<Mp4Mode>('original');
  const [gpu, setGpu] = useState(false);
  const [name, setName] = useState('');
  const [dragging, setDragging] = useState(false);
  const [job, setJob] = useState<Job>();
  const [requesting, setRequesting] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [issue, setIssue] = useState<Issue>();
  const [notice, setNotice] = useState('');
  const updates = useUpdates();
  const [updating, setUpdating] = useState(false);
  const finished = job && ['done','cancelled','failed'].includes(job.phase);
  const running = Boolean(job && !finished) || requesting;
  const busy = running || inspecting || updating || Boolean(updates?.busy);
  const ytOptions = video?.heights.length ? ['best', ...video.heights.filter(height => [2160,1440,1080,720,480,360].includes(height)).map(String)] : [];
  const choices = format === 'mp3' ? audio : tab === 'youtube' ? ytOptions : localVideo;

  function accepted<T>(reply: Reply<T>): reply is { ok: true; value: T } {
    if (!reply.ok) setIssue(reply);
    return reply.ok;
  }
  async function sync() {
    const state = await api.state();
    if (accepted(state)) { setSettings(state.value.settings); setHistory(state.value.history); }
  }
  useEffect(() => {
    void sync();
    return api.onJob((next) => {
      setJob(next);
      if (next.error) setIssue({ error: next.error, detail: next.detail });
      if (next.phase === 'done') void sync();
    });
  }, []);
  useEffect(() => { document.documentElement.dataset.theme = settings.theme; }, [settings.theme]);

  function switchTab(next: Tab) {
    setTab(next);
    setIssue(undefined);
    setNotice('');
    if (next === 'youtube' || next === 'file') {
      setFormat('mp4');
      setQuality(next === 'youtube' ? 'best' : '720');
      setName(next === 'youtube' ? video?.title.slice(0,180) ?? '' : file.split(/[\\/]/).at(-1)?.replace(/\.[^.]+$/, '').slice(0,180) ?? '');
    }
  }
  function changeUrl(value: string) {
    setUrl(value); setVideo(undefined); setName(''); setIssue(undefined);
  }
  async function analyze(event: FormEvent) {
    event.preventDefault();
    setInspecting(true); setIssue(undefined); setVideo(undefined);
    try {
      const result = await api.inspect(url.trim());
      if (accepted(result)) {
        setVideo(result.value);
        setName(result.value.title.slice(0,180));
        if (!result.value.heights.length && result.value.audio) { setFormat('mp3'); setQuality('192'); }
        else if (format === 'mp4') setQuality('best');
      }
    } finally { setInspecting(false); }
  }
  function pick(value: string | undefined) {
    if (!value) return;
    setFile(value);
    setName(value.split(/[\\/]/).at(-1)?.replace(/\.[^.]+$/, '').slice(0,180) ?? '');
  }
  async function start() {
    if (tab !== 'youtube' && tab !== 'file') return;
    setRequesting(true); setIssue(undefined); setNotice(''); setJob(undefined);
    try { accepted(await api.start({ source: tab, input: tab === 'youtube' ? url.trim() : file, format, quality, name: name.trim(),
      ...(tab === 'youtube' && format === 'mp4' ? { mode, gpu: mode === 'compatible' && gpu } : {}) })); }
    finally { setRequesting(false); }
  }
  async function update() {
    setUpdating(true); setIssue(undefined); setNotice('');
    try {
      accepted(await api.checkUpdates());
    } finally { setUpdating(false); }
  }
  const valid = tab === 'youtube' ? Boolean(video && (format === 'mp3' ? video.audio : video.heights.length)) : Boolean(file);
  return <div className="shell">
    <aside className="sidebar">
      <div className="brand"><span><Icon name="wave" /></span><div>Media Downloader</div></div>
      <nav aria-label="메뉴">{(Object.keys(labels) as Tab[]).map(key =>
        <button key={key} title={labels[key]} aria-label={labels[key]} aria-current={tab === key ? 'page' : undefined} onClick={() => switchTab(key)}><Icon name={key} /><span>{labels[key]}</span></button>)}</nav>
    </aside>
    <main>
      <header><h1>{labels[tab]}</h1>{(running || inspecting) && <button className="sub" onClick={async () => { accepted(await api.cancel()); }}>작업 취소</button>}</header>
      {(tab === 'youtube' || tab === 'file') && <div className="cards">
        <section className="card">
        {tab === 'youtube' ? <>
          <form onSubmit={analyze}>
            <label htmlFor="url">유튜브 링크</label>
            <div className="row"><input id="url" type="url" required value={url} onChange={e => changeUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" disabled={busy} />
              <button type="button" className="sub" disabled={busy} onClick={async () => { const result = await api.paste(); if (accepted(result)) changeUrl(result.value); }}>붙여넣기</button>
              <button className="prime" disabled={busy || !url.trim()}>{inspecting ? '분석 중…' : '분석'}</button>
            </div>
          </form>
          {video && <div className="video">{video.thumbnail && <img alt="" src={video.thumbnail} />}
            <div><strong>{video.title}</strong><p>{video.channel} · {time(video.duration)}</p></div></div>}
          {!video && <div className="hint">다운로드가 허용된 단일 영상 링크를 입력하세요.</div>}
        </> : <div className={'dropzone' + (dragging ? ' dragging' : '')}
          onDragOver={e => { e.preventDefault(); if (!busy) setDragging(true); }} onDragLeave={() => setDragging(false)}
          onDrop={async e => { e.preventDefault(); setDragging(false); if (!busy && e.dataTransfer.files.length === 1) { const result = await api.drop(e.dataTransfer.files[0]); if (accepted(result)) pick(result.value); } }}>
          <Icon name="file" />
          <button className="sub" disabled={busy} onClick={async () => { const result = await api.file(); if (accepted(result)) pick(result.value); }}>로컬 파일 선택</button>
          <span>{file ? file.split(/[\\/]/).at(-1) : '또는 여기에 파일 하나를 끌어다 놓으세요.'}</span>
        </div>}
        </section>
        <section className="card options">
          <fieldset disabled={busy}><legend>파일 형식</legend><div className="pills">
            {(['mp4','mp3'] as const).map(value => <button className="sub" key={value} aria-pressed={value === format}
              onClick={() => { setFormat(value); setQuality(value === 'mp3' ? '192' : tab === 'youtube' ? 'best' : '720'); }}>{value.toUpperCase()}</button>)}
          </div></fieldset>
          <fieldset disabled={busy || !choices.length}><legend>품질</legend><div className="pills">
            {choices.map(value => <button className="sub" key={value} aria-pressed={value === quality} onClick={() => setQuality(value)}>
              {value === 'best' ? '최고 가용 화질' : value === 'original' ? '원본' : value + (format === 'mp3' ? ' kbps' : 'p')}</button>)}
            {!choices.length && <p>영상 분석 후 선택할 수 있습니다.</p>}
          </div></fieldset>
          {tab === 'youtube' && format === 'mp4' && <fieldset disabled={busy}><legend>MP4 처리 방식</legend>
            <div className="pills">
              <button className="sub" aria-pressed={mode === 'original'} onClick={() => setMode('original')}>원본 유지</button>
              <button className="sub" aria-pressed={mode === 'compatible'} onClick={() => setMode('compatible')}>호환성 우선</button>
            </div>
            {mode === 'compatible' && <>
              <p className="mode-note">H.264와 AAC로 저장합니다. HDR은 SDR로 변환하며, 영상 재인코딩에는 시간이 더 걸릴 수 있습니다.</p>
              <label className="gpu-option"><input type="checkbox" checked={gpu} onChange={event => setGpu(event.target.checked)} />GPU 가속 사용</label>
            </>}
          </fieldset>}
          <label htmlFor="name">저장 파일명</label>
          <input id="name" disabled={busy} value={name} onChange={event => setName(event.target.value)} maxLength={180} placeholder="자동 파일명" />
          <label>저장 폴더</label>
          <div className="row location"><span title={settings.folder}>{settings.folder || '다운로드'}</span>
            <button className="sub" disabled={busy} onClick={async () => { const result = await api.folder(); if (accepted(result) && result.value) await sync(); }}><Icon name="folder" />변경</button></div>
          <button className="prime wide" disabled={busy || !valid || !choices.includes(quality) || !settings.folder} onClick={start}>
            <Icon name="down" />{tab === 'youtube' ? '다운로드 시작' : '변환 시작'}</button>
        </section>
      </div>}
      {tab === 'history' && <section className="card">
        {!history.length && <p>저장된 작업 기록이 없습니다.</p>}
        {history.map(item => <div className="record" key={item.id}>
          <div><strong>{item.name}</strong><p>{new Date(item.at).toLocaleString('ko-KR')}</p></div>
          <button className="sub" onClick={async () => { accepted(await api.reveal(item.id)); }}>폴더 열기</button>
          <button className="muted-button" onClick={async () => { if (accepted(await api.remove(item.id))) await sync(); }}>기록 삭제</button>
        </div>)}
      </section>}
      {tab === 'settings' && <div className="cards">
        <section className="card"><h2>화면 테마</h2><div className="pills">
          {([['light','라이트'],['dark','다크'],['system','시스템']] as [Theme,string][]).map(([value, label]) => <button className="sub" key={value}
            aria-pressed={settings.theme === value} onClick={async () => { if (accepted(await api.theme(value))) await sync(); }}>{label}</button>)}</div></section>
        <section className="card"><h2>앱과 도구 버전</h2>
          <dl>{['앱','yt-dlp','FFmpeg','FFprobe','Deno'].map(key => <div key={key}><dt>{key}</dt><dd>{updates?.versions[key] ?? '확인 중…'}
            {key === '앱' && updates?.latestApp && ' · 최신 ' + updates.latestApp}
            {key === 'yt-dlp' && updates?.latestYt && ' · 최신 ' + updates.latestYt}</dd></div>)}</dl>
          <h2>업데이트</h2>
          {([['checkAppUpdates', '시작 시 프로그램 업데이트 확인'], ['autoUpdateYt', 'yt-dlp 자동 업데이트']] as const).map(([key, label]) =>
            <label className="update-toggle" key={key}><input type="checkbox" checked={settings[key]} disabled={busy}
              onChange={async event => { if (accepted(await api.updatePreferences({ ...settings, [key]: event.target.checked }))) await sync(); }} />{label}</label>)}
          <p>마지막 확인 {updates?.checkedAt ? new Date(updates.checkedAt).toLocaleString('ko-KR') : '기록 없음'}</p>
          <div className="row"><button className="sub" disabled={busy} onClick={update}>지금 확인</button>
            {updates?.canSkip && <button className="sub" onClick={() => { void api.skipUpdate(); }}>취소</button>}</div>
          {updates?.busy && <div className="settings-progress"><p>{updates.message} {updates.progress != null && updates.progress + '%'}</p>
            <progress max={100} value={updates.progress ?? undefined} aria-label={updates.message} /></div>}
          {updates?.notice && <p role="status">{updates.notice}</p>}
          {updates && <UpdateOffer state={updates} disabled={busy}
            apply={() => { void api.applyUpdate().then(accepted); }} skip={() => { void api.skipUpdate(); }} />}
        </section>
      </div>}
      {job && <section className="card job" aria-live="polite">
        <div className="row between"><strong>{phases[job.phase]}</strong>{job.progress !== null && <strong>{Math.round(job.progress)}%</strong>}</div>
        <progress max={100} value={job.progress ?? undefined} aria-label={phases[job.phase]} />
        {job.notice && <p>{job.notice}</p>}
        <div className="row between"><p>경과 {time(job.elapsed)}{!finished && ' · 남은 시간 ' + (job.eta === null ? '계산 중' : time(job.eta))}{job.speed && ' · ' + job.speed}</p>
          {job.item && <button className="sub" onClick={async () => { accepted(await api.reveal(job.item!.id)); }}><Icon name="folder" />결과 열기</button>}</div>
      </section>}
      {issue && <section className="error" role="status"><strong>{issue.error}</strong>{issue.detail && <details><summary>오류 상세 정보</summary>
        <pre>{issue.detail}</pre><button className="sub" onClick={async () => { if (accepted(await api.copy(issue.error + '\n' + issue.detail))) setNotice('오류를 복사했습니다.'); }}>복사</button></details>}</section>}
      {notice && <p className="notice" role="status">{notice}</p>}
    </main>
  </div>;
}
createRoot(document.getElementById('root')!).render(location.search === '?splash' ? <Splash /> : <App />);
