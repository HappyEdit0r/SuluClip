import "./env.js";
import { Queue } from "bullmq";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mayAsk } from "../src/ai/answer.js";
import { announce, approve, chase, clipDone, decline, makeClip } from "../src/clip-events/clips.js";
import { BUILT } from "../src/commands/commands.js";
import { buildApi } from "../src/core/api.js";
import { closeBus, connection, listen, OUT, outQueue, put, redis, WORK } from "../src/core/bus.js";
import { env } from "../src/core/config.js";
import { Engine } from "../src/core/engine.js";
import { Hub, type Link } from "../src/core/hub.js";
import { clean, startJobs } from "../src/core/jobs.js";
import { forgetSettings, saveSettings, settings } from "../src/core/settings.js";
import type { ChatMessage, Live, OutJob, Port } from "../src/core/types.js";
import { db } from "../src/database/client.js";
import { migrate } from "../src/database/migrate.js";
import { draw } from "../src/giveaways/giveaways.js";
import { change } from "../src/loyalty/points.js";
import { sign } from "../src/security/crypto.js";
import { timers } from "../src/timers/timers.js";
import { fake, until } from "./fake.js";
import { CID, pretend } from "./google.js";

const A = "u_aaa", B = "u_bbb"; let clip: Awaited<ReturnType<typeof fake>>, app: Awaited<ReturnType<typeof buildApi>>, recording = true, n = 0;
const said: string[] = [], did: string[] = [], port: Port = { send: async t => { said.push(t); }, remove: async i => { did.push(`remove ${i}`); }, timeout: async (u, s) => { did.push(`timeout ${u} ${s}`); return "ref1"; }, ban: async u => { did.push(`ban ${u}`); return "ref2"; }, unban: async x => { did.push(`unban ${x}`); }, song: async q => q === "bad" ? "send a YouTube link." : { video: q, title: `Song ${q}`, seconds: 60 } };
let live: Live | null = { video: "V1", title: "Ranked night", start: Date.now() - 3720_000, viewers: 5 };
const engine = new Engine(() => ({ live, port, channel: "UCme" }));
const say = (text: string, x: Partial<ChatMessage> = {}) => engine.message({ ws: A, id: `m${++n}`, uid: "u1", name: "Ann", text, role: "everyone", at: Date.now(), ...x });
const mod = (text: string, x: Partial<ChatMessage> = {}) => say(text, { role: "moderator", uid: "mod", name: "Mo", ...x }), onAir = (ws = A) => put(`live:${ws}`, { ...live, chat: "LC", mod: true }, 60);
const out = async () => (await outQueue().getJobs(["waiting", "delayed", "completed"])).map(j => j.data as OutJob);
const api = async (method: "GET" | "POST" | "PUT" | "DELETE", url: string, body?: unknown, who: object = { id: A, name: "Boss", admin: true }) => { const p = body === undefined ? "" : JSON.stringify(body); const r = await app.inject({ method, url, payload: p || undefined, headers: { ...sign(method, url, p, JSON.stringify(who)), ...(p ? { "content-type": "application/json" } : {}) } }); return { code: r.statusCode, d: r.body ? r.json() : null }; };

beforeAll(async () => {
  const c = new pg.Client({ connectionString: env.databaseUrl }); await c.connect(); await c.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public"); await c.end();
  expect(await migrate()).toEqual(["0001_init", "0002_youtube_only"]); expect(await migrate()).toEqual([]);
  clip = await fake(18787, r => {
    const what = r.path.split("/").pop()!, no = { status: 409, body: { detail: "Nothing is being recorded right now, so there is no footage to clip." } };
    if (what === "clip") return recording ? { body: { job: "J1" } } : no;
    if (what === "mark") return recording ? { body: { job: "J1", t: 120 } } : no;
    if (what === "share") return { body: { url: `https://x.test/pub/clip/${r.body.job}-${r.body.clip}` } };
    if (what === "ai") return { body: { reply: "GG veere!", tokens: 9 } };
    if (what === "status") return { body: { creators: [], ai: true, recording: [] } };
    return { body: { clips: [], removed: 1 } };
  });
  app = await buildApi();
});
beforeEach(async () => { await redis.flushdb(); said.length = did.length = 0; clip.seen.length = 0; recording = true; for (const t of ["Workspace", "Member", "Connection", "Command", "Timer", "Viewer", "Giveaway", "Entry", "ClipRequest", "Highlight", "Overlay", "Automation", "AiUse", "DayStat", "StreamEvent", "ModLog", "BotLog", "BuiltinUse", "Regular", "Quote", "Song", "ChatLog", "Ticket", "RoleMenu"]) await db.$executeRawUnsafe(`TRUNCATE "${t}"`); forgetSettings(); live = { video: "V1", title: "Ranked night", start: Date.now() - 3720_000, viewers: 5 }; });
afterAll(async () => { await app.close(); await clip.close(); await closeBus(); await db.$disconnect(); });

