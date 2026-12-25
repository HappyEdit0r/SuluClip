import type { ChatMessage, EventKind } from "./types.js";

/** Chat as a hint that something happened. It only ever says "look here": SuluClip's own AI, or a person, decides
 *  whether there is a clip. Kept in memory, a few minutes per stream; no message text is stored. */
const LAUGH = /\b(?:lo+l|lmf?ao+|rofl|haha\w*|hehe\w*|kek\w*|omegalul|lulw?|icant)\b|ਹਾਹਾ|हाहा|ہاہا|😂|🤣|💀|😭/iu;
const HYPE = /\b(?:gg+|wp|poggers?|pog(?:champ)?|w+|lets? ?go+|omg|wtf|no way|insane|clutch|clip (?:it|that)|sirra|ghaint|kaim|att)\b|🔥|🤯|😱|👑|‼/iu;

export interface Signal { score: number; why: string[]; rate: number; usual: number; reactions: number; people: number }
interface Sec { t: number; n: number; react: number; who: Set<string> }

export class Highlights {
  private seen: Sec[] = [];
  private marks: { t: number; w: number; why: string }[] = [];
  private first = 0; private last = -1e9;
  constructor(private gap = 45) {}

  chat(m: Pick<ChatMessage, "uid" | "text" | "platform">, now = Date.now()) {
    const t = Math.floor(now / 1000);
    this.first ||= t;
    let s = this.seen.at(-1);
    if (!s || s.t !== t) this.seen.push(s = { t, n: 0, react: 0, who: new Set() });
    s.n++; s.who.add(m.platform + m.uid);
    if (LAUGH.test(m.text) || HYPE.test(m.text)) s.react++;
    while (this.seen.length && this.seen[0]!.t < t - 240) this.seen.shift();
  }
  event(kind: EventKind | "mark", now = Date.now()) {
    const w = { mark: 100, raid: 20, superchat: 25, cheer: 15, sub: 15, gift: 20, member: 15 }[kind as string];
    if (w) this.marks.push({ t: Math.floor(now / 1000), w, why: kind === "mark" ? "marked by a moderator" : kind });
    this.marks = this.marks.filter(x => x.t > now / 1000 - 60);
  }
  /** A look at the last ten seconds against the three minutes before. */
  look(now = Date.now()): Signal {
    const t = Math.floor(now / 1000), nowS = this.seen.filter(s => s.t > t - 10), before = this.seen.filter(s => s.t <= t - 15 && s.t > t - 195);
    const n = nowS.reduce((a, s) => a + s.n, 0), react = nowS.reduce((a, s) => a + s.react, 0), people = new Set(nowS.flatMap(s => [...s.who])).size;
    const span = Math.max(30, Math.min(180, t - 15 - this.first)), usual = before.reduce((a, s) => a + s.n, 0) / span, rate = n / 10;
    const why: string[] = []; let score = 0;
    const warm = t - this.first >= 60;                                  // the first minute has nothing to compare with
    if (warm && people >= 4 && rate >= 0.6) {                           // several people, not one person shouting
      const jump = rate / Math.max(usual, 0.2);
      if (jump >= 1.8) { score += Math.min(55, Math.round((jump - 1) * 22)); why.push(`chat ×${jump.toFixed(1)}`); }
      const share = react / Math.max(1, n);
      if (react >= 4 && share >= 0.3) { score += Math.min(35, Math.round(share * 45)); why.push(`${react} reactions`); }
    }
    for (const m of this.marks.filter(m => m.t > t - 15)) { score += m.w; if (!why.includes(m.why)) why.push(m.why); }
    return { score: Math.min(100, score), why, rate, usual, reactions: react, people };
  }
  /** The signal, when it is strong enough and the last one is long enough ago. */
  take(min: number, now = Date.now()): Signal | null {
    if (now / 1000 - this.last < this.gap) return null;
    const s = this.look(now);
    if (s.score < min) return null;
    this.last = now / 1000;
    this.marks = [];
    return s;
  }
}
