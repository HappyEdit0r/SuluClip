import { randomUUID } from "node:crypto";
import { db } from "../db/client.js";
import { count, once, publish, queueWork } from "./bus.js";
import { change, games, top, who } from "./points.js";
import { settings, type Settings } from "./settings.js";
import { ask, Refused, type ClipRow, type ClipStatus } from "./suluclip.js";
import { fill, span, today } from "./text.js";
import { RANK, type ChatMessage, type ChatRole } from "./types.js";

type Say = (text: string) => Promise<void>;
interface Ctx { m: ChatMessage; args: string[]; s: Settings; say: Say; may: (r: ChatRole) => boolean }
interface Built { role: ChatRole | ((s: Settings) => ChatRole); on?: (s: Settings) => boolean; cool?: number; run: (c: Ctx) => Promise<void> }

async function askClip(c: Ctx, seconds: number, kind: "clip" | "highlight" = "clip") {
  const { m, s } = c;
  if (m.platform === "discord" && !c.may("moderator")) return;                 // Discord has no "watching right now"
  if (!await once(s.clips.cooldown, "clip", m.ws)) return c.say(`@${m.name} a clip was just made. Try again in a few seconds.`);
  if (!c.may("owner") && !await once(s.clips.userCooldown, "clipby", m.ws, m.platform, m.uid)) return c.say(`@${m.name} wait a little before your next clip.`);
  if (await count(3600, "cliphour", m.ws) > s.clips.perHour) return c.say(`@${m.name} that's enough clips for this hour.`);
  const r = await db.clipRequest.create({ data: { id: randomUUID(), ws: m.ws, platform: m.platform, uid: m.uid, name: m.name, kind, seconds } });
  await queueWork({ do: "clip", ws: m.ws, id: r.id }, `clip-${r.id}`);
  await publish(m.ws, { type: "clip", id: r.id, status: "waiting", name: m.name, seconds });
}
const clipRole = (s: Settings) => s.clips.role, clipsOn = (s: Settings) => s.clips.on;
const link = (r: ClipRow | { title: string; score: number }) => `"${r.title}"${r.score ? ` (score ${r.score})` : ""}`;
const secs = (n: number): Built => ({ role: clipRole, on: clipsOn, run: c => askClip(c, n) });

async function mark(c: Ctx, why: string) {
  if (!await once(10, "mark", c.m.ws)) return;
  try {
    const r = await ask<{ job: string; t: number }>("mark", c.m.ws, { platform: c.m.platform, why });
    await db.highlight.create({ data: { ws: c.m.ws, job: r.job, streamAt: r.t, score: 100, signals: { why: [`marked by ${c.m.name}`], note: c.args.join(" ").slice(0, 100) } } });
    await publish(c.m.ws, { type: "highlight", score: 100, why: ["marked by a moderator"], at: Date.now() });
    await c.say(`@${c.m.name} marked at ${span(r.t)}.`);
  } catch (e) { await c.say(`@${c.m.name} ${e instanceof Refused ? e.message : "that didn't work."}`); }
}

