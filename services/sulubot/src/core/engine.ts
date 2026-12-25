import { fromEvent, happened } from "../automation/automations.js";
import { ask } from "../clip-events/suluclip.js";
import { Highlights } from "../clip-events/highlights.js";
import { command, type Room } from "../commands/commands.js";
import { db } from "../database/client.js";
import { enter } from "../giveaways/giveaways.js";
import { seen } from "../loyalty/points.js";
import { judge } from "../moderation/moderation.js";
import { punish } from "../moderation/punish.js";
import { sha } from "../security/crypto.js";
import { restart } from "../timers/timers.js";
import { videoId } from "../youtube/link.js";
import { count, countLine, get, once, publish, put, remember } from "./bus.js";
import { settings } from "./settings.js";
import { clean, fill, today } from "./text.js";
import { RANK, YT, type ChatMessage, type StreamEvent } from "./types.js";

/** Everything that happens to one chat message, in order. `room` says what is live and how to answer. */
export class Engine {
  private marks = new Map<string, Highlights>(); private lines = new Map<string, number>(); private turns = new Map<string, Promise<void>>();
  constructor(private room: (ws: string) => Room) {}
  private high(ws: string) { let h = this.marks.get(ws); if (!h) this.marks.set(ws, h = new Highlights()); return h; }

  /** Messages are looked at and shown one after another, so chat stays in order; answering them may take its time. */
  async message(m: ChatMessage): Promise<void> {
    const p = (this.turns.get(m.ws) ?? Promise.resolve()).then(() => this.look(m)); const quiet = p.then(() => {}, () => {}); this.turns.set(m.ws, quiet);
    await (await p)?.();
  }
  private async look(m: ChatMessage): Promise<(() => Promise<void>) | void> {
    if (!m.text.trim() || !m.uid || !await once(3600, "seen", m.ws, m.id)) return;                  // the same message can arrive twice
    m.text = m.text.slice(0, 500); m.name = m.name.slice(0, 60);
    const s = await settings(m.ws), room = this.room(m.ws), port = room.port, day = today(m.at), known = m.bot || RANK[m.role] >= RANK.moderator ? "" : await this.known(m.ws, m.uid);
    if (known === "regular" && RANK[m.role] < RANK.regular) m.role = "regular";
    const shown = { type: "chat", id: m.id, uid: m.uid, name: m.name, text: m.text, role: m.role, at: m.at, bot: !!m.bot }, show = async () => { await remember(m.ws, shown); await publish(m.ws, shown); };
    if (s.bot.logDays) await db.chatLog.create({ data: { ws: m.ws, video: room.live?.video ?? "", msg: m.id, uid: m.uid, name: m.name, role: m.role, text: m.text, bot: !!m.bot, at: new Date(m.at) } });
    if (m.bot) return show();                                                                         // the bot never answers itself: no endless loops
    await db.dayStat.upsert({ where: { ws_day_platform: { ws: m.ws, day, platform: YT } }, create: { ws: m.ws, day, platform: YT, messages: 1 }, update: { messages: { increment: 1 } } });

    const often = { same: await count(60, "same", m.ws, m.uid, sha(m.text.toLowerCase().trim()).slice(0, 16)), fast: await count(10, "fast", m.ws, m.uid) };
    const song = s.songs.on && new RegExp(`^\\${s.prefix}(sr|songrequest)\\s+\\S+$`, "i").test(m.text) && !!videoId(m.text);                                            // asking for a song needs a link
    const bad = judge(m, s.mod, often, song || (s.mod.linksDo !== "off" && !!await get(`permit:${m.ws}:${m.uid}`)));
    if (bad) {
      const removes = !s.mod.dryRun && !/^(log|review)$/.test(bad.act); if (!removes) await show();     // what is to be removed is never shown on stream
      return async () => {
        const did = await punish(m, bad, s.mod, port); if (/^(delete|warn|timeout|ban)$/.test(did)) await db.chatLog.updateMany({ where: { ws: m.ws, msg: m.id }, data: { gone: did } });
        if (did === "log" || did.startsWith("would")) await this.answer(m, room, known);               // removed or waiting for a look: earns nothing, starts nothing
      };
    }
    await show(); return () => this.answer(m, room, known);
  }
  private async answer(m: ChatMessage, room: Room, known: string) {
    const s = await settings(m.ws), port = room.port, say = async (t: string) => { const x = clean(t); if (x) await port?.send(x); };
    this.high(m.ws).chat(m); await countLine(m.ws); this.lines.set(m.ws, (this.lines.get(m.ws) ?? 0) + 1);
    if (known === "blocked") return;                                                                 // the bot doesn't hear them
    const earn = s.points.on && s.points.perMessage > 0 && await once(s.points.everySec, "earn", m.ws, m.uid) ? s.points.perMessage : 0, fresh = await seen(m, earn);
    if (s.welcome.on && RANK[m.role] < RANK.moderator && (s.welcome.who === "new" ? fresh : await once(43200, "welcome", m.ws, room.live?.video ?? "", m.uid)) && await count(60, "welcomes", m.ws) <= s.welcome.perMin)
      await port?.send(clean(fill(s.welcome.text, { user: m.name, args: [] })), { low: true }).catch(() => {});
    const g = await enter(m);
    if (g === "poor") await say(`@${m.name} you don't have enough ${s.points.name} to enter.`);
    if (g) return;
    if (await command(m, say, room)) return;
    await happened({ ws: m.ws, type: "keyword", name: m.name, uid: m.uid, text: m.text, role: m.role });
  }
  /** Regular, blocked, or neither. Kept for a minute, so a busy chat doesn't ask the database every time. */
  private async known(ws: string, uid: string): Promise<"regular" | "blocked" | ""> {
    const k = `who:${ws}:${uid}`, had = await get<"regular" | "blocked" | "">(k); if (had !== null) return had;
    const r = await db.regular.findUnique({ where: { ws_uid: { ws, uid } } }), is = r ? r.blocked ? "blocked" : "regular" : ""; await put(k, is, 60); return is;
  }

