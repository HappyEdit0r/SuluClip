import { randomInt } from "node:crypto";
import { publish } from "../core/bus.js";
import { YT, type ChatMessage } from "../core/types.js";
import { db } from "../database/client.js";
import { change } from "../loyalty/points.js";

export interface Winner { name: string; platform: string; uid: string }
export const running = async (ws: string, word?: string) => db.giveaway.findFirst({ where: { ws, status: "open", ...(word ? { keyword: word } : {}), OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }] }, orderBy: { createdAt: "desc" } });
/** One entry per person. A cost in points is only taken when the entry is new. `any`: !join, whatever the word is. */
export async function enter(m: ChatMessage, any = false): Promise<"in" | "again" | "poor" | null> {
  const word = m.text.trim().toLowerCase();
  if (!any && (!word || word.length > 60)) return null;
  const g = await running(m.ws, any ? undefined : word); if (!g) return null;
  const key = { giveawayId: g.id, platform: YT, uid: m.uid };
  try { await db.entry.create({ data: { ...key, name: m.name } }); } catch { return "again"; }
  if (g.cost > 0 && !await change(m.ws, m.uid, m.name, -g.cost, `giveaway: ${g.title}`)) {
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
  if (w) await publish(ws, { type: "winner", id, title: g.title, name: w.name, at: Date.now() });
  return w;
}
