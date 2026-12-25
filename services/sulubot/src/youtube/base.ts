import type { ChatMessage, Live, StreamEvent } from "../core/types.js";

export interface Hooks {
  message(m: ChatMessage): void; event(e: StreamEvent): void;
  status(s: "connecting" | "on" | "waiting" | "error", note?: string): void;
  /** the livestream the bot is in, or null; `mod`: whether SULUBOT is a moderator there (null: not known yet) */
  live(l: (Live & { chat: string; mod: boolean | null }) | null): void;
}
/** Signing in again is needed: trying more often won't help. */
export class SignInAgain extends Error {}

/** Our own messages come back as chat. When the bot writes as the streamer's own channel, the name alone doesn't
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

/** The JSON objects in an answer that arrives bit by bit: `[{…},` … `{…}]` or one after another. */
export async function* objects(parts: AsyncIterable<Uint8Array>): AsyncGenerator<Record<string, any>> {
  const dec = new TextDecoder(); let buf = "", i = 0, depth = 0, from = -1, str = false, esc = false;
  for await (const p of parts) {
    buf += dec.decode(p, { stream: true });
    for (; i < buf.length; i++) {
      const c = buf[i];
      if (str) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') str = false; continue; }
      if (c === '"') { if (depth) str = true; continue; }
      if (c === "{" && depth++ === 0) from = i;
      if (c === "}" && depth && --depth === 0) { yield JSON.parse(buf.slice(from, i + 1)); buf = buf.slice(i + 1); i = -1; from = -1; }
    }
    if (!depth) { buf = ""; i = 0; }
    if (buf.length > 8e6) throw new Error("YouTube sent something too long.");
  }
}
