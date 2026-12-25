import { Worker } from "bullmq";
import { db } from "../db/client.js";
import { connection, lines, publish, queueOut, WORK, workQueue } from "./bus.js";
import { announce, chase, makeClip } from "./clips.js";
import { env } from "./config.js";
import { draw } from "./giveaways.js";
import { log } from "./log.js";
import { settings } from "./settings.js";
import { ask, Refused } from "./suluclip.js";
import { today } from "./text.js";
import { PLATFORMS, type Platform, type WorkJob } from "./types.js";

/** Messages that repeat: due by the clock, and only when chat has moved since the last one. */
export async function timers(now = Date.now()) {
  for (const t of await db.timer.findMany({ where: { enabled: true }, take: 1000 })) {
    if (!t.messages.length || now - t.lastAt.getTime() < t.everyMin * 60000) continue;
    const n = await lines(t.ws);
    if (n - t.linesAt < t.minLines && n >= t.linesAt) continue;
    const mine = await db.timer.updateMany({ where: { id: t.id, lastAt: t.lastAt }, data: { lastAt: new Date(now), linesAt: n, at: (t.at + 1) % t.messages.length } });
    if (mine.count) await queueOut({ do: "send", ws: t.ws, platforms: (t.platforms.length ? t.platforms : PLATFORMS.filter(p => p !== "discord")) as Platform[], text: t.messages[t.at % t.messages.length]! });
  }
}
/** One place for the day: the row is counted up first, so many questions at once can't get past the limit. */
export async function mayAsk(ws: string, max: number) {
  const day = today();
  await db.aiUse.createMany({ data: { ws, day }, skipDuplicates: true });
  return (await db.aiUse.updateMany({ where: { ws, day, count: { lt: max } }, data: { count: { increment: 1 } } })).count > 0;
}
async function ai(j: Extract<WorkJob, { do: "ai" }>) {
  const s = (await settings(j.ws)).ai, say = (text: string) => queueOut({ do: "send", ws: j.ws, platforms: [j.platform], channel: j.channel, text });
  if (!s.on) return;
  if (!await mayAsk(j.ws, s.perDay)) return void await say(`@${j.name} SuluAI has answered enough for today. See you tomorrow!`);
  try {
    const r = await ask<{ reply: string; tokens: number }>("ai", j.ws, { text: j.text, name: j.name, persona: s.persona, lang: s.lang, about: s.about }, 60000);
    await db.aiUse.update({ where: { ws_day: { ws: j.ws, day: today() } }, data: { tokens: { increment: r.tokens || 0 } } });
    await say(`@${j.name} ${r.reply}`);
  } catch (e) { await log(j.ws, "warn", "ai", e); if (e instanceof Refused && e.status === 409) await say(`@${j.name} ${e.message}`); }
}
export async function clean() {
  const old = (d: number) => new Date(Date.now() - d * 86400000);
  await db.botLog.deleteMany({ where: { at: { lt: old(14) } } }); await db.modLog.deleteMany({ where: { at: { lt: old(90) } } });
  await db.ledger.deleteMany({ where: { at: { lt: old(90) } } }); await db.streamEvent.deleteMany({ where: { at: { lt: old(180) }, kind: { not: "follow" } } });
  await db.overlay.deleteMany({ where: { revokedAt: { lt: old(30) } } });
}
export async function tick() {
  await timers();
  for (const g of await db.giveaway.findMany({ where: { status: "open", endsAt: { lt: new Date() } } })) {
    const w = await draw(g.ws, g.id);
    await queueOut({ do: "send", ws: g.ws, platforms: [...PLATFORMS], text: w ? `🎉 ${w.name} won "${g.title}"!` : `"${g.title}" ended and nobody entered.` }, `won-${g.id}`);
  }
  await chase();
}
export async function startJobs() {
  await workQueue().upsertJobScheduler("tick", { every: 20000 }, { name: "tick", data: { do: "tick" }, opts: { removeOnComplete: 5, removeOnFail: 20 } });
  await workQueue().upsertJobScheduler("clean", { every: 86400000 }, { name: "clean", data: { do: "clean" }, opts: { removeOnComplete: 5, removeOnFail: 5 } });
  let busy = 0; const queue: (() => void)[] = [];                       // the AI takes turns, so chat never slows video work down
  const turn = async <T>(fn: () => Promise<T>) => { if (busy >= env.aiAtOnce) await new Promise<void>(r => queue.push(r)); busy++; try { return await fn(); } finally { busy--; queue.shift()?.(); } };
  const w = new Worker(WORK, async job => {
    const j = job.data as WorkJob;
    if (j.do === "clip") return makeClip(j.ws, j.id).catch(async e => {
      if (job.attemptsMade + 1 < (job.opts.attempts ?? 1)) throw e;
      await db.clipRequest.updateMany({ where: { id: j.id, ws: j.ws }, data: { status: "failed", error: "SuluClip isn't answering." } }); await publish(j.ws, { type: "clip", id: j.id, status: "failed" });
    });
    if (j.do === "announce") return announce(j.ws, j.id);
    if (j.do === "ai") return turn(() => ai(j));
    if (j.do === "tick") return tick();
    return clean();
  }, { connection: connection(), concurrency: 6 });
  w.on("failed", (j, e) => void log((j?.data as { ws?: string })?.ws ?? "", "warn", "jobs", `${j?.name}: ${e.message}`)); w.on("error", () => {});
  return () => w.close();
}
