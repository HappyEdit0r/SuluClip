import { randomUUID } from "node:crypto";
import { count, drop, get, once, publish, put, queueWork } from "../core/bus.js";
import { forgetSettings, saveSettings, settings, type Settings } from "../core/settings.js";
import { fill, fromNightbot, pick, span, today } from "../core/text.js";
import { RANK, YT, type ChatMessage, type ChatRole, type Live, type Port } from "../core/types.js";
import { ask, Refused, type ClipStatus } from "../clip-events/suluclip.js";
import { db } from "../database/client.js";
import { enter, running } from "../giveaways/giveaways.js";
import { change, games, named, top, who } from "../loyalty/points.js";
import { log } from "../security/log.js";
import { TO } from "../ai/answer.js";
import { BALL, HUGS, JOKES, LURK } from "./fun.js";
import { queue, request, step } from "./songs.js";

type Say = (text: string) => Promise<void>;
export interface Room { live: Live | null; port?: Port; channel: string }
interface Ctx { m: ChatMessage; args: string[]; s: Settings; say: Say; may: (r: ChatRole) => boolean; room: Room }
interface Built {
  /** what it does, for the dashboard */
  help: string; group: "Chat" | "Info" | "Fun" | "Points" | "Giveaway" | "Songs" | "Clips" | "AI" | "Moderators";
  role?: ChatRole | ((s: Settings) => ChatRole); cool?: number;
  /** why it can't work yet, or empty: a command without anything to say stays silent */
  missing?: (s: Settings) => string; run: (c: Ctx) => Promise<unknown>;
}

async function askClip(c: Ctx, seconds: number) {
  const { m, s } = c;
  if (!await once(s.clips.cooldown, "clip", m.ws)) return c.say(`@${m.name} a clip was just made. Try again in a few seconds.`);
  if (!c.may("owner") && !await once(s.clips.userCooldown, "clipby", m.ws, m.uid)) return c.say(`@${m.name} wait a little before your next clip.`);
  if (await count(3600, "cliphour", m.ws) > s.clips.perHour) return c.say(`@${m.name} that's enough clips for this hour.`);
  const r = await db.clipRequest.create({ data: { id: randomUUID(), ws: m.ws, platform: YT, uid: m.uid, name: m.name, kind: "clip", seconds } });
  await queueWork({ do: "clip", ws: m.ws, id: r.id }, `clip-${r.id}`);
  await publish(m.ws, { type: "clip", id: r.id, status: "waiting", name: m.name, seconds });
}
async function mark(c: Ctx, why: string) {
  if (!await once(10, "mark", c.m.ws)) return;
  try {
    const r = await ask<{ job: string; t: number }>("mark", c.m.ws, { platform: YT, why });
    await db.highlight.create({ data: { ws: c.m.ws, job: r.job, streamAt: r.t, score: 100, signals: { why: [`marked by ${c.m.name}`], note: c.args.join(" ").slice(0, 100) } } });
    await publish(c.m.ws, { type: "highlight", score: 100, why: ["marked by a moderator"], at: Date.now() });
    await c.say(`@${c.m.name} marked at ${span(r.t)}.`);
  } catch (e) { await c.say(`@${c.m.name} ${e instanceof Refused ? e.message : "that didn't work."}`); }
}
const clipOff = (s: Settings) => s.clips.on ? "" : "Clips from chat are switched off.", clip = (help: string, run: Built["run"], x: Partial<Built> = {}): Built => ({ help, group: "Clips", role: s => s.clips.role, missing: clipOff, run, ...x });
type Info = keyof Settings["info"];
const info = (k: Info, help: string): Built => ({ help, group: "Info", cool: 10, missing: s => s.info[k] ? "" : "Write the answer first.", run: c => c.say(c.s.info[k]) });
const points = (s: Settings) => s.points.on ? "" : "Points are switched off.", play = (s: Settings) => s.points.games ? "" : "Games are switched off.", ai = (s: Settings) => s.ai.on ? "" : "SuluAI is switched off.", songs = (s: Settings) => s.songs.on ? "" : "Song requests are switched off.";
const offline = "The stream isn't live.";
/** Commands with one job that would be a hole if a custom command could take their name. */
const KEEP = /^(clip\d*|invite|uninvite|highlight|mark|lastclip|clipstatus|ai|translate|addcom|editcom|delcom|regular|permit|addquote|skipsong)$/;
export const reserved = (n: string) => KEEP.test(n);

