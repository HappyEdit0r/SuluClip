/** Song requests: videos on YouTube, checked through the YouTube Data API and played by YouTube's own player inside an
 *  OBS overlay. Nothing is downloaded. The list only moves on while that overlay is open. */
import { get, publish } from "../core/bus.js";
import { settings } from "../core/settings.js";
import type { ChatMessage, Port } from "../core/types.js";
import { db } from "../database/client.js";
import { change } from "../loyalty/points.js";

export const queue = (ws: string, n = 50) => db.song.findMany({ where: { ws, status: { in: ["playing", "waiting"] } }, orderBy: [{ status: "asc" }, { at: "asc" }], take: n });
export async function request(m: ChatMessage, port: Port, q: string, mod: boolean): Promise<string> {
  const { songs: s, points } = await settings(m.ws), open = await queue(m.ws, 100);
  if (open.length >= s.queue) return "the list is full. Try again later.";
  if (!mod && open.filter(x => x.uid === m.uid).length >= s.perUser) return `you have ${s.perUser} song${s.perUser > 1 ? "s" : ""} waiting already.`;
  const v = await port.song(q, s.search, s.maxMin * 60); if (typeof v === "string") return v;
  if (open.some(x => x.video === v.video)) return "that song is on the list already.";
  if (s.cost > 0 && !mod && points.on && !await change(m.ws, m.uid, m.name, -s.cost, "song request")) return `a song costs ${s.cost} ${points.name}.`;
  await db.song.create({ data: { ws: m.ws, ...v, uid: m.uid, name: m.name } }); await step(m.ws);
  return `added "${v.title.slice(0, 80)}". Number ${open.length + 1} on the list.`;
}
export const now = async (ws: string) => { const x = await db.song.findFirst({ where: { ws, status: "playing" } }); return x ? { type: "song", id: x.id, video: x.video, title: x.title, name: x.name, from: Math.max(0, Math.round((Date.now() - x.at.getTime()) / 1000)), seconds: x.seconds } : { type: "song", id: "", video: "" }; };
/** Ends a song that is over (or is skipped) and starts the next one. */
export async function step(ws: string, skip = false) {
  const x = await db.song.findFirst({ where: { ws, status: "playing" } }), open = !!await get(`songs:${ws}`);
  if (x) { if (!skip && (!open || Date.now() < x.at.getTime() + (x.seconds + 2) * 1000)) return; await db.song.updateMany({ where: { id: x.id, status: "playing" }, data: { status: skip ? "skipped" : "done" } }); }
  const next = open ? await db.song.findFirst({ where: { ws, status: "waiting" }, orderBy: { at: "asc" } }) : null;
  if (next) await db.song.updateMany({ where: { id: next.id, status: "waiting" }, data: { status: "playing", at: new Date() } });
  if (x || next) await publish(ws, await now(ws));
}
export async function steps() { for (const { ws } of await db.song.findMany({ where: { status: { in: ["waiting", "playing"] } }, distinct: ["ws"], select: { ws: true } })) await step(ws); }
