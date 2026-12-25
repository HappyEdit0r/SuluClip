import { z } from "zod";
import { db } from "../db/client.js";
import { once, publish, queueOut, queueWork } from "./bus.js";
import { log } from "./log.js";
import { change } from "./points.js";
import { clean, fill } from "./text.js";
import { PLATFORMS, RANK, type ChatMessage, type Platform, type PlatformEvent } from "./types.js";

const plats = z.array(z.enum(PLATFORMS)).max(3).default([]);
export const Trigger = z.discriminatedUnion("type", [
  z.object({ type: z.literal("keyword"), match: z.string().min(1).max(100), whole: z.boolean().default(false) }),
  z.object({ type: z.literal("event"), match: z.enum(["follow", "sub", "gift", "cheer", "superchat", "member", "raid", "online", "offline"]) }),
  z.object({ type: z.literal("clip_ready") }), z.object({ type: z.literal("highlight") })]);
export const Conditions = z.object({ platforms: plats, minAmount: z.number().min(0).max(1e6).default(0), role: z.enum(["everyone", "subscriber", "vip", "moderator", "owner"]).default("everyone") });
/** What an automation may do. There is no "run a program" and no "start or stop the stream", on purpose. */
export const Action = z.discriminatedUnion("type", [
  z.object({ type: z.literal("chat"), platforms: plats, text: z.string().min(1).max(500) }),
  z.object({ type: z.literal("discord"), channel: z.string().regex(/^\d{5,25}$/), text: z.string().min(1).max(1500) }),
  z.object({ type: z.literal("clip"), seconds: z.number().int().min(5).max(180) }),
  z.object({ type: z.literal("points"), amount: z.number().int().min(1).max(10000) }),
  z.object({ type: z.literal("overlay"), text: z.string().min(1).max(200) }),
  z.object({ type: z.literal("wait"), seconds: z.number().int().min(1).max(60) })]);
export const Actions = z.array(Action).min(1).max(10);

export interface Happened { ws: string; type: "keyword" | "event" | "clip_ready" | "highlight"; platform?: Platform; name: string; uid?: string; text?: string; kind?: string; amount?: number; role?: ChatMessage["role"]; title?: string }
export const fromEvent = (e: PlatformEvent): Happened => ({ ws: e.ws, type: "event", platform: e.platform, name: e.name, text: e.text, kind: e.kind, amount: e.amount, title: e.title });

const nap = (s: number) => new Promise(r => setTimeout(r, s * 1000));
export function fits(t: z.infer<typeof Trigger>, c: z.infer<typeof Conditions>, h: Happened) {
  if (t.type !== h.type) return false;
  if (t.type === "keyword") {
    const a = (h.text ?? "").toLowerCase().trim(), b = t.match.toLowerCase().trim();
    if (t.whole ? a !== b : !a.includes(b)) return false;
  }
  if (t.type === "event" && t.match !== h.kind) return false;
  if (c.platforms.length && h.platform && !c.platforms.includes(h.platform)) return false;
  if ((h.amount ?? 0) < c.minAmount) return false;
  return RANK[h.role ?? "owner"] >= RANK[c.role];
}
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
  const say = (t: string) => fill(t, { user: h.name, args: [], amount: h.amount ?? 0, title: h.title ?? "", platform: h.platform ?? "" });
  for (const x of acts) {
    if (x.type === "wait") await nap(x.seconds);
    if (x.type === "chat") await queueOut({ do: "send", ws: h.ws, platforms: x.platforms.length ? x.platforms : h.platform ? [h.platform] : [...PLATFORMS], text: say(x.text) });
    if (x.type === "discord") await queueOut({ do: "send", ws: h.ws, platforms: ["discord"], channel: x.channel, text: say(x.text) });
    if (x.type === "overlay") await publish(h.ws, { type: "text", text: clean(say(x.text), "youtube"), at: Date.now() });
    if (x.type === "points" && h.uid && h.platform) await change(h.ws, h.platform, h.uid, h.name, x.amount, `automation: ${name}`);
    if (x.type === "clip") {
      const r = await db.clipRequest.create({ data: { ws: h.ws, platform: h.platform ?? "", uid: h.uid ?? "", name: `Automation: ${name}`.slice(0, 80), kind: "clip", seconds: x.seconds } });
      await queueWork({ do: "clip", ws: h.ws, id: r.id }, `clip-${r.id}`);
    }
  }
}