export const BUILT: Record<string, Built> = {
  hello: { help: "Says hello back.", group: "Chat", cool: 3, run: c => c.say(`Sat Sri Akal ${c.m.name} ji! Stream ch tuhadda swagat aa ❤️`) },
  help: { help: "How to use the bot.", group: "Chat", cool: 20, run: c => c.say(`I'm SuluBot 🤖 Type ${c.s.prefix}commands to see what I can do.`) },
  commands: { help: "Lists the commands you may use.", group: "Chat", cool: 20, run: async c => {
    const own = await db.command.findMany({ where: { ws: c.m.ws, enabled: true }, orderBy: { name: "asc" }, take: 60 }), names = [...own.filter(x => c.may(x.role as ChatRole)).map(x => x.name), ...Object.keys(BUILT).filter(k => !["commands", "help"].includes(k) && BUILT[k]!.group !== "Moderators" && on(k, c.s) && allowed(k, c.s, c.m))];
    let out = ""; for (const n of new Set(names)) { const next = `${out}${out ? " " : ""}${c.s.prefix}${n}`; if ([...next].length > 196) { out += " …"; break; } out = next; }
    return c.say(out); } },
  ping: { help: "Is the bot awake?", group: "Chat", cool: 5, run: c => c.say(`@${c.m.name} pong! 🏓 I'm here.`) },
  lurk: { help: "Say you're watching quietly.", group: "Chat", run: async c => { if (!await once(60, "lurk", c.m.ws, c.m.uid)) return; await put(`lurk:${c.m.ws}:${c.m.uid}`, Date.now(), 43200); return c.say(pick(LURK).replace("{a}", c.m.name)); } },
  unlurk: { help: "Say you're back.", group: "Chat", run: async c => { const t = await get<number>(`lurk:${c.m.ws}:${c.m.uid}`); if (!t) return; await drop(`lurk:${c.m.ws}:${c.m.uid}`); return c.say(`Welcome back ${c.m.name}! You lurked for ${span((Date.now() - t) / 1000)} ❤️`); } },

  youtube: { help: "Your channel's link.", group: "Info", cool: 10, run: c => c.say(c.s.info.youtube || `https://www.youtube.com/channel/${c.room.channel}`) },
  instagram: info("instagram", "Your Instagram."),
  socials: { ...info("socials", "All your links."), missing: s => s.info.socials || s.info.instagram ? "" : "Write the answer first.", run: c => c.say(c.s.info.socials || `Instagram: ${c.s.info.instagram}`) },
  uptime: { help: "How long you've been live.", group: "Info", cool: 5, run: c => c.say(c.room.live ? `Live for ${span((Date.now() - c.room.live.start) / 1000)}.` : offline) },
  title: { help: "The stream's title, from YouTube.", group: "Info", cool: 5, run: c => c.say(c.room.live?.title || offline) },
  game: { help: "What you're playing. Moderators change it with !game NAME. YouTube doesn't tell bots the game.", group: "Info", missing: () => "", run: async c => {
    const g = c.args.join(" ").slice(0, 100); if (g && c.may("moderator")) { await saveSettings(c.m.ws, { info: { game: g } }); return c.say(`Game set to ${g}.`); }
    if (c.s.info.game && await once(5, "cmd", c.m.ws, "game")) return c.say(`Now playing: ${c.s.info.game}`); } },
  rules: info("rules", "The rules of your chat."), setup: info("setup", "Your streaming setup."), pc: info("pc", "Your PC."), sens: info("sens", "Your sensitivity."),

  joke: { help: "A joke.", group: "Fun", cool: 10, run: c => c.say(pick(JOKES)) },
  "8ball": { help: "Answers a yes or no question.", group: "Fun", cool: 3, run: c => c.say(c.args.length ? `@${c.m.name} 🎱 ${pick(BALL)}` : `@${c.m.name} ask me something first.`) },
  hug: { help: "Hug someone.", group: "Fun", cool: 3, run: c => c.say(pick(HUGS).replace("{a}", c.m.name).replace("{b}", (c.args.join(" ") || "everyone").replace(/^@/, "").slice(0, 60))) },
  quote: { help: "One of your saved quotes. !quote 3 for a certain one.", group: "Fun", cool: 5, run: async c => {
    const q = await db.quote.findMany({ where: { ws: c.m.ws }, orderBy: { at: "asc" }, take: 1000 }); if (!q.length) return c.say("No quotes saved yet.");
    const n = Number(c.args[0]), i = Number.isInteger(n) && n >= 1 && n <= q.length ? n - 1 : Math.floor(Math.random() * q.length); return c.say(`#${i + 1}: ${q[i]!.text}`); } },
  roll: { help: "Rolls a dice.", group: "Fun", cool: 3, missing: play, run: c => c.say(`@${c.m.name} rolled ${games.roll(Number(c.args[0]) || 6)}.`) },
  coinflip: { help: "Heads or tails.", group: "Fun", cool: 3, missing: play, run: c => c.say(`@${c.m.name} ${games.coin()}!`) },

  points: { help: "How many points you have.", group: "Points", cool: 3, missing: points, run: async c => { const v = await db.viewer.findUnique({ where: who(c.m.ws, c.m.uid) }); return c.say(`@${c.m.name} you have ${v?.points ?? 0} ${c.s.points.name}.`); } },
  watchtime: { help: "How long you've been active in chat. YouTube doesn't tell bots who is watching.", group: "Points", cool: 3, run: async c => { const v = await db.viewer.findUnique({ where: who(c.m.ws, c.m.uid) }); return c.say(`@${c.m.name} you've been active in chat for ${span(v?.activeSec ?? 0)}, ${v?.messages ?? 0} messages.`); } },
  leaderboard: { help: "The five with the most points.", group: "Points", cool: 15, missing: points, run: async c => { const t = await top(c.m.ws, 5); return c.say(t.length ? t.map((v, i) => `${i + 1}. ${v.name} ${v.points}`).join("  ") : "Nobody has points yet."); } },
  give: { help: "Give someone points: !give @name 50", group: "Points", cool: 3, missing: points, run: async c => {
    const n = Number(c.args.at(-1)), to = c.args.slice(0, -1).join(" ").replace(/^@/, "");
    if (!to || !Number.isInteger(n) || n < 1) return c.say(`Use: ${c.s.prefix}give @name 50`);
    const v = await named(c.m.ws, to); if (!v || v.uid === c.m.uid) return c.say(`@${c.m.name} I don't know that person yet.`);
    if (!await change(c.m.ws, c.m.uid, c.m.name, -n, `gift to ${v.name}`)) return c.say(`@${c.m.name} you don't have that many.`);
    await change(c.m.ws, v.uid, v.name, n, `gift from ${c.m.name}`); return c.say(`@${c.m.name} gave ${v.name} ${n} ${c.s.points.name}.`); } },
  gamble: { help: "Play with your points. They have no real value.", group: "Points", missing: s => points(s) || play(s), run: async c => {
    const n = Number(c.args[0]); if (!Number.isInteger(n) || n < 1 || n > c.s.points.maxBet) return c.say(`Use: ${c.s.prefix}gamble 1 to ${c.s.points.maxBet}`);
    if (!await once(15, "gamble", c.m.ws, c.m.uid)) return;
    if (!await change(c.m.ws, c.m.uid, c.m.name, -n, "game")) return c.say(`@${c.m.name} you don't have that many.`);
    if (!games.gamble()) return c.say(`@${c.m.name} lost ${n}. Next time, veere!`);
    await change(c.m.ws, c.m.uid, c.m.name, n * 2, "game won"); return c.say(`@${c.m.name} won ${n} ${c.s.points.name}! 🎉`); } },

  giveaway: { help: "What can be won right now.", group: "Giveaway", cool: 10, run: async c => { const g = await running(c.m.ws); return c.say(g ? `🎁 ${g.title}. Type ${g.keyword} or ${c.s.prefix}join to enter${g.cost ? ` (${g.cost} ${c.s.points.name})` : ""}.` : "No giveaway right now."); } },
  join: { help: "Enter the giveaway.", group: "Giveaway", run: async c => { const r = await enter(c.m, true); if (r === "poor") return c.say(`@${c.m.name} you don't have enough ${c.s.points.name} to enter.`); if (!r && await once(15, "cmd", c.m.ws, "join")) return c.say("No giveaway right now."); } },

  sr: { help: "Ask for a song: !sr YOUTUBE-LINK", group: "Songs", role: s => s.songs.role, missing: songs, run: async c => {
    const q = c.args.join(" "); if (!q) return c.say(`Use: ${c.s.prefix}sr YouTube link`); if (!c.room.port) return;
    if (!c.may("moderator") && !await once(15, "sr", c.m.ws, c.m.uid)) return; return c.say(`@${c.m.name} ${await request(c.m, c.room.port, q, c.may("moderator"))}`); } },
  song: { help: "The song that's playing.", group: "Songs", cool: 5, missing: songs, run: async c => { const x = (await queue(c.m.ws, 1))[0]; return c.say(x?.status === "playing" ? `🎵 ${x.title}, asked for by ${x.name}` : "Nothing is playing."); } },
  songlist: { help: "The next songs.", group: "Songs", cool: 10, missing: songs, run: async c => { const q = (await queue(c.m.ws, 20)).filter(x => x.status === "waiting"); return c.say(q.length ? `${q.length} waiting. Next: ${q.slice(0, 3).map(x => x.title.slice(0, 45)).join(" | ")}` : "The list is empty."); } },
  skipsong: { help: "Skips the song that's playing.", group: "Songs", role: "moderator", missing: songs, run: c => step(c.m.ws, true) },

  clip: clip("Clips the last 30 seconds. !clip 45 for another length.", c => { const n = Number(c.args[0]); return askClip(c, Number.isInteger(n) && n >= 5 && n <= 180 ? n : 30); }),
  clip30: clip("Clips the last 30 seconds.", c => askClip(c, 30)), clip60: clip("Clips the last 60 seconds.", c => askClip(c, 60)), clip90: clip("Clips the last 90 seconds.", c => askClip(c, 90)),
  highlight: clip("Tells SuluClip's AI to look at this moment.", c => mark(c, "highlight")), mark: clip("Marks this moment for later.", c => mark(c, "mark")),
  invite: { help: "!invite @name lets someone use the clip commands. Only you can.", group: "Clips", role: "owner", missing: clipOff, run: c => invite(c, true) },
  uninvite: { help: "!uninvite @name takes that back. Only you can.", group: "Clips", role: "owner", missing: clipOff, run: c => invite(c, false) },
  lastclip: clip("The newest clip you approved.", async c => { const x = await db.clipRequest.findFirst({ where: { ws: c.m.ws, url: { not: "" }, review: "approved" }, orderBy: { at: "desc" } }); return c.say(x ? `Last clip: ${x.title.slice(0, 60)} ${x.url}` : "No shared clip yet."); }, { role: "everyone", cool: 15 }),
  clipstatus: clip("Is SuluClip recording, and how is the last clip doing?", async c => {
    const r = await db.clipRequest.findFirst({ where: { ws: c.m.ws }, orderBy: { at: "desc" } }), live = await ask<ClipStatus>("status", c.m.ws).catch(() => null);
    return c.say(`${live ? live.recording.length ? `Recording ${span(live.recording[0]!.seconds)}.` : "Not recording." : "SuluClip isn't answering."} ${r ? `Last request: ${r.status}${r.error ? `, ${r.error}` : ""}.` : "No clip asked for yet."}`); }, { cool: 5 }),

  ai: { help: "Ask SuluAI anything: !ai QUESTION", group: "AI", role: s => s.ai.role, missing: ai, run: async c => {
    const text = c.args.join(" ").trim(); if (!text) return c.say(`@${c.m.name} ask me something: ${c.s.prefix}ai your question`);
    if (!c.may("moderator") && !await once(c.s.ai.userCooldown, "ai", c.m.ws, c.m.uid)) return;
    return queueWork({ do: "ai", ws: c.m.ws, name: c.m.name, text: text.slice(0, 400) }); } },
  translate: { help: "!translate punjabi TEXT. Also english, hindi, urdu, roman.", group: "AI", role: s => s.ai.role, missing: ai, run: async c => {
    const first = (c.args[0] ?? "").toLowerCase(), to = c.args.length > 1 && Object.hasOwn(TO, first) ? TO[first]! : "", text = (to ? c.args.slice(1) : c.args).join(" ").trim(); if (!text) return c.say(`Use: ${c.s.prefix}translate english your text`);
    if (!c.may("moderator") && !await once(c.s.ai.userCooldown, "ai", c.m.ws, c.m.uid)) return;
    return queueWork({ do: "ai", ws: c.m.ws, name: c.m.name, text: text.slice(0, 300), to: to || "en" }); } },

  addcom: { help: "!addcom !name answer. Before the name: -ul=mod for moderators only, -cd=30 for a 30 second pause.", group: "Moderators", role: "moderator", run: c => manage(c, "add") },
  editcom: { help: "!editcom !name new answer", group: "Moderators", role: "moderator", run: c => manage(c, "edit") }, delcom: { help: "!delcom !name", group: "Moderators", role: "moderator", run: c => manage(c, "del") },
  regular: { help: "!regular add @name, !regular remove @name", group: "Moderators", role: "moderator", run: async c => {
    const [what, ...rest] = c.args, v = await named(c.m.ws, rest.join(" ")); if (!/^(add|remove)$/.test(what ?? "") || !v) return c.say(v ? `Use: ${c.s.prefix}regular add @name` : "I don't know that person yet.");
    if (what === "add") await db.regular.upsert({ where: { ws_uid: { ws: c.m.ws, uid: v.uid } }, create: { ws: c.m.ws, uid: v.uid, name: v.name, by: c.m.name }, update: { blocked: false, name: v.name, by: c.m.name } }); else await db.regular.deleteMany({ where: { ws: c.m.ws, uid: v.uid, blocked: false } });
    await drop(`who:${c.m.ws}:${v.uid}`); return c.say(`${v.name} is ${what === "add" ? "a regular now ❤️" : "no longer a regular."}`); } },
  permit: { help: "!permit @name lets someone post a link for one minute.", group: "Moderators", role: "moderator", run: async c => { const v = await named(c.m.ws, c.args.join(" ")); if (!v) return c.say("I don't know that person yet."); await put(`permit:${c.m.ws}:${v.uid}`, 1, 60); return c.say(`@${v.name} you may post a link now, for one minute.`); } },
  addquote: { help: "!addquote WORDS saves a quote.", group: "Moderators", role: "moderator", run: async c => { const text = c.args.join(" ").slice(0, 190); if (!text) return; if (await db.quote.count({ where: { ws: c.m.ws } }) >= 1000) return c.say("1000 quotes is the most."); await db.quote.create({ data: { ws: c.m.ws, text, by: c.m.name } }); return c.say(`Saved as quote #${await db.quote.count({ where: { ws: c.m.ws } })}.`); } },
};
async function invite(c: Ctx, yes: boolean) {
  const P = c.s.prefix, name = c.args.join(" ").replace(/^@/, "").trim(), same = (x: string) => x.replace(/^@/, "").toLowerCase() === name.toLowerCase();
  const v = yes ? await named(c.m.ws, name) : c.s.clips.invited.find(x => same(x.name));
  if (yes && v && await db.viewer.count({ where: { ws: c.m.ws, platform: YT, name: { equals: v.name, mode: "insensitive" } } }) > 1) return c.say(`Two people are called ${v.name}. Pick the right one on the AutoClip page.`);
  if (!v) return c.say(name ? yes ? "I don't know that person yet. They have to write in chat once." : "That person isn't invited." : `Use: ${P}${yes ? "" : "un"}invite @name`);
  if (!await clipper(c.m.ws, { uid: v.uid, name: v.name }, yes)) return c.say("200 people is the most.");
  await log(c.m.ws, "info", "audit", `${c.m.name} (chat): ${yes ? "invited" : "uninvited"} ${v.name} for clips`);
  return c.say(yes ? `@${v.name} you can make clips now. Type ${P}clip` : `${v.name} can't make clips any more.`);
}
/** Adds or removes one person who may use the clip commands. False when the list is full. */
export async function clipper(ws: string, p: { uid: string; name: string }, yes: boolean) {
  forgetSettings(ws); const rest = (await settings(ws)).clips.invited.filter(x => x.uid !== p.uid); if (yes && rest.length >= 200) return false;
  await saveSettings(ws, { clips: { invited: yes ? [...rest, p] : rest } }); return true;
}
const byInvite = (k: string, s: Settings) => s.clips.who === "invited" && typeof BUILT[k]!.role === "function" && BUILT[k]!.group === "Clips";
/** May this person use this default command? Clip commands can be for the owner and invited people alone, moderators too have to be invited then. */
export const allowed = (k: string, s: Settings, m: { uid: string; role: ChatRole }) => byInvite(k, s) ? m.role === "owner" || s.clips.invited.some(x => x.uid === m.uid) : RANK[m.role] >= RANK[roleOf(k, s)];
/** What the dashboard shows: a role, or "invited". */
export const forWhom = (k: string, s: Settings): ChatRole | "invited" => byInvite(k, s) ? "invited" : roleOf(k, s);
export const roleOf = (k: string, s: Settings): ChatRole => { if (BUILT[k]!.role === "owner") return "owner"; const r = s.cmds[k]?.role ?? BUILT[k]!.role ?? "everyone", v = typeof r === "function" ? r(s) : r; return BUILT[k]!.group === "Moderators" && RANK[v] < RANK.moderator ? "moderator" : v; };    // never opened to everyone
export const missing = (k: string, s: Settings) => BUILT[k]!.missing?.(s) ?? "";
export const on = (k: string, s: Settings) => (s.cmds[k]?.on ?? true) && !missing(k, s);

