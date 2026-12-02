export type Format = 'mp4' | 'mp3';
export type Mp4Mode = 'original' | 'compatible';
export type Theme = 'light' | 'dark' | 'system';
export type Settings = { folder: string; theme: Theme };
export type RecordItem = { id: string; name: string; path: string; at: string; format: Format };
export type Video = { id: string; title: string; channel: string; duration: number; thumbnail?: string; heights: number[]; audio: boolean };
export type Job = { phase: string; progress: number | null; elapsed: number; eta: number | null; speed: string; notice?: string; error?: string; detail?: string; item?: RecordItem };
export type JobInput = { source: 'youtube' | 'file'; input: string; format: Format; quality: string; name: string; mode?: Mp4Mode; gpu?: boolean };
export type Reply<T> = { ok: true; value: T } | { ok: false; error: string; detail?: string };
export interface Desktop {
  state(): Promise<Reply<{ settings: Settings; history: RecordItem[] }>>;
  theme(theme: Theme): Promise<Reply<void>>;
  folder(): Promise<Reply<string | undefined>>;
  file(): Promise<Reply<string | undefined>>;
  drop(file: File): Promise<Reply<string>>;
  paste(): Promise<Reply<string>>;
  copy(text: string): Promise<Reply<void>>;
  inspect(url: string): Promise<Reply<Video>>;
  start(input: JobInput): Promise<Reply<void>>;
  cancel(): Promise<Reply<void>>;
  reveal(id: string): Promise<Reply<void>>;
  remove(id: string): Promise<Reply<void>>;
  versions(): Promise<Reply<Record<string, string>>>;
  update(): Promise<Reply<string>>;
  onJob(callback: (job: Job) => void): () => void;
}
declare global { interface Window { desktop: Desktop } }
