/** SuluAI: a question from chat goes to the AI set up in SuluClip, with a limit for every day. */
import { queueOut } from "../core/bus.js";
import { settings } from "../core/settings.js";
import { today } from "../core/text.js";
import type { WorkJob } from "../core/types.js";
import { ask, Refused } from "../clip-events/suluclip.js";
import { db } from "../database/client.js";
import { log } from "../security/log.js";

/** One place for the day: the row is counted up first, so many questions at once can't get past the limit. */
export async function mayAsk(ws: string, max: number) {
  const day = today();
  await db.aiUse.createMany({ data: { ws, day }, skipDuplicates: true });
  return (await db.aiUse.updateMany({ where: { ws, day, count: { lt: max } }, data: { count: { increment: 1 } } })).count > 0;
}
export const TO: Record<string, string> = { en: "en", english: "en", pa: "pa", punjabi: "pa", rpa: "rpa", roman: "rpa", hi: "hi", hindi: "hi", ur: "ur", urdu: "ur", rur: "rur" };
export async function answer(j: Extract<WorkJob, { do: "ai" }>) {
  const s = (await settings(j.ws)).ai, say = (text: string) => queueOut({ do: "send", ws: j.ws, text });
  if (!s.on) return;
  if (!await mayAsk(j.ws, s.perDay)) return void await say(`@${j.name} SuluAI has answered enough for today. See you tomorrow!`);
  try {
    const r = await ask<{ reply: string; tokens: number }>("ai", j.ws, { text: j.text, name: j.name, persona: s.persona, own: s.own, lang: j.to ?? s.lang, about: s.about, chars: Math.max(40, s.chars - [...j.name].length - 2), translate: !!j.to }, 60000);
    await db.aiUse.update({ where: { ws_day: { ws: j.ws, day: today() } }, data: { tokens: { increment: r.tokens || 0 } } });
    await say(`@${j.name} ${r.reply}`);
  } catch (e) { await log(j.ws, "warn", "ai", e); if (e instanceof Refused && e.status === 409) await say(`@${j.name} ${e.message}`); }
}