  async event(e: StreamEvent): Promise<void> {
    try { await db.streamEvent.create({ data: { ws: e.ws, platform: YT, kind: e.kind, name: e.name.slice(0, 80), amount: e.amount, text: e.text.slice(0, 300), dedupe: e.dedupe } }); }
    catch (x) { if ((x as { code?: string }).code === "P2002") return; throw x; }                    // already told
    if (e.kind === "online") await restart(e.ws);
    if (e.history) return;
    await publish(e.ws, { type: "event", kind: e.kind, name: e.name, amount: e.amount, text: e.text.slice(0, 200), at: e.at });
    if (e.kind !== "online" && e.kind !== "offline") this.high(e.ws).event(e.kind);
    await happened(fromEvent(e));
  }

  /** Every few seconds: tell SuluClip how busy chat is, and when chat goes wild, ask its AI to look at that moment. */
  async watch(): Promise<void> {
    const busy = [...this.lines]; this.lines.clear();
    for (const [ws, n] of busy) await ask("chat", ws, { n }, 4000).catch(() => {});
    for (const [ws, h] of this.marks) {
      const s = await settings(ws), sig = s.highlights.on ? h.take(s.highlights.score) : null;
      if (!sig) continue;
      try {
        const r = await ask<{ job: string; t: number }>("mark", ws, { platform: YT, why: sig.why.join(", ") });
        await db.highlight.create({ data: { ws, job: r.job, streamAt: r.t, score: sig.score, signals: { ...sig } } });
        await publish(ws, { type: "highlight", score: sig.score, why: sig.why, at: Date.now() });
        await happened({ ws, type: "highlight", name: "chat", amount: sig.score });
      } catch { /* nothing is being recorded: a hint with no footage is no use */ }
    }
  }
}
