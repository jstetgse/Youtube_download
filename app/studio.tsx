'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';

type Video = { id: string; title: string; channel: string; thumbnail?: string; seconds: number | null; embeddable: boolean };
type Job = { id: string; phase: string; progress: number; elapsed: number; eta: number | null; error?: string };
type Theme = 'light' | 'dark' | 'system';
const videoOptions = [['original', '원본'], ['1080', '1080p'], ['720', '720p'], ['480', '480p'], ['360', '360p']];
const audioOptions = ['128', '192', '256', '320'].map((value) => [value, value + ' kbps']);
const messages: Record<string, string> = {
  unauthorized: '세션이 만료되었습니다. 다시 로그인해 주세요.', credentials: '비밀번호를 확인해 주세요.',
  rate_limit: '요청이 너무 많습니다.', busy: '다른 작업이 진행 중입니다. 완료 후 다시 시도해 주세요.',
  unavailable: '서버가 준비되지 않았습니다. 잠시 후 다시 시도해 주세요.', network: '서버에 연결할 수 없습니다.',
  invalid_media: '지원되는 미디어 파일과 재생 시간을 확인해 주세요.', no_audio: '파일에 오디오 트랙이 없습니다.',
  no_video: '파일에 영상 트랙이 없습니다.', too_large: '파일이 업로드 용량 한도를 초과했습니다.',
  storage: '서버 임시 저장 공간이 부족합니다. 기존 결과가 만료된 후 다시 시도해 주세요.',
  upload_timeout: '업로드 시간이 초과되었습니다.', upload_failed: '업로드가 중단되었습니다. 다시 시도해 주세요.',
  conversion_timeout: '변환 시간이 초과되었습니다.', conversion_failed: '변환에 실패했습니다. 파일을 확인해 주세요.',
  cancelled: '작업을 취소했습니다.', empty: '빈 파일은 변환할 수 없습니다.',
  youtube_url: '올바른 유튜브 영상 링크를 입력해 주세요.', youtube_missing: '조회할 수 있는 영상이 없습니다.',
  youtube_key: '서버에 YouTube API 키가 설정되어 있지 않습니다.',
  youtube_upstream: '유튜브에서 영상 정보를 가져오지 못했습니다.',
  not_found: '작업을 찾을 수 없습니다. 새 변환을 시작해 주세요.', expired: '결과 파일 보관 기간이 종료되었습니다.',
  download_unavailable: '현재 결과를 다운로드할 수 없습니다.', already_ready: '변환이 이미 완료되었습니다.',
};

class RequestError extends Error {
  constructor(public code: string, public retryAfter?: number) { super(code); }
}
const message = (error: unknown) => error instanceof RequestError
  ? (messages[error.code] ?? '요청을 처리할 수 없습니다.') + (error.retryAfter ? ' ' + error.retryAfter + '초 후 다시 시도해 주세요.' : '')
  : messages.network;