export const BUILT: Record<string, Built> = {
  clip: { role: clipRole, on: clipsOn, run: c => { const n = Number(c.args[0]); return askClip(c, Number.isInteger(n) && n >= 5 && n <= 180 ? n : 30); } },
  clip30: secs(30), clip60: secs(60), clip90: secs(90),
  highlight: { role: clipRole, on: clipsOn, run: c => mark(c, "highlight") },
  mark: { role: clipRole, on: clipsOn, run: c => mark(c, "mark") },
  lastclip: { role: "everyone", on: clipsOn, cool: 15, run: async c => {
    const last = await db.clipRequest.findFirst({ where: { ws: c.m.ws, url: { not: "" }, review: "approved" }, orderBy: { at: "desc" } });     // only clips approved for sharing
    await c.say(last ? `Last clip: ${last.title} ${last.url}` : "No shared clip yet."); } },
  clips: { role: "everyone", on: clipsOn, cool: 15, run: async c => {
    const n = await db.clipRequest.count({ where: { ws: c.m.ws, clip: { not: "" }, at: { gte: new Date(Date.now() - 86400000) } } });
    await c.say(`${n} clip${n === 1 ? "" : "s"} made from chat in the last 24 hours.`); } },
  topclip: { role: "everyone", on: clipsOn, cool: 15, run: async c => {
    const best = await db.clipRequest.findFirst({ where: { ws: c.m.ws, url: { not: "" }, review: "approved" }, orderBy: [{ score: "desc" }, { at: "desc" }] });
    await c.say(best ? `Top clip: ${link(best)} ${best.url}` : "No shared clip yet."); } },
  clipstatus: { role: clipRole, on: clipsOn, cool: 5, run: async c => {
    const r = await db.clipRequest.findFirst({ where: { ws: c.m.ws }, orderBy: { at: "desc" } });
    const live = await ask<ClipStatus>("status", c.m.ws).catch(() => null);
    await c.say(`${live ? live.recording.length ? `Recording ${span(live.recording[0]!.seconds)}.` : "Not recording." : "SuluClip isn't answering."} ${r ? `Last request: ${r.status}${r.error ? `, ${r.error}` : ""}.` : "No clip asked for yet."}`); } },
  ai: { role: s => s.ai.role, on: s => s.ai.on, run: async c => {
    const text = c.args.join(" ").trim(); if (!text) return c.say(`@${c.m.name} ask me something: ${c.s.prefix}ai your question`);
    if (!c.may("moderator") && !await once(c.s.ai.userCooldown, "ai", c.m.ws, c.m.platform, c.m.uid)) return;
    await queueWork({ do: "ai", ws: c.m.ws, platform: c.m.platform, channel: c.m.channel, name: c.m.name, text: text.slice(0, 400) }); } },
  commands: { role: "everyone", cool: 20, run: async c => {
    const own = await db.command.findMany({ where: { ws: c.m.ws, enabled: true }, orderBy: { name: "asc" }, take: 40 });
    const all = [...own.filter(x => c.may(x.role as ChatRole) && (!x.platforms.length || x.platforms.includes(c.m.platform))).map(x => x.name), ...Object.entries(BUILT).filter(([k, b]) => k !== "commands" && (b.on?.(c.s) ?? true) && c.may(roleOf(b, c.s))).map(([k]) => k)];
    await c.say(all.map(x => c.s.prefix + x).join(" ")); } },
  points: { role: "everyone", on: s => s.points.on, cool: 3, run: async c => {
    const v = await db.viewer.findUnique({ where: who(c.m.ws, c.m.platform, c.m.uid) }); await c.say(`@${c.m.name} you have ${v?.points ?? 0} ${c.s.points.name}.`); } },
  leaderboard: { role: "everyone", on: s => s.points.on, cool: 15, run: async c => {
    const t = await top(c.m.ws, 5); await c.say(t.length ? t.map((v, i) => `${i + 1}. ${v.name} ${v.points}`).join("  ") : "Nobody has points yet."); } },
  give: { role: "everyone", on: s => s.points.on, cool: 3, run: async c => {
    const to = (c.args[0] ?? "").replace(/^@/, "").toLowerCase(), n = Number(c.args[1]);
    if (!to || !Number.isInteger(n) || n < 1) return c.say(`Use: ${c.s.prefix}give @name 50`);
    const v = await db.viewer.findFirst({ where: { ws: c.m.ws, platform: c.m.platform, name: { equals: to, mode: "insensitive" } }, orderBy: { lastAt: "desc" } });
    if (!v || v.uid === c.m.uid) return c.say(`@${c.m.name} I don't know that person yet.`);
    if (!await change(c.m.ws, c.m.platform, c.m.uid, c.m.name, -n, `gift to ${v.name}`)) return c.say(`@${c.m.name} you don't have that many.`);
    await change(c.m.ws, c.m.platform, v.uid, v.name, n, `gift from ${c.m.name}`);
    await c.say(`@${c.m.name} gave ${v.name} ${n} ${c.s.points.name}.`); } },
  gamble: { role: "everyone", on: s => s.points.on && s.points.games, run: async c => {
    const n = Number(c.args[0]);
    if (!Number.isInteger(n) || n < 1 || n > c.s.points.maxBet) return c.say(`Use: ${c.s.prefix}gamble 1 to ${c.s.points.maxBet}`);
    if (!await once(15, "gamble", c.m.ws, c.m.platform, c.m.uid)) return;
    if (!await change(c.m.ws, c.m.platform, c.m.uid, c.m.name, -n, "game")) return c.say(`@${c.m.name} you don't have that many.`);
    if (!games.gamble()) return c.say(`@${c.m.name} lost ${n}. Next time, veere!`);
    await change(c.m.ws, c.m.platform, c.m.uid, c.m.name, n * 2, "game won"); await c.say(`@${c.m.name} won ${n} ${c.s.points.name}! 🎉`); } },
  roll: { role: "everyone", on: s => s.points.games, cool: 3, run: async c => c.say(`@${c.m.name} rolled ${games.roll(Number(c.args[0]) || 6)}.`) },
  coinflip: { role: "everyone", on: s => s.points.games, cool: 3, run: async c => c.say(`@${c.m.name} ${games.coin()}!`) },
  "8ball": { role: "everyone", on: s => s.points.games, cool: 3, run: async c => c.say(`@${c.m.name} ${games.ball()}`) },
};
const roleOf = (b: Built, s: Settings) => typeof b.role === "function" ? b.role(s) : b.role;

