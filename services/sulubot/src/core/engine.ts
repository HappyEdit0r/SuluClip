import { db } from "../db/client.js";
import { count, countLine, once, publish, remember } from "./bus.js";
import { fromEvent, happened } from "./automations.js";
import { command } from "./commands.js";
import { sha } from "./crypto.js";
import { enter } from "./giveaways.js";
import { Highlights } from "./highlights.js";
import { log } from "./log.js";
import { judge } from "./moderation.js";
import { levelAt, who } from "./points.js";
import { settings } from "./settings.js";
import { ask } from "./suluclip.js";
import { clean, today } from "./text.js";
import type { ChatMessage, Platform, PlatformEvent, Port } from "./types.js";

/** Everything that happens to one chat message, on any platform, in order. `port` says how to answer there. */
export class Engine {
  private marks = new Map<string, Highlights>();
  constructor(private port: (ws: string, p: Platform) => Port | undefined) {}

  async message(m: ChatMessage): Promise<void> {
    if (m.bot || !m.text.trim()) return;                                      // bots never answer bots: no endless loops
    if (!await once(3600, "seen", m.ws, m.platform, m.id)) return;            // platforms may deliver a message twice
    m.text = m.text.slice(0, 2000); m.name = m.name.slice(0, 60);
    const port = this.port(m.ws, m.platform), s = await settings(m.ws), day = today(m.at);
    const say = async (t: string) => { const x = clean(t, m.platform); if (x) await port?.send(x, { channel: m.channel }); };
    const shown = { id: m.id, platform: m.platform, channel: m.channel, uid: m.uid, name: m.name, text: m.text.slice(0, 500), role: m.role, at: m.at };
    const key = { ws_day_platform: { ws: m.ws, day, platform: m.platform } };
    await db.dayStat.upsert({ where: key, create: { ws: m.ws, day, platform: m.platform, messages: 1 }, update: { messages: { increment: 1 } } });

    const same = await count(60, "same", m.ws, m.platform, m.uid, sha(m.text.toLowerCase().trim()).slice(0, 16));
    const bad = judge(m, s.mod, same);
    if (bad) {
      await this.punish(m, bad.rule, bad.act, port);
      if (bad.act !== "log") return;                                          // a removed message earns nothing and starts nothing
    }
    await remember(m.ws, shown); await publish(m.ws, { type: "chat", ...shown });
    if (m.platform !== "discord") { let h = this.marks.get(m.ws); if (!h) this.marks.set(m.ws, h = new Highlights()); h.chat(m); await countLine(m.ws); }

    await this.loyal(m, say);
    const g = await enter(m);
    if (g === "poor") await say(`@${m.name} you don't have enough ${s.points.name} to enter.`);
    if (g) return;
    if (await command(m, say)) return;
    await happened({ ws: m.ws, type: "keyword", platform: m.platform, name: m.name, uid: m.uid, text: m.text, role: m.role });
  }

  private async punish(m: ChatMessage, rule: string, act: "log" | "delete" | "warn" | "timeout" | "ban", port?: Port) {
    const s = (await settings(m.ws)).mod; let did: string = act;
    try {
      if (act !== "log") await port?.remove(m);
      if (act === "warn") {
        const v = await db.viewer.upsert({ where: who(m.ws, m.platform, m.uid), create: { ws: m.ws, platform: m.platform, uid: m.uid, name: m.name, warnings: 1 }, update: { warnings: { increment: 1 } } });
        if (v.warnings >= s.warnings) { did = "timeout"; await port?.timeout(m.uid, s.timeoutSec, rule); await db.viewer.update({ where: who(m.ws, m.platform, m.uid), data: { warnings: 0 } }); }
        else await port?.send(clean(`@${m.name} please stop (${rule}). Warning ${v.warnings} of ${s.warnings}.`, m.platform), { channel: m.channel });
      }
      if (act === "timeout") await port?.timeout(m.uid, s.timeoutSec, rule);
      if (act === "ban") await port?.ban(m.uid, rule);
    } catch (e) { did = `${act} failed`; await log(m.ws, "warn", m.platform, `Moderation: ${(e as Error).message}`); }
    await db.modLog.create({ data: { ws: m.ws, platform: m.platform, uid: m.uid, name: m.name, rule, action: did, text: m.text.slice(0, 300) } });
    await db.dayStat.updateMany({ where: { ws: m.ws, day: today(m.at), platform: m.platform }, data: { moderated: { increment: 1 } } });
    await publish(m.ws, { type: "mod", id: m.id, platform: m.platform, name: m.name, rule, action: did, at: Date.now() });
  }