describe("commands and points", () => {
  it("answers its own commands with roles, cooldowns and other names", async () => {
    await db.command.create({ data: { ws: A, name: "sat", aliases: ["hi"], reply: "Sat Sri Akal {user}! #{count}", userCooldown: 0, cooldown: 60 } }); await db.command.create({ data: { ws: A, name: "secret", reply: "x", role: "moderator" } });
    await say("!sat"); await say("!hi"); await say("!secret"); await say("!nothere"); expect(said).toEqual(["Sat Sri Akal Ann! #1"]);
    await say("!hi", { role: "moderator" }); expect(said.at(-1)).toBe("Sat Sri Akal Ann! #2");
    await say("!sat", { ws: B }); expect(said).toHaveLength(2);                                          // another workspace has no such command
  });
  it("hears a message once and never a bot", async () => { await db.command.create({ data: { ws: A, name: "x", reply: "y", cooldown: 0, userCooldown: 0 } }); await say("!x", { id: "same" }); await say("!x", { id: "same" }); await say("!x", { bot: true }); expect(said).toHaveLength(1); });
  it("a viewer's words can't fill in more words", async () => { await db.command.create({ data: { ws: A, name: "echo", reply: "{args}", cooldown: 0, userCooldown: 0 } }); await say("!echo {points} {random:a|b}"); expect(said).toEqual(["{points} {random:a|b}"]); });
  it("points can't go below zero, even all at once", async () => {
    await change(A, "u1", "Ann", 100, "start"); const r = await Promise.all(Array.from({ length: 10 }, () => change(A, "u1", "Ann", -30, "spend"))); expect(r.filter(Boolean)).toHaveLength(3);
    expect((await db.viewer.findFirst({ where: { ws: A, uid: "u1" } }))!.points).toBe(10); await say("hi", { uid: "u2", name: "Bob" }); await say("!give @bob 50"); expect(said.at(-1)).toContain("don't have that many"); await say("!give bob 5", { role: "moderator" }); expect(said.at(-1)).toContain("gave Bob 5");
  });
});
it("many first messages at the same moment", async () => { await Promise.all(Array.from({ length: 40 }, (_, i) => say("yo", { uid: `x${i % 4}` }))); const v = await db.viewer.findMany({ where: { ws: A } }); expect(v).toHaveLength(4); expect(v.reduce((a, x) => a + x.messages, 0)).toBe(40); expect(v.every(x => x.points === 5)).toBe(true); expect((await db.dayStat.findFirst())!.messages).toBe(40); });
describe("moderation", () => {
  it("warns, then times out, and what is removed starts nothing", async () => {
    await saveSettings(A, { mod: { on: true, words: ["spam"], wordsDo: "warn", warnings: 2, timeoutSec: 60 } }); await db.command.create({ data: { ws: A, name: "spam", reply: "no" } });
    await say("!spam"); expect(said[0]).toContain("Warning 1 of 2"); await say("spam again"); expect(did).toEqual([expect.stringMatching(/^remove/), expect.stringMatching(/^remove/), "timeout u1 60"]); expect(await db.modLog.count()).toBe(2);
  });
});
describe("giveaways", () => {
  it("one entry each, takes the cost once, draws different winners", async () => {
    const g = await db.giveaway.create({ data: { ws: A, title: "Key", keyword: "!win", cost: 10 } }); await change(A, "u1", "Ann", 25, "x"); await change(A, "u2", "Bob", 25, "x");
    await Promise.all([say("!win"), say("!WIN "), say("!win")]); await say("!win", { uid: "u2", name: "Bob" }); await say("!win", { uid: "u3", name: "Poor" }); expect(await db.entry.count()).toBe(2); expect((await db.viewer.findFirst({ where: { uid: "u1" } }))!.points).toBeLessThanOrEqual(20); expect((await db.viewer.findFirst({ where: { uid: "u1" } }))!.points).toBeGreaterThanOrEqual(15);
    const w = [await draw(A, g.id), await draw(A, g.id)]; expect(new Set(w.map(x => x!.uid)).size).toBe(2); expect(await draw(A, g.id)).toBeNull(); expect(await draw(B, g.id)).toBeNull();
  });
});
describe("clips from chat", () => {
  const sent = async (t: string) => { said.length = 0; await say(t); return said[0] ?? ""; }, mods = () => saveSettings(A, { clips: { who: "role" } });
  it("everyone can chat, only the owner and invited people can clip, and only the owner invites", async () => {
    const n = () => db.clipRequest.count(), owner = (t: string) => say(t, { role: "owner", uid: "own", name: "Boss" }), rest = async () => { for (const k of await redis.keys("*")) if (/clip/.test(k)) await redis.del(k); };
    await say("hello all"); await mod("hi"); await say("!clip30"); await mod("!clip30"); expect(await n()).toBe(0); expect(await sent("!commands")).not.toContain("!clip");
    await mod("!invite @Ann"); await say("!clip30"); expect(await n()).toBe(0);                                   // a moderator can't invite
    await owner("!invite @Nobody"); expect(said.at(-1)).toContain("don't know"); await owner("!invite @ann"); expect(said.at(-1)).toContain("you can make clips now"); expect((await settings(A)).clips.invited).toEqual([{ uid: "u1", name: "Ann" }]);
    await say("!clip30"); expect(await n()).toBe(1); await rest(); await say("!clip30", { uid: "u2", name: "Ann" }); expect(await n()).toBe(1);      // the same name is not the same person
    await owner("!clip30"); expect(await n()).toBe(2); await rest(); await owner("!uninvite Ann"); await say("!clip30"); expect(await n()).toBe(2); await owner("!invite Ann"); expect(said.at(-1)).toContain("Two people"); expect((await settings(A)).clips.invited).toEqual([]);
    expect((await api("PUT", "/v1/clippers", { uid: "mod", name: "Mo" })).code).toBe(200); await mod("!clip30"); expect(await n()).toBe(3); expect((await api("GET", "/v1/defaults")).d.find((x: { name: string }) => x.name === "clip30").role).toBe("invited"); await api("POST", "/v1/clippers/remove", { uid: "mod" }); expect((await settings(A)).clips.invited).toEqual([]);
    await saveSettings(A, { clips: { who: "role" } }); await rest(); await mod("!clip30"); expect(await n()).toBe(4);
    const admin = { id: B, name: "Helper", admin: false }; await db.member.create({ data: { ws: A, userId: B, name: "Helper", role: "administrator" } });
    expect((await api("PUT", `/v1/clippers?ws=${A}`, { uid: "x", name: "X" }, admin)).code).toBe(403); await api("PUT", `/v1/settings?ws=${A}`, { clips: { perHour: 9, who: "invited", invited: [{ uid: "x", name: "X" }] } }, admin); expect((await settings(A)).clips).toMatchObject({ perHour: 9, who: "role", invited: [] });
  });
  const ask = async () => { await mods(); await say("!clip30", { role: "moderator" }); return (await db.clipRequest.findFirst({ where: { ws: A } }))!; };
  it("only moderators, one at a time, and the request reaches SuluClip once", async () => {
    await say("!clip30"); expect(await db.clipRequest.count()).toBe(0); const r = await ask(); await say("!clip", { role: "moderator", uid: "u9" }); expect(await db.clipRequest.count()).toBe(1); expect(said.at(-1)).toContain("just made");
    await makeClip(A, r.id); await makeClip(A, r.id); const c = clip.seen.filter(s => s.path.endsWith("/clip")); expect(c).toHaveLength(1); expect(c[0]!.body).toMatchObject({ ws: A, seconds: 30, req: r.id }); expect(c[0]!.headers["x-sb-sign"]).toMatch(/^[0-9a-f]{64}$/);
  });
  it("says so when nothing is recorded, and asks OBS when it is connected", async () => {
    recording = false; const r = await ask(); await makeClip(A, r.id); expect((await db.clipRequest.findUnique({ where: { id: r.id } }))!).toMatchObject({ status: "failed" }); expect(JSON.stringify(await out())).toContain("Nothing is being recorded");
    await put(`bridge:${A}`, {}, 60); const heard: string[] = [], off = await listen(`live:${A}`, m => heard.push(m)); const r2 = await db.clipRequest.create({ data: { ws: A, platform: "youtube", uid: "u", name: "Mod", kind: "clip" } }); await makeClip(A, r2.id); await until(() => heard.some(h => h.includes("saveReplay"))); off(); expect((await db.clipRequest.findUnique({ where: { id: r2.id } }))!.status).toBe("obs");
  });
  const row = (req: string) => ({ job: "J1", clip: "clip001", title: "Big win", status: "done", score: 90, seconds: 30, at: 1, req, error: "" });
  it("waits for approval, then tells chat once, with the whole link", async () => {
    await saveSettings(A, { announce: { on: true, creator: "HXPPY" } }); const r = await ask(); await makeClip(A, r.id); const long = { ...row(r.id), title: "Big win ".repeat(30) }; await Promise.all([clipDone(A, long), clipDone(A, long)]); expect(clip.seen.some(s => s.path.endsWith("/share"))).toBe(false); await say("!lastclip"); expect(said.at(-1)).toBe("No shared clip yet.");
    expect(await approve(B, r.id)).toBe(false); expect(await approve(A, r.id)).toBe(true); expect(await approve(A, r.id)).toBe(false); await Promise.all([announce(A, r.id), announce(A, r.id)]);
    const told = (await out()).filter(j => j.do === "send" && j.text.startsWith("New clip")) as { text: string }[]; expect(told).toHaveLength(1); expect(told[0]!.text).toMatch(/^New clip by HXPPY: Big win .*… https:\/\/x\.test\/pub\/clip\/J1-clip001$/); expect(told[0]!.text.length).toBeLessThanOrEqual(200);
    expect(await decline(A, r.id)).toBe(true); expect(clip.seen.at(-1)!.path).toMatch(/unshare$/);
  });
  it("stays quiet about clips nobody asked for in chat, unless wanted", async () => { await saveSettings(A, { announce: { on: true } }); await clipDone(A, row("")); expect(await db.clipRequest.count()).toBe(0); await saveSettings(A, { announce: { everyClip: true } }); await clipDone(A, row("")); await clipDone(A, row("")); expect(await db.clipRequest.count()).toBe(1); await chase(); });
});
describe("timers, AI and automations", () => {
  it("a timer waits for a live chat that moves, and two never talk at once", async () => {
    const ago = { lastAt: new Date(Date.now() - 6e5), everyMin: 5, minLines: 2, ws: A }; await db.timer.create({ data: { ...ago, name: "t", messages: ["one", "two"] } }); await say("a"); await say("b"); await timers(); expect(await out()).toHaveLength(0);          // chat moved, but the bot is in no live chat
    await onAir(); await Promise.all([timers(), timers()]); expect(await out()).toMatchObject([{ text: "one", low: true }]); await timers(Date.now() + 4e5); expect(await out()).toHaveLength(1);                           // nobody wrote since
    await say("c"); await say("d"); await db.timer.create({ data: { ...ago, name: "u", messages: ["x", "y"], minLines: 0, random: true } }); await timers(Date.now() + 4e5); expect(await out()).toHaveLength(1); await redis.del(`${env.prefix}:once:timergap:${A}`); await timers(Date.now() + 4e5); expect(await out()).toHaveLength(2);
  });
  it("when a stream starts, timers count from then", async () => { await db.timer.create({ data: { ws: A, name: "t", messages: ["one"], minLines: 0, lastAt: new Date(0) } }); await onAir(); await engine.event({ ws: A, kind: "online", name: "Me", amount: 0, text: "", dedupe: "on1", at: Date.now() }); await timers(); expect(await out()).toHaveLength(0); });
  it("the AI's daily limit holds when many ask at once", async () => { expect((await Promise.all(Array.from({ length: 12 }, () => mayAsk(A, 5)))).filter(Boolean)).toHaveLength(5); expect(await mayAsk(B, 5)).toBe(true); });
  it("an automation runs on an event, told once", async () => {
    await db.automation.create({ data: { ws: A, name: "sc", trigger: { type: "event", match: "superchat" }, conditions: { minAmount: 5 }, actions: [{ type: "chat", text: "Thank you {user} for {amount}!" }] } }); await db.automation.create({ data: { ws: A, name: "old", trigger: { type: "event", match: "raid" }, actions: [{ type: "discord", channel: "12345", text: "x" }] } }); const e = { ws: A, kind: "superchat" as const, name: "Bob", amount: 9, text: "₹9.00 GG", dedupe: "r1", at: Date.now() };
    await engine.event(e); await engine.event(e); await until(async () => (await out()).length); await new Promise(r => setTimeout(r, 100)); expect((await out()).map(j => (j as { text: string }).text)).toEqual(["Thank you Bob for ₹9.00!"]);
  });
  it("the workers do it all together", async () => {
    await saveSettings(A, { ai: { on: true } }); const stop = await startJobs(), hub = new Hub(); hub.links.set(A, { link: { ...port, live, start() {}, stop: async () => {}, isMod() {} } as Link, stamp: "x", channel: "UCme" }); vi_sync(hub); await hub.start();
    (hub as unknown as { tellLive(ws: string): void }).tellLive(A); await until(() => clip.seen.some(s => s.path.endsWith("/live"))); expect(clip.seen.find(s => s.path.endsWith("/live"))!.body).toEqual({ ws: A, channel: "UCme", video: live.video });
    await say("!ai ki haal aa?"); await until(() => said.includes("@Ann GG veere!")); expect(clip.seen.find(s => s.path.endsWith("/ai"))!.body).toMatchObject({ text: "ki haal aa?", persona: "punjabi", translate: false }); await say("!translate english ki haal aa", { uid: "u7" }); await until(() => clip.seen.some(s => s.body.translate)); expect(clip.seen.find(s => s.body.translate)!.body).toMatchObject({ lang: "en", text: "ki haal aa" });
    await saveSettings(A, { clips: { who: "role" } }); await say("!clip", { role: "moderator" }); await until(() => said.some(s => s.includes("clipping the last 30"))); await hub.stop(); await stop(); await clean();
  });
});
function vi_sync(h: Hub) { h.sync = async () => {}; }

