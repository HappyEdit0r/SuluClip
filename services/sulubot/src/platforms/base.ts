import type { ChatMessage, Platform, PlatformEvent, Port } from "../core/types.js";

export interface Hooks {
  message(m: ChatMessage): void; event(e: PlatformEvent): void;
  status(s: "connecting" | "on" | "waiting" | "error", note?: string): void;
  /** new keys from the platform (they are replaced now and then): kept, locked, in the database */
  keep(secret: Record<string, unknown>): Promise<void>;
}
export interface Link extends Port { platform: Platform; start(): Promise<void>; stop(): Promise<void> }
/** Signing in again is needed: trying more often won't help. */
export class SignInAgain extends Error {}

/** Our own messages come back as chat. The bot may write as the streamer's own account, so the name alone doesn't
 *  tell; what was just sent does. */
export class Echo {
  private ids = new Set<string>(); private texts: { t: string; at: number }[] = [];
  private norm = (t: string) => t.replace(/\s+/g, " ").trim().toLowerCase();
  sending(t: string) { this.texts.push({ t: this.norm(t), at: Date.now() }); if (this.texts.length > 50) this.texts.shift(); }
  sent(id?: string) { if (!id) return; this.ids.add(id); if (this.ids.size > 300) this.ids.delete(this.ids.values().next().value!); }
  mine(id: string, text: string) {
    if (this.ids.has(id)) return true;
    const i = this.texts.findIndex(x => x.t === this.norm(text) && Date.now() - x.at < 60000);
    if (i < 0) return false;
    this.texts.splice(i, 1);
    return true;
  }
}
/** Never more than `n` in `ms`; the rest waits its turn, up to `queue` of them. */
export class Pace {
  private at: number[] = []; private chain = Promise.resolve(); private waiting = 0;
  constructor(private n: number, private ms: number, private queue = 30) {}
  run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.waiting >= this.queue) return Promise.reject(new Error("Too many messages at once."));
    this.waiting++;
    const p = this.chain.then(async () => {
      this.at = this.at.filter(t => t > Date.now() - this.ms);
      if (this.at.length >= this.n) await new Promise(r => setTimeout(r, this.at[0]! + this.ms - Date.now()));
      this.at.push(Date.now());
      return fn();
    }).finally(() => { this.waiting--; });
    this.chain = p.then(() => {}, () => {});
    return p;
  }
}
export const nap = (ms: number, s?: AbortSignal) => new Promise<void>(r => { const t = setTimeout(done, ms); function done() { clearTimeout(t); s?.removeEventListener("abort", done); r(); } s?.addEventListener("abort", done); if (s?.aborted) done(); });
export const cardText = (c: { title: string; text?: string; url?: string }) => [c.title, c.text, c.url].filter(Boolean).join(" ");
