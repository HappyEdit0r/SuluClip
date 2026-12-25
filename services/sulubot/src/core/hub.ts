/** Keeps the bot in the live chat of every channel it was asked to join, and picks up changes made in the dashboard. */
import { Worker } from "bullmq";
import { ask } from "../clip-events/suluclip.js";
import { db } from "../database/client.js";
import { log, redact } from "../security/log.js";
import { BOT, google, ME, type Row } from "../youtube/client.js";
import { YouTube } from "../youtube/link.js";
import type { Hooks } from "../youtube/base.js";
import { connection, drop, get, listen, OUT, publish, put } from "./bus.js";
import { Engine } from "./engine.js";
import { forgetSettings, settings } from "./settings.js";
import { clean } from "./text.js";
import type { OutJob, Port } from "./types.js";

export type Link = Port & Pick<YouTube, "start" | "stop" | "live" | "isMod">;
export class Hub {
  readonly links = new Map<string, { link: Link; stamp: string; channel: string }>();
  readonly engine = new Engine(ws => { const l = this.links.get(ws); return { live: l?.link.live ?? null, port: l?.link, channel: l?.channel ?? "" }; });
  private worker: Worker | null = null; private stops: (() => void)[] = []; private timers: NodeJS.Timeout[] = [];

  async start() {
    await this.sync();
    this.stops.push(await listen("poke", ws => { forgetSettings(ws); void this.sync(ws).catch(e => log(ws, "error", "bot", e)); }));
    this.timers.push(setInterval(() => { void this.sync().catch(() => {}); for (const ws of this.links.keys()) this.tellLive(ws); }, 60000), setInterval(() => void this.engine.watch().catch(() => {}), 3000));
    this.worker = new Worker(OUT, async j => this.out(j.data as OutJob, j.timestamp), { connection: connection(), concurrency: 5 });
    this.worker.on("error", () => {});
  }
  async stop() {
    this.timers.forEach(clearInterval); this.stops.forEach(f => f());
    await this.worker?.close();
    await Promise.allSettled([...this.links.values()].map(l => l.link.stop())); this.links.clear();
  }
  /** Join where it should be, leave where it shouldn't, start again where a sign-in changed. */
  async sync(ws?: string) {
    const rows = await db.connection.findMany({ where: { platform: { in: [ME, BOT] }, ...(ws ? { ws } : {}) } }), want = new Set<string>();
    for (const r of rows) {
      if (r.platform !== ME || !r.enabled) continue;
      const bot = rows.find(x => x.ws === r.ws && x.platform === BOT) ?? null, stamp = `${r.id}|${bot?.id ?? ""}`; want.add(r.ws);
      if (this.links.get(r.ws)?.stamp === stamp) { if (ws) { const mod = await get<boolean>(`mod:${ws}`); if (mod !== null) { await drop(`mod:${ws}`); this.links.get(ws)!.link.isMod(mod); } } continue; }
      await this.links.get(r.ws)?.link.stop();
      try { const link = this.make(r, bot); this.links.set(r.ws, { link, stamp, channel: (r.meta as { id?: string }).id ?? "" }); link.start(); }
      catch (e) { this.links.delete(r.ws); await this.say(r.id, r.ws, "error", redact(e)); }
    }
    for (const [key, l] of this.links) if ((!ws || key === ws) && !want.has(key)) { this.links.delete(key); await l.link.stop(); }
  }
  /** SuluClip records the stream when Auto best clips is on. Told every minute, so a recording that broke off starts again. */
  private tellLive(ws: string) { const l = this.links.get(ws), v = l?.link.live?.video; if (v) void ask("live", ws, { channel: l!.channel, video: v }, 15000).catch(() => {}); }
  private async say(id: string, ws: string, status: string, note = "") {
    await db.connection.updateMany({ where: { id }, data: { status, error: note.slice(0, 300) } });
    await publish(ws, { type: "status", status, note });
  }
  private make(r: Row, bot: Row | null): Link {
    let last = "";
    const h: Hooks = {
      message: m => void this.engine.message(m).catch(e => log(r.ws, "error", "chat", e)),
      event: e => { if (e.kind === "online") this.tellLive(r.ws); void this.engine.event(e).catch(x => log(r.ws, "error", "events", x)); },
      status: (st, note = "") => { if (last === st + note) return; last = st + note; void this.say(r.id, r.ws, st, redact(note)); if (st === "error") void log(r.ws, "warn", "youtube", note); },
      live: l => void (l ? put(`live:${r.ws}`, l, 90) : drop(`live:${r.ws}`)).catch(() => {}),
    };
    return new YouTube(r.ws, google(r), bot ? google(bot) : null, h, async () => { const b = (await settings(r.ws)).bot; return { as: b.speakAs, hours: b.hours }; });
  }
  async out(j: OutJob, asked = Date.now()) {
    const l = this.links.get(j.ws)?.link, no = (what: string) => (e: Error) => log(j.ws, "warn", "bot", `${what}: ${e.message}`);
    if (!l) return j.do === "send" && j.low ? undefined : log(j.ws, "warn", "bot", "The bot hasn't joined your channel, so nothing was sent.");
    if (j.do === "send") { if (Date.now() - asked > 120000) return; return void await l.send(clean(j.text), { low: j.low }).catch(no("Not sent")); }           // not tried again: chat has moved on, and it may have arrived
    if (j.do === "remove") return void await l.remove(j.id).catch(no("Not deleted"));
    if (j.do === "unban") return void await l.unban(j.ref).catch(no("Not undone"));
    const ref = await (j.do === "ban" ? l.ban(j.uid) : l.timeout(j.uid, j.seconds)).catch(async e => { await no(j.do === "ban" ? "Not banned" : "Not timed out")(e); return null; });
    if (j.log) await db.modLog.updateMany({ where: { id: BigInt(j.log), ws: j.ws }, data: ref === null ? { action: `${j.do} failed` } : { ref } });
  }
}
