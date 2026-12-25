import { Worker } from "bullmq";
import { answer } from "../ai/answer.js";
import { announce, chase, makeClip } from "../clip-events/clips.js";
import { steps } from "../commands/songs.js";
import { db } from "../database/client.js";
import { draw } from "../giveaways/giveaways.js";
import { log } from "../security/log.js";
import { timers } from "../timers/timers.js";
import { connection, publish, queueOut, WORK, workQueue } from "./bus.js";
import { env } from "./config.js";
import { settings } from "./settings.js";
import type { WorkJob } from "./types.js";

/** Old things go by themselves. Chat is kept for as many days as each workspace asks, never more than 30. */
export async function clean() {
  const old = (d: number) => new Date(Date.now() - d * 86400000);
  await db.botLog.deleteMany({ where: { at: { lt: old(14) }, source: { not: "audit" } } }); await db.botLog.deleteMany({ where: { at: { lt: old(90) } } }); await db.modLog.deleteMany({ where: { at: { lt: old(90) } } });
  await db.ledger.deleteMany({ where: { at: { lt: old(90) } } }); await db.streamEvent.deleteMany({ where: { at: { lt: old(180) } } });
  await db.overlay.deleteMany({ where: { revokedAt: { lt: old(30) } } }); await db.song.deleteMany({ where: { at: { lt: old(7) }, status: { notIn: ["waiting", "playing"] } } });
  await db.chatLog.deleteMany({ where: { at: { lt: old(30) } } });
  for (const { ws } of await db.chatLog.findMany({ distinct: ["ws"], select: { ws: true } })) await db.chatLog.deleteMany({ where: { ws, at: { lt: old((await settings(ws)).bot.logDays) } } });
}
export async function tick() {
  await timers(); await steps();
  for (const g of await db.giveaway.findMany({ where: { status: "open", endsAt: { lt: new Date() } } })) {
    const w = await draw(g.ws, g.id);
    await queueOut({ do: "send", ws: g.ws, text: w ? `🎉 ${w.name} won "${g.title}"!` : `"${g.title}" ended and nobody entered.` }, `won-${g.id}`);
  }
  await chase();
}
export async function startJobs() {
  await workQueue().upsertJobScheduler("tick", { every: 10000 }, { name: "tick", data: { do: "tick" }, opts: { removeOnComplete: 5, removeOnFail: 20 } });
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
    if (j.do === "ai") return turn(() => answer(j));
    if (j.do === "tick") return tick();
    if (j.do === "clean") return clean();
  }, { connection: connection(), concurrency: 6 });
  w.on("failed", (j, e) => void log((j?.data as { ws?: string })?.ws ?? "", "warn", "jobs", `${j?.name}: ${e.message}`)); w.on("error", () => {});
  return () => w.close();
}