export async function command(m: ChatMessage, say: Say): Promise<boolean> {
  const s = await settings(m.ws);
  if (!m.text.startsWith(s.prefix)) return false;
  const [raw = "", ...args] = m.text.slice(1).trim().split(/\s+/);
  const name = raw.toLowerCase();
  if (!/^[\p{L}\p{M}\p{N}_-]{1,30}$/u.test(name)) return false;
  const may = (r: ChatRole) => RANK[m.role] >= RANK[r], stat = () => db.dayStat.updateMany({ where: { ws: m.ws, day: today(m.at), platform: m.platform }, data: { commands: { increment: 1 } } });
  // the streamer's own command of the same name wins, except over the clip and AI commands
  const own = await db.command.findFirst({ where: { ws: m.ws, enabled: true, OR: [{ name }, { aliases: { has: name } }] } });
  const b = Object.hasOwn(BUILT, name) ? BUILT[name] : undefined;
  if (b && !(own && !/^(clip|highlight|mark|ai|topclip|lastclip)/.test(name))) {
    if (!(b.on?.(s) ?? true) || !may(roleOf(b, s))) return true;
    if (b.cool && !may("moderator") && !await once(b.cool, "cmd", m.ws, m.platform, name)) return true;
    await stat(); await b.run({ m, args, s, say, may });
    return true;
  }
  if (!own) return false;
  if (!may(own.role as ChatRole) || (own.platforms.length && !own.platforms.includes(m.platform))) return true;
  if (!may("moderator") && ((own.userCooldown && !await once(own.userCooldown, "cmdu", own.id, m.platform, m.uid)) || (own.cooldown && !await once(own.cooldown, "cmd", own.id, m.platform)))) return true;
  const u = await db.command.update({ where: { id: own.id }, data: { uses: { increment: 1 } } });
  const v = /\{points\}/i.test(own.reply) ? await db.viewer.findUnique({ where: who(m.ws, m.platform, m.uid) }) : null;
  await stat();
  await say(fill(own.reply, { user: m.name, args, count: u.uses, points: v?.points ?? 0, platform: m.platform, touser: (args[0] ?? m.name).replace(/^@/, "") }));
  return true;
}