export const NAME = /^[\p{L}\p{M}\p{N}_-]{1,30}$/u, MOST = 300;
const LEVEL: Record<string, ChatRole> = { everyone: "everyone", member: "member", sub: "member", subscriber: "member", regular: "regular", reg: "regular", mod: "moderator", moderator: "moderator", owner: "owner" };
/** !addcom, !editcom and !delcom, the way Nightbot has them. */
async function manage(c: Ctx, what: "add" | "edit" | "del") {
  const a = [...c.args], set: { role?: ChatRole; cooldown?: number } = {}; let bad = "";
  while (a[0]?.startsWith("-")) { const [k, v = ""] = a.shift()!.slice(1).split("="); const n = Number(v); if (k === "ul" && LEVEL[v.toLowerCase()]) set.role = LEVEL[v.toLowerCase()]!; else if (k === "cd" && v && Number.isInteger(n) && n >= 0 && n <= 3600) set.cooldown = n; else bad = k ?? ""; }
  const name = (a.shift() ?? "").toLowerCase().replace(/^[!?.$]/, ""), P = c.s.prefix, me = `@${c.m.name}`; let reply = a.join(" ").slice(0, 400);
  if (bad || !NAME.test(name) || (!reply && (what === "add" || (what === "edit" && !Object.keys(set).length)))) return c.say(`${me} use: ${P}${what}com ${P}name${what === "del" ? "" : " answer"}`);
  if (reserved(name)) return c.say(`${me} ${P}${name} belongs to SuluBot.`);
  if (set.role && RANK[set.role] > RANK[c.m.role]) return c.say(`${me} you can't do that.`);
  try { reply = fromNightbot(reply); } catch (e) { return c.say(`${me} ${(e as Error).message}`); }
  const old = await db.command.findFirst({ where: { ws: c.m.ws, name } });
  if (old && RANK[old.role as ChatRole] > RANK[c.m.role]) return c.say(`${me} only the owner can change ${P}${name}.`);
  if (what === "add") {
    if (old) return c.say(`${me} ${P}${name} is there already. Use ${P}editcom.`);
    if (await db.command.count({ where: { ws: c.m.ws } }) >= MOST) return c.say(`${me} ${MOST} commands is the most.`);
    await db.command.create({ data: { ws: c.m.ws, name, reply, by: c.m.name, userCooldown: 0, ...set } });
  } else {
    if (!old) return c.say(`${me} there is no ${P}${name}.`);
    if (what === "del") await db.command.delete({ where: { id: old.id } }); else await db.command.update({ where: { id: old.id }, data: { ...(reply ? { reply } : {}), ...set } });
  }
  await log(c.m.ws, "info", "audit", `${c.m.name} (chat): ${what}com ${name}`);
  return c.say(`${me} ${P}${name} was ${{ add: "added", edit: "changed", del: "deleted" }[what]}.`);
}

