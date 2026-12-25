import { randomInt } from "node:crypto";
import { db } from "../db/client.js";
import { publish } from "./bus.js";
import { change } from "./points.js";
import type { ChatMessage } from "./types.js";

export interface Winner { name: string; platform: string; uid: string }
/** One entry per person and platform. A cost in points is only taken when the entry is new. */
export async function enter(m: ChatMessage): Promise<"in" | "again" | "poor" | null> {
  const word = m.text.trim().toLowerCase();
  if (!word || word.length > 60) return null;
  const g = await db.giveaway.findFirst({ where: { ws: m.ws, status: "open", keyword: word }, orderBy: { createdAt: "desc" } });
  if (!g || (g.endsAt && g.endsAt.getTime() < Date.now())) return null;
  const key = { giveawayId: g.id, platform: m.platform, uid: m.uid };
  try { await db.entry.create({ data: { ...key, name: m.name } }); } catch { return "again"; }
  if (g.cost > 0 && !await change(m.ws, m.platform, m.uid, m.name, -g.cost, `giveaway: ${g.title}`)) {
    await db.entry.delete({ where: { giveawayId_platform_uid: key } });
    return "poor";
  }
  await publish(m.ws, { type: "giveaway", id: g.id, entries: await db.entry.count({ where: { giveawayId: g.id } }) });
  return "in";
}
/** Picks a winner among everyone who hasn't won this one yet, each with the same chance (crypto.randomInt). */
export async function draw(ws: string, id: string): Promise<Winner | null> {
  const g = await db.giveaway.findFirst({ where: { id, ws } });
  if (!g) return null;
  const had = g.winners as unknown as Winner[], left = (await db.entry.findMany({ where: { giveawayId: id }, orderBy: [{ at: "asc" }, { uid: "asc" }] })).filter(e => !had.some(w => w.uid === e.uid && w.platform === e.platform));
  const e = left.length ? left[randomInt(left.length)]! : null;
  const w = e ? { name: e.name, platform: e.platform, uid: e.uid } : null;
  await db.giveaway.update({ where: { id }, data: { status: "done", ...(w ? { winners: [...had, w] as object[] } : {}) } });
  if (w) await publish(ws, { type: "winner", id, title: g.title, name: w.name, platform: w.platform, at: Date.now() });
  return w;
}
