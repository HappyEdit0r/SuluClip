/** Messages that repeat: due by the clock, only while the bot is in a live chat, and only when chat has moved since. */
import { randomInt } from "node:crypto";
import { lines, live, once, queueOut } from "../core/bus.js";
import { db } from "../database/client.js";

export async function timers(now = Date.now()) {
  const all = await db.timer.findMany({ where: { enabled: true }, orderBy: { lastAt: "asc" }, take: 1000 }), on = new Map<string, boolean>();
  for (const t of all) {
    if (!t.messages.length || now - t.lastAt.getTime() < t.everyMin * 60000) continue;
    if (!on.has(t.ws)) on.set(t.ws, !!await live(t.ws));
    if (!on.get(t.ws)) continue;
    const n = await lines(t.ws);
    if (n - t.linesAt < t.minLines && n >= t.linesAt) continue;
    if (!await once(60, "timergap", t.ws)) continue;                           // two timers never talk in the same minute
    const len = t.messages.length, i = t.random && len > 1 ? (t.at + 1 + randomInt(len - 1)) % len : t.at % len;       // random, but never the same twice
    const mine = await db.timer.updateMany({ where: { id: t.id, lastAt: t.lastAt }, data: { lastAt: new Date(now), linesAt: n, at: t.random ? i : (i + 1) % len } });
    if (mine.count) await queueOut({ do: "send", ws: t.ws, text: t.messages[i]!, low: true });
  }
}
/** The stream just started: every timer counts from now, so they don't all talk at once. */
export const restart = async (ws: string) => db.timer.updateMany({ where: { ws }, data: { lastAt: new Date(), linesAt: await lines(ws) } });