export async function command(m: ChatMessage, say: Say, room: Room): Promise<boolean> {
  const s = await settings(m.ws);
  if (!m.text.startsWith(s.prefix)) return false;
  const [raw = "", ...args] = m.text.slice(1).trim().split(/\s+/), name = raw.toLowerCase();
  if (!NAME.test(name)) return false;
  const may = (r: ChatRole) => RANK[m.role] >= RANK[r], stat = () => db.dayStat.updateMany({ where: { ws: m.ws, day: today(m.at), platform: YT }, data: { commands: { increment: 1 } } });
  // the streamer's own command of the same name wins, except over the ones that do something
  const own = reserved(name) ? null : await db.command.findFirst({ where: { ws: m.ws, enabled: true, OR: [{ name }, { aliases: { has: name } }] } });
  if (own) {
    if (!may(own.role as ChatRole)) return true;
    if (!may("moderator") && ((own.userCooldown && !await once(own.userCooldown, "cmdu", own.id, m.uid)) || (own.cooldown && !await once(own.cooldown, "cmd", own.id)))) return true;
    const u = await db.command.update({ where: { id: own.id }, data: { uses: { increment: 1 } } }), v = /\{points\}/i.test(own.reply) ? await db.viewer.findUnique({ where: who(m.ws, m.uid) }) : null;
    const tpl = own.random ? pick(own.reply.split("\n").map(x => x.trim()).filter(Boolean)) : own.reply; await stat();
    await say(fill(tpl, { user: m.name, args, count: u.uses, points: v?.points ?? 0, touser: (args.join(" ") || m.name).replace(/^@/, ""), title: room.live?.title ?? "", game: s.info.game, uptime: room.live ? span((Date.now() - room.live.start) / 1000) : "" }));
    return true;
  }
  const key = name === "songrequest" ? "sr" : name, b = Object.hasOwn(BUILT, key) ? BUILT[key]! : null;
  if (!b) return false;
  if (!on(key, s) || !allowed(key, s, m)) return true;
  const cool = s.cmds[key]?.cool ?? b.cool ?? 0;
  if (cool && !may("moderator") && !await once(cool, "cmd", m.ws, key)) return true;
  await stat(); await db.$executeRaw`INSERT INTO "BuiltinUse" (ws, name, uses) VALUES (${m.ws}, ${key}, 1) ON CONFLICT (ws, name) DO UPDATE SET uses = "BuiltinUse".uses + 1`;
  await b.run({ m, args, s, say, may, room });
  return true;
}
