import { z } from "zod";
import { db } from "../database/client.js";
import { CHAT_ROLES } from "./types.js";

/** Settings saved before SuluBot was for YouTube only used other names for two roles. */
export const role = z.preprocess(v => v === "vip" ? "regular" : v === "subscriber" ? "member" : v, z.enum(CHAT_ROLES));
export const ACTS = ["off", "log", "review", "delete", "warn", "timeout", "ban"] as const;
const act = z.enum(ACTS), soft = z.enum(ACTS.filter(a => a !== "ban") as ["off", "log", "review", "delete", "warn", "timeout"]);      // guesses never ban
const int = (min: number, max: number, d: number) => z.number().int().min(min).max(max).default(d), line = (max: number, d = "") => z.string().trim().max(max).default(d);

/** Everything a workspace can set that isn't a list of its own. Unknown or broken values fall back to these. */
export const Settings = z.object({
  prefix: z.string().regex(/^[!?.$]$/).default("!"),
  bot: z.object({ speakAs: z.enum(["bot", "me"]).default("bot"), hours: int(1, 12, 4), logDays: int(0, 30, 7) }).prefault({}),
  info: z.object({ youtube: line(300), instagram: line(300), socials: line(300), rules: line(300), setup: line(300), pc: line(300), sens: line(300), game: line(100) }).prefault({}),
  /** changes to the default commands: off, another role, another pause */
  cmds: z.record(z.string().regex(/^[a-z0-9]{1,20}$/), z.object({ on: z.boolean().optional(), role: role.optional(), cool: z.number().int().min(0).max(3600).optional() })).default({}),
  welcome: z.object({ on: z.boolean().default(false), who: z.enum(["new", "all"]).default("new"), text: line(180, "Sat Sri Akal {user}! Stream ch tuhadda swagat aa ❤️"), perMin: int(1, 10, 3) }).prefault({}),
  /** who: "invited" is the owner and the people the owner picked, by their YouTube channel id; "role" is everyone from a role up */
  clips: z.object({ on: z.boolean().default(true), who: z.enum(["invited", "role"]).default("invited"), invited: z.array(z.object({ uid: z.string().min(1).max(100), name: z.string().max(80) })).max(200).default([]), role: role.default("moderator"), cooldown: int(5, 3600, 20), userCooldown: int(5, 3600, 60), perHour: int(1, 60, 12) }).prefault({}),
  announce: z.object({ on: z.boolean().default(false), needApproval: z.boolean().default(true), everyClip: z.boolean().default(false), creator: line(80) }).prefault({}),
  ai: z.object({ on: z.boolean().default(false), role: role.default("everyone"), perDay: int(1, 5000, 200), userCooldown: int(5, 3600, 30), chars: int(60, 190, 160),
    persona: z.enum(["punjabi", "friendly", "calm", "own"]).default("punjabi"), own: line(300), lang: z.enum(["auto", "en", "pa", "rpa", "hi", "ur", "rur"]).default("auto"), about: line(600) }).prefault({}),
  mod: z.object({ on: z.boolean().default(false), dryRun: z.boolean().default(false), exempt: role.default("regular"), words: z.array(z.string().trim().min(2).max(60)).max(500).default([]), wordsDo: act.default("delete"),
    linksDo: act.default("off"), allow: z.array(z.string().trim().max(100)).max(100).default([]), scamDo: soft.default("delete"), harassDo: soft.default("review"), mentionsDo: act.default("off"), mentionsMax: int(1, 20, 4),
    capsDo: act.default("off"), capsPct: int(50, 100, 80), floodDo: act.default("off"), floodMax: int(3, 20, 6), repeatDo: act.default("off"), repeatMax: int(2, 10, 3), emojiDo: act.default("off"), emojiMax: int(3, 50, 12), longDo: act.default("off"), longMax: int(50, 200, 180),
    timeoutSec: int(10, 86400, 300), warnings: int(1, 10, 3) }).prefault({}),
  points: z.object({ on: z.boolean().default(true), name: z.string().trim().min(1).max(30).default("SuluPoints"), perMessage: int(0, 100, 5), everySec: int(10, 3600, 60), games: z.boolean().default(true), maxBet: int(1, 100000, 500) }).prefault({}),
  songs: z.object({ on: z.boolean().default(false), role: role.default("everyone"), maxMin: int(1, 60, 8), perUser: int(1, 20, 2), queue: int(1, 100, 25), search: z.boolean().default(false), cost: int(0, 100000, 0) }).prefault({}),
  highlights: z.object({ on: z.boolean().default(true), score: int(30, 100, 60) }).prefault({}),
  countdown: z.object({ to: z.number().default(0), label: z.string().max(80).default("Starting soon") }).prefault({}),
  overlayText: z.string().max(200).default(""),
}).strip();
export type Settings = z.infer<typeof Settings>;

const kept = new Map<string, { at: number; s: Settings }>();
export async function settings(ws: string): Promise<Settings> {
  const k = kept.get(ws);
  if (k && Date.now() - k.at < 5000) return k.s;
  const row = await db.workspace.findUnique({ where: { id: ws } }), s = whole(row?.settings);
  kept.set(ws, { at: Date.now(), s });
  return s;
}
/** Each part on its own, so one value that no longer fits doesn't reset all the others. */
function whole(raw: unknown): Settings {
  const got = Settings.safeParse(raw ?? {}); if (got.success) return got.data;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries((raw ?? {}) as Record<string, unknown>)) if (Settings.safeParse({ [k]: v }).success) out[k] = v;
  return Settings.parse(out);
}
export async function saveSettings(ws: string, patch: Record<string, unknown>): Promise<Settings> {
  const now = await db.workspace.findUnique({ where: { id: ws } }), merged: Record<string, unknown> = { ...whole(now?.settings) };
  for (const [k, v] of Object.entries(patch)) {
    const was = merged[k];
    merged[k] = was && typeof was === "object" && !Array.isArray(was) && v && typeof v === "object" ? { ...was, ...v } : v;
  }
  const s = Settings.parse(merged), keep = { ...((now?.settings ?? {}) as object), ...s };          // parts this version doesn't know stay saved
  await db.workspace.upsert({ where: { id: ws }, create: { id: ws, settings: keep }, update: { settings: keep } });
  kept.set(ws, { at: Date.now(), s });
  return s;
}
export const forgetSettings = (ws?: string) => ws ? kept.delete(ws) : kept.clear();
