export type Format = 'mp4' | 'mp3';
export type Mp4Mode = 'original' | 'compatible';
export type Theme = 'light' | 'dark' | 'system';
export type SidebarLayout = 'compact' | 'expanded';
export type Settings = { folder: string; theme: Theme; checkAppUpdates: boolean; autoUpdateYt: boolean; sidebar?: SidebarLayout };
export type AppUpdate = { version: string; notes: string; bytes: number; mode: 'installed' | 'portable' | 'manual' };
export type UpdateState = {
  theme: Theme; versions: Record<string, string>; latestApp?: string; latestYt?: string;
  checkedAt?: string; message: string; progress: number | null;
  offer?: AppUpdate; busy: boolean; canSkip: boolean; notice?: string;
};
export type RecordItem = { id: string; name: string; path: string; at: string; format: Format };
export type Video = { id: string; title: string; channel: string; duration: number; thumbnail?: string; heights: number[]; audio: boolean };
export type Job = { phase: string; progress: number | null; elapsed: number; eta: number | null; speed: string; notice?: string; error?: string; detail?: string; item?: RecordItem };
export type JobInput = { source: 'youtube' | 'file'; input: string; format: Format; quality: string; name: string; mode?: Mp4Mode; gpu?: boolean };
export type QueueOptions = Omit<JobInput, 'source' | 'input'>;
export type QueueStatus = 'waiting' | 'running' | 'done' | 'failed' | 'cancelled' | 'interrupted';
export type VideoQuality = { height: number; fps?: number; hdr?: boolean };
export type QueueMedia = Pick<Video, 'title' | 'channel' | 'duration'> & { output?: VideoQuality };
export type QueueRow = { id: string; videoId: string; title?: string; media?: QueueMedia; format: Format; quality: string; status: QueueStatus; error?: string; detail?: string; item?: RecordItem };
export type QueueState = { revision: number; enabled: boolean; rows: QueueRow[]; issue?: string; blocked: boolean };
export type QueueCommand = { action: 'resume' | 'pause' } |
  { action: 'up' | 'down' | 'remove' | 'cancel' | 'retry'; id: string };
export type QueueAdd = { links: string; options: QueueOptions; start: boolean };
export type QueueAddResult = { added: number; issues: { line: number; error: string }[] };
export type QueueProgress = { id: string; job: Job; title?: string; media?: QueueMedia };
export type Reply<T> = { ok: true; value: T } | { ok: false; error: string; detail?: string };
export interface Desktop {
  state(): Promise<Reply<{ settings: Settings; history: RecordItem[] }>>;
  theme(theme: Theme): Promise<Reply<void>>;
  sidebar(layout: SidebarLayout): Promise<Reply<void>>;
  folder(): Promise<Reply<string | undefined>>;
  file(): Promise<Reply<string | undefined>>;
  drop(file: File): Promise<Reply<string>>;
  paste(): Promise<Reply<string>>;
  copy(text: string): Promise<Reply<void>>;
  inspect(url: string): Promise<Reply<Video>>;
  start(input: JobInput): Promise<Reply<void>>;
  cancel(): Promise<Reply<void>>;
  queueState(): Promise<Reply<QueueState & { active?: QueueProgress }>>;
  queueAdd(input: QueueAdd): Promise<Reply<QueueAddResult>>;
  queueCommand(command: QueueCommand): Promise<Reply<void>>;
  onQueue(callback: (state: QueueState) => void): () => void;
  onQueueProgress(callback: (progress: QueueProgress) => void): () => void;
  onUpdateWait(callback: (waiting: boolean) => void): () => void;
  reveal(id: string): Promise<Reply<void>>;
  remove(id: string): Promise<Reply<void>>;
  updateState(): Promise<Reply<UpdateState>>;
  updatePreferences(value: Pick<Settings, 'checkAppUpdates' | 'autoUpdateYt'>): Promise<Reply<void>>;
  checkUpdates(): Promise<Reply<void>>;
  applyUpdate(): Promise<Reply<void>>;
  skipUpdate(): Promise<Reply<void>>;
  onUpdate(callback: (state: UpdateState) => void): () => void;
  onJob(callback: (job: Job) => void): () => void;
}
declare global { interface Window { desktop: Desktop } }
