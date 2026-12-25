import { z } from "zod";
import { once, publish, queueOut, queueWork } from "../core/bus.js";
import { role } from "../core/settings.js";
import { clean, fill } from "../core/text.js";
import { EVENTS, RANK, YT, type ChatMessage, type StreamEvent } from "../core/types.js";
import { db } from "../database/client.js";
import { change } from "../loyalty/points.js";
import { log } from "../security/log.js";

export const Trigger = z.discriminatedUnion("type", [
  z.object({ type: z.literal("keyword"), match: z.string().trim().min(1).max(100), whole: z.boolean().default(false) }),
  z.object({ type: z.literal("event"), match: z.enum(EVENTS) }),
  z.object({ type: z.literal("clip_ready") }), z.object({ type: z.literal("highlight") })]);
export const Conditions = z.object({ minAmount: z.number().min(0).max(1e6).default(0), role: role.default("everyone") });
/** What an automation may do. There is no "run a program" and no "start or stop the stream", on purpose. */
export const Action = z.discriminatedUnion("type", [
  z.object({ type: z.literal("chat"), text: z.string().min(1).max(400) }),
  z.object({ type: z.literal("clip"), seconds: z.number().int().min(5).max(180) }),
  z.object({ type: z.literal("points"), amount: z.number().int().min(1).max(10000) }),
  z.object({ type: z.literal("overlay"), text: z.string().min(1).max(200) }),
  z.object({ type: z.literal("wait"), seconds: z.number().int().min(1).max(60) })]);
export const Actions = z.array(Action).min(1).max(10);

export interface Happened { ws: string; type: "keyword" | "event" | "clip_ready" | "highlight"; name: string; uid?: string; text?: string; kind?: string; amount?: number; role?: ChatMessage["role"]; title?: string }
export const fromEvent = (e: StreamEvent): Happened => ({ ws: e.ws, type: "event", name: e.name, text: e.text, kind: e.kind, amount: e.amount, title: e.title });

const nap = (s: number) => new Promise(r => setTimeout(r, s * 1000));
export function fits(t: z.infer<typeof Trigger>, c: z.infer<typeof Conditions>, h: Happened) {
  if (t.type !== h.type) return false;
  if (t.type === "keyword") {
    const a = (h.text ?? "").toLowerCase().trim(), b = t.match.toLowerCase();
    if (t.whole ? a !== b : !a.includes(b)) return false;
  }
  if (t.type === "event" && t.match !== h.kind) return false;
  if ((h.amount ?? 0) < c.minAmount) return false;
  return RANK[h.role ?? "owner"] >= RANK[c.role];
}
/** Made for something SuluBot doesn't do any more (another platform): kept, shown, never run. */
export const runs = (a: { trigger: unknown; actions: unknown }) => Trigger.safeParse(a.trigger).success && Actions.safeParse(a.actions).success;
export async function happened(h: Happened) {
  const rows = await db.automation.findMany({ where: { ws: h.ws, enabled: true }, take: 100 });
  for (const a of rows) {
    const t = Trigger.safeParse(a.trigger), c = Conditions.safeParse(a.conditions), acts = Actions.safeParse(a.actions);
    if (!t.success || !c.success || !acts.success || !fits(t.data, c.data, h) || !await once(Math.max(1, a.cooldown), "auto", a.id)) continue;
    void run(h, a.id, a.name, acts.data).catch(e => log(h.ws, "warn", "automation", `${a.name}: ${e?.message ?? e}`));
  }
}
async function run(h: Happened, id: string, name: string, acts: z.infer<typeof Actions>) {
  await db.automation.updateMany({ where: { id, ws: h.ws }, data: { runs: { increment: 1 }, lastAt: new Date() } });
  const say = (t: string) => fill(t, { user: h.name, args: [], amount: h.kind === "superchat" || h.kind === "supersticker" ? (h.text ?? "").split(" ")[0]! : h.amount ?? 0, title: h.title ?? "" });
  for (const x of acts) {
    if (x.type === "wait") await nap(x.seconds);
    if (x.type === "chat") await queueOut({ do: "send", ws: h.ws, text: say(x.text) });
    if (x.type === "overlay") await publish(h.ws, { type: "text", text: clean(say(x.text)), at: Date.now() });
    if (x.type === "points" && h.uid) await change(h.ws, h.uid, h.name, x.amount, `automation: ${name}`);
    if (x.type === "clip") {
      const r = await db.clipRequest.create({ data: { ws: h.ws, platform: "", uid: h.uid ?? "", name: `Automation: ${name}`.slice(0, 80), kind: "clip", seconds: x.seconds } });
      await queueWork({ do: "clip", ws: h.ws, id: r.id }, `clip-${r.id}`);
    }
  }
}