describe("Nightbot-style commands", () => {
  const sent = async (t: string, x: Partial<ChatMessage> = {}) => { said.length = 0; await say(t, x); return said[0] ?? ""; };
  it("the default commands answer with what is true, or stay quiet", async () => {
    expect(await sent("!hello")).toContain("Ann"); expect(await sent("!uptime")).toBe("Live for 1h 2m."); expect(await sent("!title")).toBe("Ranked night"); expect(await sent("!youtube")).toBe("https://www.youtube.com/channel/UCme"); expect(await sent("!ping")).toContain("pong");
    for (const c of ["instagram", "socials", "rules", "pc", "sens", "setup", "game", "ai hi", "translate hi", "sr x"]) expect(await sent(`!${c}`), c).toBe(""); await saveSettings(A, { info: { rules: "Be nice", instagram: "@hxppy" } }); expect(await sent("!rules")).toBe("Be nice"); expect(await sent("!socials")).toBe("Instagram: @hxppy");
    expect(await sent("!hug @Bob")).toMatch(/Ann.*Bob/); expect(await sent("!8ball will I win?")).toContain("🎱"); expect((await sent("!joke")).length).toBeGreaterThan(10); expect(await sent("!quote")).toContain("No quotes"); expect(await sent("!giveaway")).toBe("No giveaway right now."); expect(await sent("!watchtime")).toContain("active in chat");
    const all = await sent("!commands"); expect([...all].length).toBeLessThanOrEqual(200); for (const c of ["!instagram", "!rules", "!uptime"]) expect(all).toContain(c); for (const c of ["!pc", "!addcom", "!clip", "!ai "]) expect(all).not.toContain(c);
    live = null; expect(await sent("!uptime", { role: "moderator" })).toBe("The stream isn't live.");
  });
  it("all the commands that were asked for exist", () => { for (const c of "hello help commands youtube instagram socials uptime game title rules setup pc sens ping joke 8ball hug quote lurk unlurk points watchtime leaderboard giveaway join clip clip30 clip60 clip90 mark lastclip clipstatus highlight ai translate addcom editcom delcom".split(" ")) expect(BUILT, c).toHaveProperty(c); });
  it("moderators add, change and delete commands from chat; others can't", async () => {
    await say("!addcom !wave hey"); expect(await db.command.count()).toBe(0); expect(said).toEqual([]);
    await mod("!addcom -ul=mod -cd=30 !Wave Hello $(user), from $(touser)!"); expect(said.at(-1)).toBe("@Mo !wave was added."); expect(await db.command.findFirst()).toMatchObject({ name: "wave", reply: "Hello {user}, from {touser}!", role: "moderator", cooldown: 30, by: "Mo" }); expect(await sent("!wave")).toBe(""); expect(await sent("!wave Bob", { role: "moderator" })).toBe("Hello Ann, from Bob!");
    await mod("!addcom !wave again"); expect(said.at(-1)).toContain("there already"); await mod("!editcom !wave -x"); expect((await db.command.findFirst())!.reply).toBe("-x"); await mod("!editcom -ul=everyone wave"); expect(await db.command.findFirst()).toMatchObject({ role: "everyone", reply: "-x" });
    for (const t of ["!addcom !clip x", "!addcom !delcom x", "!addcom !x $(eval 1)", "!addcom -ul=owner !boss x", "!addcom !a", "!addcom !a/b c"]) await mod(t); expect(await db.command.count()).toBe(1); await mod("!delcom wave"); expect(await db.command.count()).toBe(0);
    await say("!addcom -ul=owner !boss secret", { role: "owner", uid: "me" }); await mod("!editcom !boss mine"); await mod("!delcom !boss"); expect((await db.command.findFirst())!.reply).toBe("secret"); expect((await db.botLog.findMany({ where: { source: "audit" } })).length).toBe(5);
  });
  it("the owner can switch a default off, change who may use it, but never open !addcom to everyone", async () => {
    await saveSettings(A, { cmds: { ping: { on: false }, uptime: { role: "moderator" }, addcom: { role: "everyone" } } }); expect(await sent("!ping")).toBe(""); expect(await sent("!uptime")).toBe(""); expect(await sent("!uptime", { role: "moderator" })).not.toBe(""); await say("!addcom !a b"); expect(await db.command.count()).toBe(0);
    await db.command.create({ data: { ws: A, name: "hello", reply: "mine" } }); await db.command.create({ data: { ws: A, name: "clip30", reply: "not me" } }); expect(await sent("!hello")).toBe("mine"); expect(await sent("!clip30", { role: "owner" })).toBe(""); expect(await db.clipRequest.count()).toBe(1);
  });
  it("random answers, counting, lurking, quotes, the game", async () => {
    await db.command.create({ data: { ws: A, name: "r", reply: "one\ntwo\n", random: true, cooldown: 0, userCooldown: 0 } }); const got = new Set<string>(); for (let i = 0; i < 30; i++) got.add(await sent("!r")); expect([...got].sort()).toEqual(["one", "two"]); await say("!ping"); await say("!ping", { uid: "u2" }); expect(await db.builtinUse.findFirst({ where: { name: "ping" } })).toMatchObject({ uses: 1 });
    expect(await sent("!unlurk")).toBe(""); expect(await sent("!lurk")).toContain("Ann"); expect(await sent("!unlurk")).toContain("Welcome back Ann"); await mod("!addquote GG veere"); expect(await sent("!quote 1")).toBe("#1: GG veere"); await mod("!game GTA VI"); expect(await sent("!game")).toBe("Now playing: GTA VI"); expect(await sent("!game hacked", { uid: "u8" })).toBe("");
  });
  it("songs: a list with limits, skipped by moderators, playing only while the player is open", async () => {
    await saveSettings(A, { songs: { on: true, perUser: 1 } }); expect(await sent("!sr bad")).toContain("send a YouTube link"); expect(await sent("!sr aaa", { uid: "u2" })).toContain("Number 1"); expect(await sent("!sr bbb", { uid: "u2", role: "everyone" })).toBe(""); expect(await sent("!song")).toBe("Nothing is playing."); expect(await sent("!sr aaa", { uid: "u3" })).toContain("on the list already");
    await put(`songs:${A}`, 1, 60); expect(await sent("!sr ccc", { uid: "u4" })).toContain("Number 2"); expect((await db.song.findFirst({ where: { video: "aaa" } }))!.status).toBe("playing"); await say("!skipsong", { uid: "u5" }); expect((await db.song.findFirst({ where: { video: "aaa" } }))!.status).toBe("playing"); await mod("!skipsong"); expect((await db.song.findMany({ orderBy: { video: "asc" } })).map(x => x.status)).toEqual(["skipped", "playing"]);
  });
});
describe("people", () => {
  it("watch time is only time spent in chat", async () => { await say("a"); await db.$executeRaw`UPDATE "Viewer" SET "lastAt" = now() - interval '5 minutes'`; await say("b"); await db.$executeRaw`UPDATE "Viewer" SET "lastAt" = now() - interval '3 hours'`; await say("c"); const v = (await db.viewer.findFirst())!; expect(v.activeSec).toBeGreaterThanOrEqual(299); expect(v.activeSec).toBeLessThan(310); expect(v.messages).toBe(3); });
  it("welcomes someone new once, never the team, and not a whole crowd", async () => { await saveSettings(A, { welcome: { on: true, text: "Welcome {user}", perMin: 2 } }); await say("hi"); await say("hi again"); await mod("yo"); await say("x", { uid: "b" }); await say("x", { uid: "c" }); expect(said).toEqual(["Welcome Ann", "Welcome Ann"]); });
  it("regulars may post links, blocked people are not heard", async () => {
    await saveSettings(A, { mod: { on: true, linksDo: "delete" } }); await say("evil.com"); expect(did).toHaveLength(1); await mod("!permit @ann"); expect(said.at(-1)).toContain("know that person yet"); await say("hi"); await mod("!permit @ann"); await say("evil.com/2"); expect(did).toHaveLength(1);
    await redis.flushdb(); await mod("!regular add @Ann"); await say("evil.com/3"); expect(did).toHaveLength(1); await db.regular.updateMany({ data: { blocked: true } }); await redis.flushdb(); said.length = 0; await say("!hello"); expect(said).toEqual([]);
  });
});
it("chat stays in order, and what is removed is never shown", async () => {
  await saveSettings(A, { mod: { on: true, words: ["bad"], linksDo: "delete" }, songs: { on: true } }); const heard: any[] = [], off = await listen(`live:${A}`, m => heard.push(JSON.parse(m))); await Promise.all(Array.from({ length: 30 }, (_, i) => say(i % 10 === 5 ? "bad" : `m${i}`, { uid: `o${i}`, id: `o${i}` }))); await until(() => heard.filter(h => h.type === "mod").length === 3); off();
  expect(heard.filter(h => h.type === "chat").map(h => h.id)).toEqual(Array.from({ length: 30 }, (_, i) => `o${i}`).filter((_, i) => i % 10 !== 5)); expect(await db.chatLog.count({ where: { gone: "delete" } })).toBe(3);
  await say("!sr https://youtu.be/dQw4w9WgXcQ"); expect(said.at(-1)).toContain("Number 1"); did.length = 0; await say("!sr https://evil.com/x"); await say("!sr https://youtu.be/dQw4w9WgXcQ evil.com"); expect(did).toHaveLength(2);
});
describe("review and rehearsal", () => {
  const box = (x: object) => saveSettings(A, { mod: { on: true, ...x } });
  it("a rehearsal does nothing and says what it would do", async () => { await box({ dryRun: true, words: ["bad"], wordsDo: "ban" }); await say("bad"); expect(did).toEqual([]); expect(await db.modLog.findFirst()).toMatchObject({ action: "would ban" }); expect(await db.chatLog.findFirst()).toMatchObject({ gone: "" }); });
  it("a doubt waits for a person, who decides once; a ban can be undone", async () => {
    await box({}); await say("kys", { id: "bad1" }); expect(did).toEqual([]); const q = (await api("GET", "/v1/modlog?state=waiting")).d; expect(q).toMatchObject([{ rule: "harassment", msg: "bad1", text: "kys" }]); expect((await api("POST", `/v1/modlog/${q[0].id}/review`, { do: "ban" })).code).toBe(409); await onAir();
    expect((await api("POST", `/v1/modlog/${q[0].id}/review`, { do: "ban" }, { id: B, name: "Bob" })).code).toBe(404); expect((await api("POST", `/v1/modlog/${q[0].id}/review`, { do: "ban" })).code).toBe(200); expect((await api("POST", `/v1/modlog/${q[0].id}/review`, { do: "ban" })).code).toBe(404); const j = await out(); expect(j.map(x => x.do)).toEqual(expect.arrayContaining(["remove", "ban"]));
    const hub = new Hub(); hub.links.set(A, { link: { ...port, live, start() {}, stop: async () => {}, isMod() {} } as Link, stamp: "", channel: "" }); for (const x of j) await hub.out(x); expect(did.sort()).toEqual(["ban u1", "remove bad1"]); const done = (await api("GET", "/v1/modlog")).d.find((x: any) => x.action === "ban"); expect(done.ref).toBe("ref2"); expect((await api("POST", `/v1/modlog/${done.id}/undo`)).code).toBe(200); expect((await api("POST", `/v1/modlog/${done.id}/undo`)).code).toBe(404); for (const x of (await out()).filter(x => x.do === "unban")) await hub.out(x); expect(did).toContain("unban ref2");
  });
  it("what can't be done is said, not claimed", async () => { await box({ words: ["bad"], wordsDo: "ban" }); const was = port.remove; port.remove = async () => { throw new Error("SULUBOT isn't a moderator in this chat yet."); }; await say("bad"); port.remove = was; expect(await db.modLog.findFirst()).toMatchObject({ action: "ban failed" }); expect(await db.botLog.findFirst()).toMatchObject({ level: "warn" }); });
});
describe("connecting", () => {
  it("two channels, join, a real check, moderator, leave; and the keys are never shown", async () => {
    const g = await pretend(), hub = new Hub(); try {
      expect((await api("POST", "/v1/join")).code).toBe(409); expect((await api("POST", "/v1/connect/youtube/start", { clientId: "nonsense-id", clientSecret: "x" })).code).toBe(400);
      g.signedIn = "UCme"; g.waitFor = 1; const c = await api("POST", "/v1/connect/youtube/start", { clientId: CID, clientSecret: "GOCSPX-verysecret" }); expect(c.d).toMatchObject({ code: "ABCD-EFGH" }); expect((await api("POST", "/v1/connect/youtube/check")).d).toEqual({ waiting: true }); expect((await api("POST", "/v1/connect/youtube/check")).d).toEqual({ ok: true, name: "JIA PLAYS" });
      expect((await api("POST", "/v1/join")).d.detail).toContain("SULUBOT channel first"); expect((await api("POST", "/v1/connect/bot/start", {})).code).toBe(200); expect((await api("POST", "/v1/connect/bot/check")).d).toEqual({ same: true, name: "JIA PLAYS" }); expect(g.seen.some(x => x.path === "/revoke")).toBe(false); await api("PUT", "/v1/settings", { bot: { speakAs: "me" } }); expect((await api("POST", "/v1/join")).code).toBe(200); await api("POST", "/v1/leave");               // the same channel twice
      g.signedIn = "UCbot"; await api("POST", "/v1/connect/bot/start", {}); expect((await api("POST", "/v1/connect/bot/check")).d.name).toBe("SULUBOT"); expect((await api("GET", "/v1/settings")).d.bot.speakAs).toBe("bot"); await hub.sync(); expect(hub.links.size).toBe(0);                                                                                 // connected isn't joined
      expect((await api("POST", "/v1/join")).code).toBe(200); await hub.sync(); await until(async () => (await api("GET", "/v1/connections")).d.live?.mod === false); expect((await api("GET", "/v1/overview")).d).toMatchObject({ joined: true, me: { label: "JIA PLAYS", status: "on" }, bot: { label: "SULUBOT" }, live: { title: "Ranked night" } });
      const t = (await api("POST", "/v1/connections/test")).d; expect(t.map((x: any) => x.ok)).toEqual([true, true, true, false, true]); expect(g.sent).toEqual([]); expect((await api("POST", "/v1/moderator")).code).toBe(200); expect(g.mods).toEqual(["UCbot"]); await hub.sync(A); await until(async () => (await api("GET", "/v1/connections")).d.live?.mod === true);
      await hub.out({ do: "send", ws: A, text: "hi" }); expect(g.sent).toEqual([{ by: "UCbot", text: "hi" }]); g.chat.push(g.item("z1", "!uptime")); await until(() => g.sent.some(x => x.text.startsWith("Live for 1h")), 15000);
      const all = JSON.stringify([(await api("GET", "/v1/connections")).d, (await api("GET", "/v1/overview")).d, await db.botLog.findMany().then(r => r.map(x => x.text))]); expect(all).not.toMatch(/GOCSPX|-acc|ref-secret|v1\./); expect(JSON.stringify(await db.connection.findMany())).not.toMatch(/GOCSPX|-acc|ref-secret/);
      await api("POST", "/v1/leave"); await hub.sync(A); expect(hub.links.size).toBe(0); expect((await api("GET", "/v1/overview")).d).toMatchObject({ joined: false, live: null }); await api("DELETE", "/v1/connections/bot"); expect(g.seen.at(-1)!.path).toBe("/revoke"); expect(await db.connection.count()).toBe(1);
    } finally { await hub.stop(); await g.close(); }
  }, 30000);
  it("another account uses the owner's Google project without seeing it, for its own channel only", async () => {
    const bob = { id: B, name: "Bob", admin: false, owner: A }, g = await pretend(); try {
      expect((await api("GET", "/v1/me", undefined, bob)).d).toMatchObject({ shared: false, own: false }); expect((await api("POST", "/v1/connect/youtube/start", {}, bob)).code).toBe(400);                          // the owner hasn't done it yet
      g.signedIn = "UCme"; await api("POST", "/v1/connect/youtube/start", { clientId: CID, clientSecret: "GOCSPX-verysecret" }); expect((await api("POST", "/v1/connect/youtube/check")).d.ok).toBe(true); expect((await api("GET", "/v1/me")).d).toMatchObject({ shared: false, own: true });
      const me = (await api("GET", "/v1/me", undefined, bob)).d; expect(me).toMatchObject({ shared: true, own: false }); expect((await api("GET", "/v1/me", undefined, { id: B, name: "Bob", admin: false })).d.shared).toBe(false);
      g.signedIn = "UCbot"; const c = await api("POST", "/v1/connect/youtube/start", {}, bob); expect(c.code).toBe(200); const done = (await api("POST", "/v1/connect/youtube/check", undefined, bob)).d; expect(done.ok).toBe(true); expect(JSON.stringify([me, c.d, done, (await api("GET", "/v1/connections", undefined, bob)).d])).not.toMatch(/GOCSPX|apps\.googleusercontent/);
      expect((await db.connection.findMany({ orderBy: { ws: "asc" } })).map(x => [x.ws, (x.meta as any).id])).toEqual([[A, "UCme"], [B, "UCbot"]]); expect((await api("GET", "/v1/me", undefined, bob)).d.own).toBe(true);
      await api("PUT", `/v1/members/${B}`, { role: "administrator" }); expect((await api("GET", `/v1/me?ws=${A}`, undefined, bob)).d).toMatchObject({ shared: false, role: "administrator" }); expect((await api("POST", `/v1/connect/youtube/start?ws=${A}`, {}, bob)).code).toBe(403);                        // a helper still can't touch the owner's sign-in
    } finally { await g.close(); }
  }, 30000);
  it("what was saved for Discord and Twitch stays, unused, until the owner deletes it", async () => {
    for (const ws of [A, B]) for (const platform of ["discord", "twitch"]) await db.connection.create({ data: { ws, platform, label: platform, secret: "locked" } }); await db.$executeRaw`INSERT INTO "Ticket" (id, ws, guild, channel, "userId", name) VALUES ('t1', ${A}, '1', '2', '3', 'x')`;
    const hub = new Hub(); await hub.sync(); expect(hub.links.size).toBe(0); expect(JSON.stringify((await api("GET", "/v1/connections")).d)).not.toMatch(/discord|twitch/); expect((await api("GET", "/v1/leftovers")).d).toMatchObject({ rows: 1, connections: [{}, {}] }); expect((await api("POST", "/v1/leftovers/delete", {})).code).toBe(400); expect(await db.connection.count()).toBe(4);
    expect((await api("POST", "/v1/leftovers/delete", { sure: true })).code).toBe(200); expect((await db.connection.findMany()).every(c => c.ws === B)).toBe(true); expect((await api("GET", "/v1/leftovers")).d.rows).toBe(0);
  });
});
it("commands go out to a file and come back", async () => {
  await api("POST", "/v1/commands", { name: "a", reply: "b", role: "moderator" }); await api("POST", "/v1/timers", { name: "t", messages: ["x"] }); const x = (await api("GET", "/v1/export")).d; expect(x.commands[0]).not.toHaveProperty("ws"); const again = await api("POST", "/v1/import", x); expect(again.d).toMatchObject({ added: 0, skipped: [expect.stringContaining("there already"), expect.stringContaining("there already")] });
  const bob = { id: B, name: "Bob" }; expect((await api("POST", "/v1/import", { ...x, commands: [...x.commands, { name: "!so", message: "Go see $(touser)", coolDown: 5, userLevel: "moderator" }, { name: "!bad", message: "$(eval x)" }] }, bob)).d).toMatchObject({ added: 3, skipped: [expect.stringContaining("bad")] }); expect(await db.command.findFirst({ where: { ws: B, name: "so" } })).toMatchObject({ reply: "Go see {touser}" });
  await say("hello there"); expect((await api("GET", "/v1/chatlog?find=there")).d).toMatchObject([{ name: "Ann", text: "hello there" }]); expect((await api("GET", "/v1/chatlog", undefined, bob)).d).toEqual([]); expect((await api("GET", "/v1/defaults")).d.find((d: any) => d.name === "pc")).toMatchObject({ works: false, missing: "Write the answer first." }); expect((await api("GET", "/v1/analytics")).code).toBe(200);
});
describe("the API", () => {
  it("answers nobody without SuluClip's signature", async () => {
    expect((await app.inject({ url: "/v1/me" })).statusCode).toBe(401); expect((await app.inject({ url: "/v1/me", headers: { "x-sb-who": '{"id":"u_aaa"}' } })).statusCode).toBe(401);
    const h = sign("GET", "/v1/me", "", JSON.stringify({ id: A })); expect((await app.inject({ url: "/v1/me", headers: h })).statusCode).toBe(200); expect((await app.inject({ url: "/v1/me", headers: h })).statusCode).toBe(401);           // sent twice
    expect((await app.inject({ url: "/healthz" })).json()).toMatchObject({ ok: true, bot: false });
  });
  it("keeps workspaces apart, and gives only the permissions of the role", async () => {
    const bob = { id: B, name: "Bob", admin: false }; const c = await api("POST", "/v1/commands", { name: "Hello", reply: "hi" }); expect(c.code).toBe(200); expect(c.d.name).toBe("hello"); expect((await api("POST", "/v1/commands", { name: "hello", reply: "x" })).code).toBe(409);
    expect((await api("GET", "/v1/commands", undefined, bob)).d).toEqual([]); expect((await api("GET", `/v1/commands?ws=${A}`, undefined, bob)).code).toBe(404); expect((await api("PUT", `/v1/commands/${c.d.id}`, { name: "hello", reply: "hacked" }, bob)).code).toBe(404); await api("DELETE", `/v1/commands/${c.d.id}`, undefined, bob); expect(await db.command.count()).toBe(1);
    expect((await api("PUT", `/v1/members/${B}`, { role: "moderator" })).code).toBe(200); expect((await api("GET", `/v1/commands?ws=${A}`, undefined, bob)).d).toHaveLength(1); expect((await api("POST", `/v1/commands?ws=${A}`, { name: "z", reply: "z" }, bob)).code).toBe(403);
    expect((await api("POST", `/v1/clips?ws=${A}`, { seconds: 30 }, bob)).code).toBe(200); for (const [m, u, b] of [["PUT", `/v1/members/${B}`, { role: "administrator" }], ["POST", "/v1/connect/bot/start", { clientId: CID, clientSecret: "x" }], ["POST", "/v1/leave", {}], ["POST", "/v1/leftovers/delete", { sure: true }], ["POST", "/v1/obs/stream", { do: "stop", sure: true }], ["GET", "/v1/logs", undefined], ["PUT", "/v1/settings", { ai: { perDay: 5000 } }]] as const) expect((await api(m, `${u}?ws=${A}`, b, bob)).code, u).toBe(403);
  });
  it("refuses settings and automations that make no sense", async () => { expect((await api("PUT", "/v1/settings", { ai: { perDay: 1e9 } })).code).toBe(400); expect((await api("PUT", "/v1/settings", { prefix: "/" })).code).toBe(400); expect((await api("POST", "/v1/automations", { name: "x", trigger: { type: "event", match: "member" }, actions: [{ type: "shell", run: "ls" }] })).code).toBe(400); expect((await api("PUT", "/v1/settings", { points: { perMessage: 7 } })).d.points).toMatchObject({ perMessage: 7, on: true }); });
  it("overlay links show only their kind, and stop when switched off", async () => {
    const o = (await api("POST", "/v1/overlays", { name: "Chat", kind: "chat" })).d; expect(JSON.stringify((await api("GET", "/v1/overlays")).d)).not.toContain(o.token); await app.listen({ port: 18790, host: "127.0.0.1" }); const got: any[] = []; let ended = false;
    const open = (token: string, path = "/overlay/live") => fetch(`http://127.0.0.1:18790${path}`, { headers: { ...sign("GET", path), "x-sb-token": token } }); expect((await open("wrong")).status).toBe(404); expect((await open(o.token, "/bridge/live")).status).toBe(404);
    const r = await open(o.token); void (async () => { for await (const c of r.body as unknown as AsyncIterable<Uint8Array>) for (const l of Buffer.from(c).toString().split("\n")) if (l.startsWith("data: ")) got.push(JSON.parse(l.slice(6))); ended = true; })(); await until(() => got.length); await new Promise(x => setTimeout(x, 150));
    await say("hello there"); await api("POST", "/v1/overlays/test"); await until(() => got.some(g => g.type === "chat")); expect(got.map(g => g.type)).toEqual(["hello", "chat"]); expect(got[1]).not.toHaveProperty("uid"); await api("DELETE", `/v1/overlays/${o.id}`); await until(() => ended); expect((await open(o.token)).status).toBe(404);
  });
  it("draining queues leaves nothing broken", async () => { for (const q of [OUT, WORK]) { const x = new Queue(q, { connection: connection() }); expect(await x.getFailedCount()).toBe(0); await x.close(); } });
});
