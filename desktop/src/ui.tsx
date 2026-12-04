import { useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import type { Format, Job, Mp4Mode, MusicOptions, RecordItem, Reply, Settings, Theme, UpdateState, Video } from './types';
import { QueuePanel, useQueue } from './queue-ui';
import { MusicEditor, MusicToggle, savedCover } from './music-ui';
import './ui.css';

const api = window.desktop;
type Tab = 'youtube' | 'file' | 'history' | 'settings';
const labels = { youtube: '다운로드 관리자', file: '파일 변환', history: '다운로드 기록', settings: '설정' };
const symbols = {
  youtube: 'm9 6 10 6-10 6zM3 4h18v16H3z',
  file: 'M4 6h16v12H4zM8 6v12m8-12v12',
  history: 'M3 11a9 9 0 1 1 2 7M3 5v6h6m3-5v6l3 2',
  settings: 'M4 6h16M4 12h16M4 18h16M8 4v4m8 2v4m-7 2v4',
  folder: 'M3 7h7l2 2h9v10H3z',
  down: 'M12 3v12m-4-4 4 4 4-4M4 18v3h16v-3',
  sidebar: 'M4 5h16v14H4zM9 5v14',
};
function Icon({ name }: { name: keyof typeof symbols }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" width="19" height="19" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" fill="none"><path d={symbols[name]} /></svg>;
}
const phases: Record<string, string> = {
  preparing: '작업 준비 중', analyzing: '영상 분석 중', receiving: '다운로드 중', merging: '영상 및 음원 병합 중',
  checking_gpu: 'GPU 인코더 확인 중', encoding_video: '영상 재인코딩 중', encoding_audio: '음원 변환 중',
  encoding_both: '영상 재인코딩 및 음원 변환 중',
  probing: '파일 검사 중', converting: '파일 변환 중', tagging: '음악 정보 기록 중', saving: '결과 저장 중', done: '저장 완료', cancelled: '작업 취소됨', failed: '작업 실패',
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
    <div className="splash-brand"><img className="splash-logo" src="./brand.svg" alt="" /><h1>Media Downloader</h1></div>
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
  const [entry, setEntry] = useState<'single' | 'batch'>('single');
  const [links, setLinks] = useState('');
  const [lineIssues, setLineIssues] = useState<{ line: number; error: string }[]>([]);
  const [narrow, setNarrow] = useState(() => matchMedia('(max-width: 780px)').matches);
  const [video, setVideo] = useState<Video>();
  const [file, setFile] = useState('');
  const [format, setFormat] = useState<Format>('mp4');
  const [quality, setQuality] = useState('best');
  const [mode, setMode] = useState<Mp4Mode>('original');
  const [gpu, setGpu] = useState(false);
  const [name, setName] = useState('');
  const [music, setMusic] = useState<MusicOptions>({});
  const [dragging, setDragging] = useState(false);
  const [job, setJob] = useState<Job>();
  const [requesting, setRequesting] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [issue, setIssue] = useState<Issue>();
  const [notice, setNotice] = useState('');
  const updates = useUpdates();
  const [updating, setUpdating] = useState(false);
  const [waitingToUpdate, setWaitingToUpdate] = useState(false);
  const queue = useQueue();
  const queueRunning = queue.rows.some(row => row.status === 'running');
  const compact = settings.sidebar === undefined ? narrow : settings.sidebar === 'compact';
  const finished = job && ['done','cancelled','failed'].includes(job.phase);
  const running = Boolean(job && !finished) || requesting;
  const busy = running || inspecting || updating || Boolean(updates?.busy);
  const editorBusy = tab === 'file' ? busy || queueRunning || waitingToUpdate : requesting;
  const inspectBusy = busy || queueRunning || waitingToUpdate;
  const ytOptions = video?.heights.length ? ['best', ...video.heights.filter(height => [2160,1440,1080,720,480,360].includes(height)).map(String)] : [];
  const choices = format === 'mp3' ? audio : tab === 'youtube' ? entry === 'batch' ? ['best','2160','1440','1080','720','480','360'] : ytOptions : localVideo;

  function accepted<T>(reply: Reply<T>): reply is { ok: true; value: T } {
    if (!reply.ok) setIssue(reply);
    return reply.ok;
  }
  async function sync() {
    const state = await api.state();
    if (accepted(state)) { setSettings(state.value.settings); setHistory(state.value.history); }
  }
  async function musicPreference(enabled: boolean, consent: boolean) {
    if (!accepted(await api.musicPreference({ enabled, consent }))) return false;
    setSettings(current => ({ ...current, musicTagging: enabled, musicConsent: current.musicConsent || consent }));
    return true;
  }
  useEffect(() => {
    void sync();
    const jobSubscription = api.onJob((next) => {
      setJob(next);
      if (next.error) setIssue({ error: next.error, detail: next.detail });
      if (next.phase === 'done') void sync();
    });
    const queueSubscription = api.onQueueProgress(({ job: next }) => {
      if (next.phase === 'done') void sync();
    });
    const updateSubscription = api.onUpdateWait(setWaitingToUpdate);
    return () => { jobSubscription(); queueSubscription(); updateSubscription(); };
  }, []);
  useEffect(() => { document.documentElement.dataset.theme = settings.theme; }, [settings.theme]);
  useEffect(() => {
    const query = matchMedia('(max-width: 780px)');
    const changed = (event: MediaQueryListEvent) => setNarrow(event.matches);
    query.addEventListener('change', changed);
    return () => query.removeEventListener('change', changed);
  }, []);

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
    setUrl(value); setVideo(undefined); setMusic({}); setName(''); setIssue(undefined); setNotice('');
  }
  async function analyze(event: FormEvent) {
    event.preventDefault();
    setInspecting(true); setIssue(undefined); setVideo(undefined); setMusic({});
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
    if (tab !== 'file') return;
    setRequesting(true); setIssue(undefined); setNotice(''); setJob(undefined);
    try { accepted(await api.start({ source: 'file', input: file, format, quality, name: name.trim() })); }
    finally { setRequesting(false); }
  }
  async function addDownloads(runImmediately: boolean) {
    setRequesting(true); setIssue(undefined); setNotice(''); setLineIssues([]);
    const batch = entry === 'batch';
    try {
      const reply = await api.queueAdd({
        links: batch ? links : url.trim(), start: runImmediately,
        options: { format, quality, name: batch ? '' : name.trim(), ...(format === 'mp4' ? { mode, gpu: mode === 'compatible' && gpu } :
          settings.musicTagging ? { music: batch ? {} : music } : {}) },
      });
      if (!accepted(reply)) return;
      setLineIssues(reply.value.issues);
      if (reply.value.added) setNotice(reply.value.added + '개 작업을 등록했습니다.');
      if (batch && reply.value.added && !reply.value.issues.length) setLinks('');
    } finally { setRequesting(false); }
  }
  async function update() {
    setUpdating(true); setIssue(undefined); setNotice('');
    try {
      accepted(await api.checkUpdates());
    } finally { setUpdating(false); }
  }
  const valid = tab === 'youtube' ? entry === 'batch' ? Boolean(links.trim()) : Boolean(video && (format === 'mp3' ? video.audio : video.heights.length)) : Boolean(file);
  const ready = valid && choices.includes(quality) && Boolean(settings.folder) && (tab !== 'youtube' || !queue.blocked);
  const toolVersions = ['yt-dlp', 'FFmpeg', 'FFprobe', 'Deno'].map(tool => updates?.versions[tool]);
  const toolsChecked = toolVersions.every(Boolean);
  const toolsReady = toolsChecked && toolVersions.every(version => version !== '실행할 수 없음');
  const queueStatus = queueRunning && !queue.enabled ? '현재 작업 후 멈춤' : queue.enabled ? '대기열 실행 중' : '대기열 멈춤';
  return <div className={'shell' + (compact ? ' compact-rail' : '')}>
    <aside className="sidebar">
      <div className="brand"><img src="./brand.svg" alt="" /><div>Media Downloader</div></div>
      <button type="button" className="rail-toggle muted-button" aria-controls="main-navigation" aria-expanded={!compact}
        aria-label={compact ? '사이드바 펼치기' : '사이드바 접기'} title={compact ? '사이드바 펼치기' : '사이드바 접기'}
        onClick={async () => {
          const next = compact ? 'expanded' : 'compact';
          if (accepted(await api.sidebar(next))) setSettings(current => ({ ...current, sidebar: next }));
        }}><Icon name="sidebar" /><span>{compact ? '펼치기' : '접기'}</span></button>
      <nav id="main-navigation" aria-label="메뉴">{(Object.keys(labels) as Tab[]).map(key =>
        <button key={key} title={labels[key]} aria-label={labels[key]} aria-current={tab === key ? 'page' : undefined} onClick={() => switchTab(key)}><Icon name={key} /><span>{labels[key]}</span></button>)}</nav>
    </aside>
    <main className={tab === 'youtube' ? 'download-manager' : undefined}>
      <header><h1>{labels[tab]}</h1>{(running || inspecting) && <button className="sub" onClick={async () => { accepted(await api.cancel()); }}>작업 취소</button>}</header>
      {(tab === 'youtube' || tab === 'file') && <section className="card download-entry">
        {tab === 'youtube' ? <>
          <div className="row between entry-heading"><h2>새 다운로드</h2>
          <div className="entry-switch" role="group" aria-label="링크 입력 방식">
            {([['single', '단일 링크'], ['batch', '여러 링크']] as const).map(([value, label]) => <button type="button" key={value}
              aria-pressed={entry === value} disabled={editorBusy || inspecting} onClick={() => { setEntry(value); setLineIssues([]); setQuality(format === 'mp3' ? '192' : 'best'); }}>
              {label}</button>)}
          </div></div>
          {entry === 'batch' ? <>
            <textarea id="urls" aria-label="YouTube 링크 목록" value={links} maxLength={65536} rows={3} placeholder="한 줄에 YouTube 링크 하나씩 입력하세요"
              disabled={editorBusy} onChange={event => { setLinks(event.target.value); setLineIssues([]); }} />
          </> : <><form onSubmit={analyze}>
            <div className="row link-controls"><input id="url" aria-label="YouTube 링크" type="url" required value={url} onChange={e => changeUrl(e.target.value)} placeholder="YouTube 링크를 입력하세요" disabled={editorBusy || inspecting} />
              <button type="button" className="sub" disabled={editorBusy || inspecting} onClick={async () => { const result = await api.paste(); if (accepted(result)) changeUrl(result.value); }}>붙여넣기</button>
              <button className="prime" disabled={inspectBusy || !url.trim()}>{inspecting ? '분석 중…' : '분석'}</button>
            </div>
          </form>
          {video && <div className="video">{video.thumbnail && <img alt="" decoding="async" src={video.thumbnail} onError={event => { event.currentTarget.hidden = true; }} />}
            <div><strong>{video.title}</strong><p>{video.channel} · {time(video.duration)}</p></div></div>}
          {queueRunning && <p className="hint">진행 중인 작업이 끝나면 새 링크를 분석할 수 있습니다.</p>}</>}
        </> : <div className={'dropzone' + (dragging ? ' dragging' : '')}
          onDragOver={e => { e.preventDefault(); if (!busy) setDragging(true); }} onDragLeave={() => setDragging(false)}
          onDrop={async e => { e.preventDefault(); setDragging(false); if (!busy && e.dataTransfer.files.length === 1) { const result = await api.drop(e.dataTransfer.files[0]); if (accepted(result)) pick(result.value); } }}>
          <Icon name="file" />
          <button className="sub" disabled={busy} onClick={async () => { const result = await api.file(); if (accepted(result)) pick(result.value); }}>로컬 파일 선택</button>
          <span>{file ? file.split(/[\\/]/).at(-1) : '또는 여기에 파일 하나를 끌어다 놓으세요.'}</span>
        </div>}
        <div className="entry-options">
          <label>파일 형식<select value={format} disabled={editorBusy || inspecting}
            onChange={event => { const value = event.target.value as Format; setFormat(value); setQuality(value === 'mp3' ? '192' : tab === 'youtube' ? 'best' : '720'); }}>
            <option value="mp4">MP4</option><option value="mp3">MP3</option>
          </select></label>
          <label>품질<select value={choices.includes(quality) ? quality : ''} disabled={editorBusy || inspecting || !choices.length} onChange={event => setQuality(event.target.value)}>
            {!choices.length && <option value="">영상 분석 후 선택</option>}
            {choices.map(value => <option key={value} value={value}>
              {value === 'best' ? '최고 가용 화질' : value === 'original' ? '원본' : value + (format === 'mp3' ? ' kbps' : 'p')}</option>)}
          </select></label>
          <div className="entry-folder"><span className="field-caption">저장 폴더</span>
            <div className="row location"><Icon name="folder" /><span title={settings.folder}>{settings.folder.split(/[\\/]/).filter(Boolean).at(-1) || '다운로드'}</span>
              <button className="sub" disabled={editorBusy} onClick={async () => { const result = await api.folder(); if (accepted(result) && result.value) await sync(); }}>변경</button>
            </div></div>
        </div>
        <details className="entry-advanced" hidden={tab === 'youtube' && entry === 'batch' && format === 'mp3'}>
          <summary>고급 설정</summary>
          <div className="advanced-options">
          {tab === 'youtube' && format === 'mp4' && <fieldset disabled={editorBusy || inspecting}><legend>MP4 처리 방식</legend>
            <div className="pills">
              <button className="sub" aria-pressed={mode === 'original'} onClick={() => setMode('original')}>원본 유지</button>
              <button className="sub" aria-pressed={mode === 'compatible'} onClick={() => setMode('compatible')}>호환성 우선</button>
            </div>
            {mode === 'compatible' && <>
              <p className="mode-note">H.264와 AAC로 저장합니다. HDR은 SDR로 변환하며, 영상 재인코딩에는 시간이 더 걸릴 수 있습니다.</p>
              <label className="gpu-option"><input type="checkbox" checked={gpu} onChange={event => setGpu(event.target.checked)} />GPU 가속 사용</label>
            </>}
          </fieldset>}
          {(tab === 'file' || entry === 'single') && <><label htmlFor="name">저장 파일명</label>
          <input id="name" disabled={editorBusy || inspecting} value={name} onChange={event => setName(event.target.value)} maxLength={180} placeholder="자동 파일명" /></>}
          </div>
        </details>
          {tab === 'youtube' && format === 'mp3' && <>
            <MusicToggle settings={settings} update={musicPreference} disabled={editorBusy || inspecting} />
            {settings.musicTagging && entry === 'single' && video?.audio &&
              <MusicEditor key={video.id} videoId={video.id} url={url} quality={quality} initial={music}
                disabled={editorBusy} accepted={accepted} onChange={setMusic} />}
            {settings.musicTagging && entry === 'batch' && <p className="hint">등록 후 대기 중인 작업별로 음악 정보를 확인하고 수정할 수 있습니다.</p>}
          </>}
          {tab === 'youtube' ? <div className="row entry-actions">
            <button className="sub" disabled={editorBusy || inspecting || !ready} onClick={() => void addDownloads(false)}>대기열에 추가</button>
            <button className="prime" disabled={editorBusy || inspecting || !ready || waitingToUpdate || Boolean(updates?.busy)} onClick={() => void addDownloads(true)}>
              <Icon name="down" />{entry === 'batch' ? '등록하고 시작' : '다운로드 시작'}</button>
          </div> : <button className="prime wide" disabled={editorBusy || !ready} onClick={start}><Icon name="down" />변환 시작</button>}
          {tab === 'youtube' && lineIssues.length > 0 && <ul className="entry-errors" aria-label="등록하지 못한 링크">
            {lineIssues.map(item => <li key={item.line}>{entry === 'batch' && item.line + '번째 줄 · '}{item.error}</li>)}
          </ul>}
      </section>}
      {tab === 'youtube' && <QueuePanel state={queue} phases={phases} time={time} accepted={accepted} needsUpdate={waitingToUpdate || Boolean(updates?.busy)} />}
      {tab === 'history' && <section className="card">
        {!history.length && <p>저장된 작업 기록이 없습니다.</p>}
        {history.map(item => <div className="record" key={item.id}>
          <div className="history-media">
            {item.music?.cover && <img src={savedCover(item.id)} loading="lazy" alt="앨범 커버" onError={event => { event.currentTarget.hidden = true; }} />}
            <div><strong>{item.music?.title || item.name}</strong>
              {item.music?.artist && <p>{item.music.artist}</p>}<p>{new Date(item.at).toLocaleString('ko-KR')}</p></div>
          </div>
          <button className="sub" onClick={async () => { accepted(await api.reveal(item.id)); }}>폴더 열기</button>
          <button className="muted-button" onClick={async () => { if (accepted(await api.remove(item.id))) await sync(); }}>기록 삭제</button>
        </div>)}
      </section>}
      {tab === 'settings' && <div className="cards">
        <section className="card"><h2>화면 테마</h2><div className="pills">
          {([['light','라이트'],['dark','다크'],['system','시스템']] as [Theme,string][]).map(([value, label]) => <button className="sub" key={value}
            aria-pressed={settings.theme === value} onClick={async () => { if (accepted(await api.theme(value))) await sync(); }}>{label}</button>)}</div></section>
        <section className="card"><h2>MP3 음악 정보</h2><MusicToggle settings={settings} update={musicPreference} />
          <button className="sub" onClick={async () => {
            if (accepted(await api.musicCacheClear())) setNotice('대기열에 필요한 커버를 제외하고 캐시를 정리했습니다.');
          }}>앨범 커버 캐시 비우기</button></section>
        <section className="card"><h2>앱과 도구 버전</h2>
          <dl>{['앱','yt-dlp','FFmpeg','FFprobe','Deno'].map(key => <div key={key}><dt>{key}</dt><dd>{updates?.versions[key] ?? '확인 중…'}
            {key === '앱' && updates?.latestApp && ' · 최신 ' + updates.latestApp}
            {key === 'yt-dlp' && updates?.latestYt && ' · 최신 ' + updates.latestYt}</dd></div>)}</dl>
          <h2>업데이트</h2>
          {([['checkAppUpdates', '시작 시 프로그램 업데이트 확인'], ['autoUpdateYt', 'yt-dlp 자동 업데이트']] as const).map(([key, label]) =>
            <label className="update-toggle" key={key}><input type="checkbox" checked={settings[key]} disabled={busy}
              onChange={async event => { if (accepted(await api.updatePreferences({ ...settings, [key]: event.target.checked }))) await sync(); }} />{label}</label>)}
          <p>마지막 확인 {updates?.checkedAt ? new Date(updates.checkedAt).toLocaleString('ko-KR') : '기록 없음'}</p>
          <div className="row"><button className="sub" disabled={busy || queueRunning || waitingToUpdate} onClick={update}>지금 확인</button>
            {updates?.canSkip && <button className="sub" onClick={() => { void api.skipUpdate(); }}>취소</button>}</div>
          {updates?.busy && <div className="settings-progress"><p>{updates.message} {updates.progress != null && updates.progress + '%'}</p>
            <progress max={100} value={updates.progress ?? undefined} aria-label={updates.message} /></div>}
          {updates?.notice && <p role="status">{updates.notice}</p>}
          {waitingToUpdate && <p role="status">현재 작업이 끝나면 업데이트를 시작합니다.</p>}
          {updates && <UpdateOffer state={updates} disabled={updating || waitingToUpdate}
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
    <footer className="app-status">
      <span className={toolsReady ? 'tools-ready' : undefined}><i aria-hidden="true" />{toolsReady ? '모든 도구 정상' : toolsChecked ? '확인이 필요한 도구 있음' : '도구 확인 중'}</span>
      <span>{queueStatus}</span>
    </footer>
  </div>;
}
createRoot(document.getElementById('root')!).render(location.search === '?splash' ? <Splash /> : <App />);