async function request<T>(path: string, method = 'GET', body?: object): Promise<T> {
  const response = await fetch('/api/' + path, {
    method, cache: 'no-store', ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  const data = await response.json();
  if (!response.ok) throw new RequestError(data.error, data.retryAfter);
  return data;
}

const paths = {
  logo: 'M3 12h3l3-6 4 12 3-8 2 2h3',
  link: 'M10 13a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-2 2m2 5a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l2-2',
  upload: 'M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4',
  download: 'M12 4v12m-5-5 5 5 5-5M4 17v3h16v-3',
  film: 'M3 5h18v14H3zM7 5v14m10-14v14M3 10h4m-4 4h4m10-4h4m-4 4h4',
  sound: 'M9 18V5l11-2v13M9 18c0 3-7 4-7 1s7-4 7-1Zm11-2c0 3-7 4-7 1s7-4 7-1Z',
  sun: 'M12 3v2m0 14v2m9-9h-2M5 12H3m15-6-1.4 1.4M7.4 16.6 6 18m12 0-1.4-1.4M7.4 7.4 6 6m10 6a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  moon: 'M20 15a8.5 8.5 0 0 1-11-11A8.5 8.5 0 1 0 20 15Z',
  system: 'M3 4h18v13H3zM8 21h8m-4-4v4',
  close: 'm6 6 12 12M18 6 6 18',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4m-4 4v2',
  play: 'm9 5 11 7-11 7z',
};
function Icon({ name, size = 20 }: { name: keyof typeof paths; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}
function Note({ children }: { children: ReactNode }) {
  return children ? <p className="notice" role="status">{children}</p> : null;
}
function time(value: number) {
  const n = Math.max(0, Math.floor(value));
  const parts = n >= 3600 ? [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60] : [Math.floor(n / 60), n % 60];
  return parts.map((v, i) => i ? String(v).padStart(2, '0') : v).join(':');
}

export function Studio() {
  const [account, setAccount] = useState<'loading' | 'signedIn' | 'signedOut'>('loading');
  const [maxUpload, setMaxUpload] = useState(200000000);
  const [theme, setTheme] = useState<Theme>('system');
  const [authNote, setAuthNote] = useState('');
  const [signing, setSigning] = useState(false);

  async function refresh() {
    try {
      const info = await request<{ maxUpload: number }>('session');
      setMaxUpload(info.maxUpload);
      setAccount('signedIn');
    } catch (error) {
      setAccount('signedOut');
      if (!(error instanceof RequestError) || error.code !== 'unauthorized') setAuthNote(message(error));
    }
  }
  useEffect(() => {
    const selected = document.documentElement.dataset.theme;
    if (selected === 'light' || selected === 'dark') setTheme(selected);
    void refresh();
  }, []);

  function chooseTheme(value: Theme) {
    setTheme(value);
    document.documentElement.dataset.theme = value;
    try { localStorage.setItem('media-theme', value); } catch {}
  }
  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = new FormData(event.currentTarget).get('password');
    setSigning(true);
    setAuthNote('');
    try {
      await request('login', 'POST', { password });
      await refresh();
    } catch (error) {
      setAuthNote(message(error));
    } finally {
      setSigning(false);
    }
  }
  async function signOut() {
    try { await request('logout', 'POST'); setAccount('signedOut'); setAuthNote(''); }
    catch (error) {
      if (error instanceof RequestError && error.code === 'unauthorized') setAccount('signedOut');
      else setAuthNote(message(error));
    }
  }
  const expired = useCallback((error: unknown) => {
    if (error instanceof RequestError && error.code === 'unauthorized') {
      setAccount('signedOut');
      setAuthNote(message(error));
    }
  }, []);

  return <div className="site">
    <header className="top"><div className="top-inner">
      <div className="brand"><span className="brand-icon"><Icon name="logo" /></span>Media Downloader</div>
      <div className="top-actions">
        <div className="themes" role="group" aria-label="화면 테마">
          {([['light', 'sun', '라이트'], ['dark', 'moon', '다크'], ['system', 'system', '시스템']] as const).map(([value, icon, label]) =>
            <button key={value} aria-label={label} title={label} aria-pressed={theme === value} onClick={() => chooseTheme(value)}><Icon name={icon} size={16} /></button>)}
        </div>
        {account === 'signedIn' && <button className="quiet" onClick={signOut}>로그아웃</button>}
      </div>
    </div></header>
    <main className="wrap">
      {account === 'loading' && <p className="loading" role="status">연결 중…</p>}
      {account === 'signedOut' && <section className="panel login">
        <span className="section-icon"><Icon name="lock" /></span>
        <h1>미디어 작업실</h1>
        <p>비밀번호를 입력해 작업실에 접속하세요.</p>
        <form onSubmit={signIn}>
          <label htmlFor="password">비밀번호</label>
          <input id="password" name="password" type="password" autoComplete="current-password" required maxLength={256} />
          <button className="primary" disabled={signing}>{signing ? '로그인 중…' : '로그인'}</button>
        </form>
        <Note>{authNote}</Note>
      </section>}
      {account === 'signedIn' && <>
        <section className="intro">
          <h1>미디어 작업실</h1>
          <p>유튜브 영상 정보를 확인하고, 내 파일을 MP4 또는 MP3로 변환하세요.</p>
        </section>
        <Note>{authNote}</Note>
        <div className="panels"><Lookup onExpired={expired} /><Converter maxUpload={maxUpload} onExpired={expired} /></div>
      </>}
    </main>
  </div>;
}

function Lookup({ onExpired }: { onExpired: (error: unknown) => void }) {
  const [url, setUrl] = useState('');
  const [video, setVideo] = useState<Video>();
  const [play, setPlay] = useState(false);
  const [querying, setQuerying] = useState(false);
  const [note, setNote] = useState('');
  async function lookup(event: FormEvent) {
    event.preventDefault();
    setVideo(undefined);
    setPlay(false);
    setNote('');
    setQuerying(true);
    try { setVideo(await request<Video>('youtube?url=' + encodeURIComponent(url.trim()))); }
    catch (error) { onExpired(error); setNote(message(error)); }
    finally { setQuerying(false); }
  }
  return <section className="panel">
    <div className="heading"><span className="section-icon"><Icon name="link" /></span><div><h2>유튜브 영상 조회</h2><p>링크로 영상 정보를 확인하고 미리 보세요.</p></div></div>
    <form onSubmit={lookup}>
      <label htmlFor="youtube">유튜브 링크</label>
      <div className="input-row"><input id="youtube" type="url" placeholder="https://www.youtube.com/watch?v=…" value={url}
        onChange={(event) => setUrl(event.target.value)} required maxLength={2048} />
        <button className="secondary" disabled={querying}>{querying ? '조회 중…' : '조회'}</button></div>
    </form>
    <Note>{note}</Note>
    {!video && <div className="empty"><Icon name="play" size={28} /><span>조회한 영상이 여기에 표시됩니다.</span></div>}
    {video && <div className="video-result">
      <div className="preview">
        {play ? <iframe title={video.title} src={'https://www.youtube-nocookie.com/embed/' + video.id + '?autoplay=1'}
          allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen />
          : <>{video.thumbnail && <img src={video.thumbnail} alt="" referrerPolicy="no-referrer" />}
            {video.embeddable && <button type="button" className="play" onClick={() => setPlay(true)} aria-label="미리보기 재생"><Icon name="play" size={23} /></button>}</>}
      </div>
      <h3>{video.title}</h3><p>{video.channel}{video.seconds !== null && ' · ' + time(video.seconds)}</p>
      <a className="text-link" href={'https://www.youtube.com/watch?v=' + video.id} target="_blank" rel="noreferrer">YouTube에서 열기</a>
    </div>}
  </section>;
}

function sendFile(id: string, file: File, xhr: XMLHttpRequest, onProgress: (value: number) => void) {
  return new Promise<Job>((resolve, reject) => {
    xhr.open('PUT', '/api/conversions/' + id + '/input');
    xhr.timeout = 245000;
    xhr.upload.onprogress = (event) => onProgress(Math.min(100, event.loaded / file.size * 100));
    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText);
        if (xhr.status === 202) resolve(data);
        else reject(new RequestError(data.error, data.retryAfter));
      } catch { reject(new RequestError('upload_failed')); }
    };
    xhr.onerror = () => reject(new RequestError('upload_failed'));
    xhr.ontimeout = () => reject(new RequestError('upload_timeout'));
    xhr.onabort = () => reject(new RequestError('cancelled'));
    xhr.send(file);
  });
}