  private async loyal(m: ChatMessage, say: (t: string) => Promise<void>) {
    const s = await settings(m.ws);
    const earn = s.points.on && s.points.perMessage > 0 && await once(s.points.everySec, "earn", m.ws, m.platform, m.uid);
    const xp = m.platform === "discord" && s.levels.on && await once(60, "xp", m.ws, m.uid) ? 15 + Math.floor(Math.random() * 11) : 0;
    const v = await db.viewer.upsert({ where: who(m.ws, m.platform, m.uid), create: { ws: m.ws, platform: m.platform, uid: m.uid, name: m.name, messages: 1, points: earn ? s.points.perMessage : 0, xp },
      update: { name: m.name, messages: { increment: 1 }, lastAt: new Date(), ...(earn ? { points: { increment: s.points.perMessage } } : {}), ...(xp ? { xp: { increment: xp } } : {}) } });
    const level = xp ? levelAt(v.xp) : v.level;
    if (level > v.level) { await db.viewer.update({ where: who(m.ws, m.platform, m.uid), data: { level } }); if (s.levels.tell) await say(`GG ${m.name}! You reached level ${level}.`); }
  }

  async event(e: PlatformEvent): Promise<void> {
    try { await db.streamEvent.create({ data: { ws: e.ws, platform: e.platform, kind: e.kind, name: e.name.slice(0, 80), amount: e.amount, text: e.text.slice(0, 300), dedupe: e.dedupe } }); }
    catch (x) { if ((x as { code?: string }).code === "P2002") return; throw x; }          // already told
    if (e.history) return;
    await publish(e.ws, { type: "event", kind: e.kind, platform: e.platform, name: e.name, amount: e.amount, text: e.text.slice(0, 200), at: e.at });
    if (e.kind !== "online" && e.kind !== "offline") { let h = this.marks.get(e.ws); if (!h) this.marks.set(e.ws, h = new Highlights()); h.event(e.kind); }
    if (e.kind === "online") {
      const s = await settings(e.ws);
      if (s.notify.on) await this.port(e.ws, "discord")?.send("", { channel: "notify", card: { title: s.notify.text.replaceAll("{name}", e.name).replaceAll("{title}", e.title ?? ""), text: e.title, url: e.url, color: e.platform === "twitch" ? 0x9146ff : 0xff0000 } })
        .catch(x => log(e.ws, "warn", "discord", `Live notice: ${x.message}`));
    }
    await happened(fromEvent(e));
  }

  /** Every few seconds: has chat gone wild? Then SuluClip's AI is asked to look at that moment. */
  async watch(): Promise<void> {
    for (const [ws, h] of this.marks) {
      const s = await settings(ws), sig = s.highlights.on ? h.take(s.highlights.score) : null;
      if (!sig) continue;
      try {
        const r = await ask<{ job: string; t: number }>("mark", ws, { why: sig.why.join(", ") });
        await db.highlight.create({ data: { ws, job: r.job, streamAt: r.t, score: sig.score, signals: { ...sig } } });
        await publish(ws, { type: "highlight", score: sig.score, why: sig.why, at: Date.now() });
        await happened({ ws, type: "highlight", name: "chat", amount: sig.score });
      } catch { /* nothing is being recorded: a hint with no footage is no use */ }
    }
  }
}
