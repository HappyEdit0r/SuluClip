/** Keeps one live connection per connected platform, and picks up changes made in the dashboard. */
import { Worker } from "bullmq";
import { db } from "../db/client.js";
import { Discord, type DiscordMeta } from "../platforms/discord.js";
import { Keyring, type App, type Tokens } from "../platforms/oauth.js";
import { Twitch } from "../platforms/twitch.js";
import { YouTube } from "../platforms/youtube.js";
import type { Hooks, Link } from "../platforms/base.js";
import { connection, listen, OUT, publish, redis } from "./bus.js";
import { env } from "./config.js";
import { seal, unseal } from "./crypto.js";
import { Engine } from "./engine.js";
import { log, redact } from "./log.js";
import { forgetSettings } from "./settings.js";
import { clean } from "./text.js";
import type { OutJob, Platform } from "./types.js";

export const pacificDay = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });     // YouTube's allowance starts again then
export const youtubeKey = (clientId: string) => `${env.prefix}:ytunits:${clientId}:${pacificDay()}`;

export class Hub {
  readonly links = new Map<string, { link: Link; stamp: string }>();
  readonly engine = new Engine((ws, p) => this.links.get(`${ws}:${p}`)?.link);
  private worker: Worker | null = null; private stops: (() => void)[] = []; private timers: NodeJS.Timeout[] = [];

  async start() {
    await this.sync();
    this.stops.push(await listen("poke", ws => { forgetSettings(ws); void this.sync(ws).catch(e => log(ws, "error", "bot", e)); }));
    this.timers.push(setInterval(() => void this.sync().catch(() => {}), 60000), setInterval(() => void this.engine.watch().catch(() => {}), 3000));
    this.worker = new Worker(OUT, async j => this.out(j.data as OutJob), { connection: connection(), concurrency: 5 });
    this.worker.on("failed", (j, e) => { if (j && j.attemptsMade >= (j.opts.attempts ?? 1)) void log((j.data as OutJob).ws, "warn", "bot", `Couldn't send: ${e.message}`); });
    this.worker.on("error", () => {});
  }
  async stop() {
    this.timers.forEach(clearInterval); this.stops.forEach(f => f());
    await this.worker?.close();
    await Promise.allSettled([...this.links.values()].map(l => l.link.stop())); this.links.clear();
  }
  /** Start what is new, stop what is gone, restart what changed. */
  async sync(ws?: string) {
    const rows = await db.connection.findMany({ where: { enabled: true, ...(ws ? { ws } : {}) } }), want = new Set<string>();
    for (const r of rows) {
      const key = `${r.ws}:${r.platform}`, stamp = `${r.id}|${JSON.stringify(r.meta)}`; want.add(key);
      if (this.links.get(key)?.stamp === stamp) continue;
      await this.links.get(key)?.link.stop().catch(() => {});
      try { const link = this.make(r); this.links.set(key, { link, stamp }); void link.start(); }
      catch (e) { await this.say(r.id, r.ws, r.platform, "error", redact(e)); }
    }
    for (const [key, l] of this.links) if ((!ws || key.startsWith(ws + ":")) && !want.has(key)) { this.links.delete(key); await l.link.stop().catch(() => {}); }
  }
  private async say(id: string, ws: string, platform: string, status: string, note = "") {
    await db.connection.updateMany({ where: { id }, data: { status, error: note.slice(0, 300) } });
    await publish(ws, { type: "status", platform, status, note });
  }
  private make(r: { id: string; ws: string; platform: string; secret: string; meta: unknown }): Link {
    const where = `${r.ws}:${r.platform}`, s = unseal<App & Tokens & { token?: string }>(r.secret, where), meta = r.meta as Record<string, string>;
    let last = "";
    const h: Hooks = {
      message: m => void this.engine.message(m).catch(e => log(r.ws, "error", "chat", e)),
      event: e => void this.engine.event(e).catch(x => log(r.ws, "error", "events", x)),
      status: (st, note = "") => { if (last === st + note) return; last = st + note; void this.say(r.id, r.ws, r.platform, st, redact(note)); if (st === "error") void log(r.ws, "warn", r.platform, note); },
      keep: async sec => { await db.connection.updateMany({ where: { id: r.id }, data: { secret: seal(sec, where) } }); },
    };
    if (r.platform === "discord") return new Discord(r.ws, s.token!, meta as unknown as DiscordMeta, h);
    const keys = new Keyring(r.platform as "twitch" | "youtube", { clientId: s.clientId, clientSecret: s.clientSecret }, { access: s.access, refresh: s.refresh, until: s.until }, h.keep);
    if (r.platform === "twitch") return new Twitch(r.ws, keys, { id: meta.id!, login: meta.login! }, h);
    return new YouTube(r.ws, keys, { id: meta.id!, name: meta.name! }, h, { max: env.youtubeUnits, used: async () => Number(await redis.get(youtubeKey(s.clientId)) ?? 0),
      spend: async n => { const k = youtubeKey(s.clientId); await redis.incrby(k, n); await redis.expire(k, 172800); } });
  }
  async out(j: OutJob) {
    const on = (p: Platform) => this.links.get(`${j.ws}:${p}`)?.link;
    if (j.do === "send") {
      const bad: string[] = [];
      for (const p of j.platforms) { const l = on(p); if (l) await l.send(clean(j.text, p), { channel: p === "discord" ? j.channel : undefined, card: j.card }).catch(e => bad.push(`${p}: ${e.message}`)); }
      if (bad.length) await log(j.ws, "warn", "bot", `Not sent. ${bad.join(" ")}`);          // not tried again: another platform may have it already
      return;
    }
    if (j.do === "remove") return on(j.platform)?.remove({ id: j.id, channel: j.channel });
    if (j.do === "timeout") return on(j.platform)?.timeout(j.uid, j.seconds, j.reason);
    if (j.do === "ban") return on(j.platform)?.ban(j.uid, j.reason);
    const d = on("discord") as Discord | undefined; if (!d) return;
    if (j.do === "menu") await d.menu(j.id).catch(e => log(j.ws, "warn", "discord", e));
    if (j.do === "ticketPanel") await d.ticketPanel(j.channel).catch(e => log(j.ws, "warn", "discord", e));
  }
}
