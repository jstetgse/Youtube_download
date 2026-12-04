import { canonical, type Analyzed } from './tools';

type Entry = { value: Analyzed; expires: number };

export class AnalysisCache {
  private readonly entries = new Map<string, Entry>();
  private version?: string;

  constructor(private readonly analyze: (url: string, signal: AbortSignal) => Promise<Analyzed>,
    private readonly now = () => performance.now()) {}

  peek(id: string, version?: string) {
    if (!version || version !== this.version) return;
    const entry = this.entries.get(id);
    if (entry && entry.expires > this.now()) return entry.value.video;
  }

  async get(url: string, version: string | undefined, signal: AbortSignal, refresh = false) {
    signal.throwIfAborted();
    const { id, url: target } = canonical(url);
    if (this.version !== version) {
      this.entries.clear();
      this.version = version;
    }
    const entry = this.entries.get(id);
    this.entries.delete(id);
    if (!refresh && entry && entry.expires > this.now()) {
      this.entries.set(id, entry);
      return { analysis: entry.value, cached: true };
    }
    const analysis = await this.analyze(target, signal);
    signal.throwIfAborted();
    if (version && version === this.version) {
      if (this.entries.size >= 32) this.entries.delete(this.entries.keys().next().value!);
      this.entries.set(id, { value: analysis, expires: this.now() + 5 * 60_000 });
    }
    return { analysis, cached: false };
  }
}
