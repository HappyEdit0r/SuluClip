import { randomInt } from "node:crypto";
import { YT, type ChatMessage } from "../core/types.js";
import { db } from "../database/client.js";

export const who = (ws: string, uid: string) => ({ ws_platform_uid: { ws, platform: YT, uid } });
/** Give (or take, when negative) points. Taking never goes below zero: it either works fully or not at all. */
export async function change(ws: string, uid: string, name: string, delta: number, why: string): Promise<boolean> {
  if (!Number.isSafeInteger(delta) || !delta || Math.abs(delta) > 1_000_000) return false;
  return db.$transaction(async t => {
    if (delta < 0) {
      const r = await t.viewer.updateMany({ where: { ws, platform: YT, uid, points: { gte: -delta } }, data: { points: { increment: delta } } });
      if (!r.count) return false;
    } else await t.viewer.upsert({ where: who(ws, uid), create: { ws, platform: YT, uid, name, points: delta }, update: { name, points: { increment: delta } } });
    await t.ledger.create({ data: { ws, platform: YT, uid, delta, why: why.slice(0, 80) } });
    return true;
  });
}
/** One more message from this person. YouTube doesn't say who is watching, so "watch time" is time spent chatting: the
 *  gaps between someone's messages count while they are shorter than ten minutes. True when they are new here. */
export async function seen(m: ChatMessage, points: number): Promise<boolean> {
  const r = await db.$queryRaw<{ fresh: boolean }[]>`
    INSERT INTO "Viewer" (ws, platform, uid, name, messages, points, "lastAt") VALUES (${m.ws}, ${YT}, ${m.uid}, ${m.name}, 1, ${points}, now())
    ON CONFLICT (ws, platform, uid) DO UPDATE SET name = excluded.name, messages = "Viewer".messages + 1, points = "Viewer".points + excluded.points,
      "activeSec" = "Viewer"."activeSec" + CASE WHEN now() - "Viewer"."lastAt" < interval '10 minutes' THEN extract(epoch FROM now() - "Viewer"."lastAt")::int ELSE 0 END, "lastAt" = now()
    RETURNING (xmax = 0) AS fresh`;
  return !!r[0]?.fresh;
}
export const top = (ws: string, n = 10) => db.viewer.findMany({ where: { ws, platform: YT, points: { gt: 0 } }, orderBy: [{ points: "desc" }, { name: "asc" }], take: n, select: { name: true, points: true, uid: true } });
/** The person chat calls @name: whoever used that name last. */
export const named = (ws: string, name: string) => db.viewer.findFirst({ where: { ws, platform: YT, name: { equals: name.replace(/^@/, ""), mode: "insensitive" } }, orderBy: { lastAt: "desc" } });

/** Games are for fun: points can't be bought, sold or turned into anything. */
export const games = {
  roll: (sides: number) => randomInt(1, Math.max(2, Math.min(1000, sides)) + 1),
  coin: () => randomInt(2) ? "heads" : "tails",
  /** wins 47 times in 100, and pays the same again */
  gamble: () => randomInt(100) < 47,
};
