import { randomInt } from "node:crypto";
import { db } from "../db/client.js";
import type { Platform } from "./types.js";

export const who = (ws: string, platform: string, uid: string) => ({ ws_platform_uid: { ws, platform, uid } });
/** Give (or take, when negative) points. Taking never goes below zero: it either works fully or not at all. */
export async function change(ws: string, platform: Platform, uid: string, name: string, delta: number, why: string): Promise<boolean> {
  if (!Number.isSafeInteger(delta) || !delta || Math.abs(delta) > 1_000_000) return false;
  return db.$transaction(async t => {
    if (delta < 0) {
      const r = await t.viewer.updateMany({ where: { ws, platform, uid, points: { gte: -delta } }, data: { points: { increment: delta } } });
      if (!r.count) return false;
    } else await t.viewer.upsert({ where: who(ws, platform, uid), create: { ws, platform, uid, name, points: delta }, update: { name, points: { increment: delta } } });
    await t.ledger.create({ data: { ws, platform, uid, delta, why: why.slice(0, 80) } });
    return true;
  });
}
export const top = (ws: string, n = 10) => db.viewer.findMany({ where: { ws, points: { gt: 0 } }, orderBy: [{ points: "desc" }, { name: "asc" }], take: n, select: { name: true, platform: true, points: true, uid: true } });

/** Games are for fun: points can't be bought, sold or turned into anything. */
export const games = {
  roll: (sides: number) => randomInt(1, Math.max(2, Math.min(1000, sides)) + 1),
  coin: () => randomInt(2) ? "heads" : "tails",
  ball: () => ["Yes, 100%.", "Looks good.", "Haan ji!", "Ask again later.", "Can't say right now.", "Nah, not today.", "Very doubtful.", "Pakka!"][randomInt(8)]!,
  /** wins 47 times in 100, and pays the same again */
  gamble: () => randomInt(100) < 47,
};
/** xp needed to reach a level: 100, 265, 505 … */
export const levelAt = (xp: number) => { let l = 0; while (xp >= 5 * (l + 1) ** 2 + 50 * (l + 1) + 45) { xp -= 5 * (l + 1) ** 2 + 50 * (l + 1) + 45; l++; } return l; };
