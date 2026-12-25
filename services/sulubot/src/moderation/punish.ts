/** Doing what a rule says, and writing down what was done. */
import { publish } from "../core/bus.js";
import type { Settings } from "../core/settings.js";
import { clean, today } from "../core/text.js";
import { YT, type ChatMessage, type Port } from "../core/types.js";
import { db } from "../database/client.js";
import { who } from "../loyalty/points.js";
import { log } from "../security/log.js";
import type { Verdict } from "./moderation.js";

export async function punish(m: ChatMessage, v: Verdict, s: Settings["mod"], port?: Port) {
  const { rule, act } = v; let did: string = act, ref = "";
  if (s.dryRun && act !== "log") did = `would ${act}`;                         // a rehearsal: written down, nothing done
  else if (act !== "log" && act !== "review") try {
    if (!port) throw new Error("the bot isn't in the chat.");
    await port.remove(m.id);
    if (act === "warn") {
      const w = (await db.viewer.upsert({ where: who(m.ws, m.uid), create: { ws: m.ws, platform: YT, uid: m.uid, name: m.name, warnings: 1 }, update: { warnings: { increment: 1 } } })).warnings;
      if (w >= s.warnings) { did = "timeout"; ref = await port.timeout(m.uid, s.timeoutSec); await db.viewer.update({ where: who(m.ws, m.uid), data: { warnings: 0 } }); }
      else await port.send(clean(`@${m.name} please stop (${rule}). Warning ${w} of ${s.warnings}.`));
    }
    if (act === "timeout") ref = await port.timeout(m.uid, s.timeoutSec);
    if (act === "ban") ref = await port.ban(m.uid);
  } catch (e) { did = `${act} failed`; await log(m.ws, "warn", "moderation", `Couldn't ${act}: ${(e as Error).message}`); }
  await db.modLog.create({ data: { ws: m.ws, platform: YT, uid: m.uid, name: m.name, rule, action: did, text: m.text.slice(0, 300), msg: m.id, ref, state: did === "review" ? "waiting" : "" } });
  await db.dayStat.updateMany({ where: { ws: m.ws, day: today(m.at), platform: YT }, data: { moderated: { increment: 1 } } });
  await publish(m.ws, { type: "mod", id: m.id, name: m.name, rule, action: did, gone: /^(delete|warn|timeout|ban)$/.test(did), at: Date.now() });
  return did;
}
