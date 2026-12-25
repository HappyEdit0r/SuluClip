import { z } from "zod";
import { db } from "../db/client.js";

const role = z.enum(["everyone", "subscriber", "vip", "moderator", "owner"]);
const plats = z.array(z.enum(["youtube", "twitch", "discord"])).max(3);
const act = z.enum(["off", "log", "delete", "warn", "timeout", "ban"]);

/** Everything a workspace can set that isn't a list of its own. Unknown or broken values fall back to these. */
export const Settings = z.object({
  prefix: z.string().regex(/^[!?.$]$/).default("!"),
  clips: z.object({ on: z.boolean().default(true), role: role.default("moderator"), cooldown: z.number().int().min(5).max(3600).default(20),
    userCooldown: z.number().int().min(5).max(3600).default(60), perHour: z.number().int().min(1).max(60).default(12) }).prefault({}),
  announce: z.object({ on: z.boolean().default(false), needApproval: z.boolean().default(true), everyClip: z.boolean().default(false), platforms: plats.default(["discord"]),
    creator: z.string().max(80).default("") }).prefault({}),
  ai: z.object({ on: z.boolean().default(false), role: role.default("everyone"), perDay: z.number().int().min(1).max(5000).default(200), userCooldown: z.number().int().min(5).max(3600).default(30),
    persona: z.enum(["punjabi", "friendly", "calm"]).default("punjabi"), lang: z.enum(["auto", "en", "pa", "rpa", "hi", "ur", "rur"]).default("auto"), about: z.string().max(600).default("") }).prefault({}),
  mod: z.object({ on: z.boolean().default(false), exempt: role.default("vip"), words: z.array(z.string().min(2).max(60)).max(500).default([]), wordsDo: act.default("delete"),
    linksDo: act.default("off"), allow: z.array(z.string().max(100)).max(100).default([]), capsDo: act.default("off"), capsPct: z.number().int().min(50).max(100).default(80),
    repeatDo: act.default("off"), repeatMax: z.number().int().min(2).max(10).default(3), emojiDo: act.default("off"), emojiMax: z.number().int().min(3).max(50).default(12),
    longDo: act.default("off"), longMax: z.number().int().min(50).max(2000).default(400), timeoutSec: z.number().int().min(10).max(86400).default(300), warnings: z.number().int().min(1).max(10).default(3) }).prefault({}),
  points: z.object({ on: z.boolean().default(true), name: z.string().min(1).max(30).default("SuluPoints"), perMessage: z.number().int().min(0).max(100).default(5), everySec: z.number().int().min(10).max(3600).default(60),
    games: z.boolean().default(true), maxBet: z.number().int().min(1).max(100000).default(500) }).prefault({}),
  levels: z.object({ on: z.boolean().default(false), tell: z.boolean().default(true) }).prefault({}),
  highlights: z.object({ on: z.boolean().default(true), score: z.number().int().min(30).max(100).default(60) }).prefault({}),
  notify: z.object({ on: z.boolean().default(false), text: z.string().max(300).default("{name} is live!") }).prefault({}),
  countdown: z.object({ to: z.number().default(0), label: z.string().max(80).default("Starting soon") }).prefault({}),
  overlayText: z.string().max(200).default(""),
}).strip();
export type Settings = z.infer<typeof Settings>;

const kept = new Map<string, { at: number; s: Settings }>();
export async function settings(ws: string): Promise<Settings> {
  const k = kept.get(ws);
  if (k && Date.now() - k.at < 5000) return k.s;
  const row = await db.workspace.findUnique({ where: { id: ws } });
  const got = Settings.safeParse(row?.settings ?? {});
  const s = got.success ? got.data : Settings.parse({});
  kept.set(ws, { at: Date.now(), s });
  return s;
}
export async function saveSettings(ws: string, patch: Record<string, unknown>): Promise<Settings> {
  const now = await db.workspace.findUnique({ where: { id: ws } });
  const old = Settings.safeParse(now?.settings ?? {}), base = old.success ? old.data : Settings.parse({});
  const merged: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    const was = merged[k];
    merged[k] = was && typeof was === "object" && !Array.isArray(was) && v && typeof v === "object" ? { ...was, ...v } : v;
  }
  const s = Settings.parse(merged);
  await db.workspace.upsert({ where: { id: ws }, create: { id: ws, settings: s }, update: { settings: s } });
  kept.set(ws, { at: Date.now(), s });
  return s;
}
export const forgetSettings = (ws?: string) => ws ? kept.delete(ws) : kept.clear();