function Converter({ maxUpload, onExpired }: { maxUpload: number; onExpired: (error: unknown) => void }) {
  const [file, setFile] = useState<File>();
  const [format, setFormat] = useState<'mp4' | 'mp3'>('mp4');
  const [videoQuality, setVideoQuality] = useState('720');
  const [audioQuality, setAudioQuality] = useState('192');
  const [drag, setDrag] = useState(false);
  const [note, setNote] = useState('');
  const [starting, setStarting] = useState(false);
  const [job, setJob] = useState<Job>();
  const [uploadProgress, setUploadProgress] = useState(0);
  const [deleteAfter, setDeleteAfter] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const transfer = useRef<XMLHttpRequest | null>(null);
  const busy = starting || Boolean(job && ['waiting', 'uploading', 'probing', 'converting'].includes(job.phase));

  useEffect(() => () => transfer.current?.abort(), []);
  useEffect(() => {
    if (!job || !['probing', 'converting', 'ready'].includes(job.phase)) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const cycle = async () => {
      try {
        const next = await request<Job>('conversions/' + job.id);
        if (stopped) return;
        setJob(next);
        if (next.error) setNote(messages[next.error] ?? messages.conversion_failed);
        if (next.phase === 'expired') setNote(messages.expired);
        if (['probing', 'converting', 'ready'].includes(next.phase)) timer = setTimeout(cycle, next.phase === 'ready' ? 5000 : 2000);
      } catch (error) {
        if (stopped) return;
        onExpired(error);
        setNote(message(error));
        if (error instanceof RequestError && ['not_found', 'unauthorized'].includes(error.code)) {
          setJob(undefined);
        } else {
          timer = setTimeout(cycle, 5000);
        }
      }
    };
    timer = setTimeout(cycle, job.phase === 'ready' ? 5000 : 2000);
    return () => { stopped = true; clearTimeout(timer); };
  }, [job?.id, job?.phase, onExpired]); 

  function pick(files: FileList | null) {
    if (!files?.length || busy) return;
    if (files.length !== 1) { setNote('파일을 한 개씩 선택해 주세요.'); return; }
    const next = files[0];
    setJob(undefined);
    setFile(undefined);
    setNote('');
    if (next.size > maxUpload) { setNote(messages.too_large); return; }
    if (!next.size) { setNote(messages.empty); return; }
    setFile(next);
  }
  async function start() {
    if (!file || busy) return;
    setStarting(true);
    setNote('');
    setJob(undefined);
    setUploadProgress(0);
    try {
      const waiting = await request<Job>('conversions', 'POST', { name: file.name, format, quality: format === 'mp4' ? videoQuality : audioQuality });
      const xhr = new XMLHttpRequest();
      transfer.current = xhr;
      setJob({ ...waiting, phase: 'uploading' });
      setStarting(false);
      setJob(await sendFile(waiting.id, file, xhr, setUploadProgress));
    } catch (error) {
      onExpired(error);
      setNote(message(error));
      setJob((current) => current?.phase === 'uploading' ? undefined : current);
    } finally { transfer.current = null; setStarting(false); }
  }
  async function cancelCurrent() {
    if (!job || cancelling) return;
    setCancelling(true);
    try {
      setJob(await request<Job>('conversions/' + job.id, 'DELETE'));
      transfer.current?.abort();
      setNote(messages.cancelled);
    } catch (error) { onExpired(error); setNote(message(error)); }
    finally { setCancelling(false); }
  }

  const percent = job?.phase === 'uploading' ? uploadProgress : job?.progress ?? 0;
  const progressLabel = job?.phase === 'uploading' ? '업로드 중' : job?.phase === 'probing' ? '파일 확인 중' : job?.phase === 'ready' ? '변환 완료' : '변환 중';
  return <section className="panel">
    <div className="heading"><span className="section-icon"><Icon name="film" /></span><div><h2>파일 변환</h2><p>내 미디어 파일을 원하는 형식으로 저장하세요.</p></div></div>
    <input ref={input} type="file" hidden onChange={(event) => { pick(event.target.files); event.target.value = ''; }} />
    <div className={'drop' + (drag ? ' dragging' : '')}
      onDragOver={(event) => { event.preventDefault(); if (!busy) setDrag(true); }}
      onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDrag(false); }}
      onDrop={(event) => { event.preventDefault(); setDrag(false); pick(event.dataTransfer.files); }}>
      <span className="drop-icon"><Icon name={file ? 'film' : 'upload'} /></span>
      <button className="file-button" disabled={busy} onClick={() => input.current?.click()}>{file?.name ?? '파일 선택'}</button>
      <span>{file ? (file.size / 1000000).toLocaleString('ko', { maximumFractionDigits: 2 }) + ' MB' : '여기에 끌어다 놓기 · 최대 ' + maxUpload / 1000000 + ' MB'}</span>
    </div>
    <fieldset disabled={busy}><legend>파일 형식</legend><div className="formats">
      {(['mp4', 'mp3'] as const).map((value) => <label key={value} className="option format">
        <input type="radio" name="format" checked={format === value} onChange={() => setFormat(value)} />
        <span><Icon name={value === 'mp4' ? 'film' : 'sound'} size={17} />{value.toUpperCase()} <small>{value === 'mp4' ? '영상' : '오디오'}</small></span>
      </label>)}
    </div></fieldset>
    <fieldset disabled={busy}><legend>{format === 'mp4' ? '해상도' : '오디오 음질'}</legend><div className="qualities">
      {(format === 'mp4' ? videoOptions : audioOptions).map(([value, label]) => <label key={value} className="option">
        <input type="radio" name="quality" checked={value === (format === 'mp4' ? videoQuality : audioQuality)}
          onChange={() => format === 'mp4' ? setVideoQuality(value) : setAudioQuality(value)} /><span>{label}</span>
      </label>)}
    </div></fieldset>
    <Note>{note}</Note>
    {job && (busy || job.phase === 'ready') && <div className="job">
      <div className="job-top"><strong>{progressLabel}</strong><strong>{Math.floor(percent)}%</strong></div>
      <progress value={percent} max={100} aria-label={progressLabel} />
      {job.phase !== 'uploading' && <p>경과 {time(job.elapsed)}{job.phase !== 'ready' && ' · 남은 시간 ' + (job.eta === null ? '계산 중' : time(job.eta))}</p>}
    </div>}
    {job?.phase === 'ready' ? <div className="actions">
      <button className="secondary" onClick={start}>다시 변환</button>
      <a className="primary" download href={'/api/conversions/' + job.id + '/download' + (deleteAfter ? '?delete=1' : '')}><Icon name="download" size={17} />다운로드</a>
    </div> : <button className={busy && job ? 'secondary action' : 'primary action'} disabled={busy ? !job || cancelling : !file}
      onClick={busy ? cancelCurrent : start}>{busy ? (cancelling ? '취소 중…' : job ? '작업 취소' : '작업 준비 중…') : '변환 시작'}</button>}
    {job?.phase === 'ready' && <label className="delete"><input type="checkbox" checked={deleteAfter} onChange={(event) => setDeleteAfter(event.target.checked)} />다운로드 후 서버에서 삭제</label>}
  </section>;
}
