import "./env.js";
import { Queue } from "bullmq";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApi } from "../src/core/api.js";
import { closeBus, connection, listen, OUT, outQueue, put, redis, WORK } from "../src/core/bus.js";
import { announce, approve, chase, clipDone, decline, makeClip } from "../src/core/clips.js";
import { env } from "../src/core/config.js";
import { seal, sign } from "../src/core/crypto.js";
import { Engine } from "../src/core/engine.js";
import { draw } from "../src/core/giveaways.js";
import { Hub } from "../src/core/hub.js";
import { clean, mayAsk, startJobs, timers } from "../src/core/jobs.js";
import { change } from "../src/core/points.js";
import { saveSettings } from "../src/core/settings.js";
import type { ChatMessage, OutJob, Port } from "../src/core/types.js";
import { db } from "../src/db/client.js";
import { migrate } from "../src/db/migrate.js";
import { fake, until } from "./fake.js";

const A = "u_aaa", B = "u_bbb"; let clip: Awaited<ReturnType<typeof fake>>, app: Awaited<ReturnType<typeof buildApi>>, recording = true, n = 0;
const said: string[] = [], did: string[] = [], port: Port = { send: async t => { said.push(t); }, remove: async m => { did.push(`remove ${m.id}`); }, timeout: async (u, s) => { did.push(`timeout ${u} ${s}`); }, ban: async u => { did.push(`ban ${u}`); } };
const engine = new Engine(() => port);
const say = (text: string, x: Partial<ChatMessage> = {}) => engine.message({ ws: A, platform: "twitch", id: `m${++n}`, channel: "c", uid: "u1", name: "Ann", text, role: "everyone", at: Date.now(), ...x });
const out = async () => (await outQueue().getJobs(["waiting", "delayed", "completed"])).map(j => j.data as OutJob);
const api = async (method: "GET" | "POST" | "PUT" | "DELETE", url: string, body?: unknown, who: object = { id: A, name: "Boss", admin: true }) => { const p = body === undefined ? "" : JSON.stringify(body); const r = await app.inject({ method, url, payload: p || undefined, headers: { ...sign(method, url, p, JSON.stringify(who)), ...(p ? { "content-type": "application/json" } : {}) } }); return { code: r.statusCode, d: r.body ? r.json() : null }; };

beforeAll(async () => {
  const c = new pg.Client({ connectionString: env.databaseUrl }); await c.connect(); await c.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public"); await c.end();
  expect(await migrate()).toEqual(["0001_init"]); expect(await migrate()).toEqual([]);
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
beforeEach(async () => { await redis.flushdb(); said.length = did.length = 0; clip.seen.length = 0; recording = true; for (const t of ["Workspace", "Member", "Connection", "Command", "Timer", "Viewer", "Giveaway", "Entry", "ClipRequest", "Highlight", "Overlay", "Automation", "AiUse", "DayStat", "StreamEvent", "ModLog"]) await db.$executeRawUnsafe(`TRUNCATE "${t}"`); const { forgetSettings } = await import("../src/core/settings.js"); forgetSettings(); });
afterAll(async () => { await app.close(); await clip.close(); await closeBus(); await db.$disconnect(); });

describe("commands and points", () => {
  it("answers its own commands with roles, cooldowns and other names", async () => {
    await db.command.create({ data: { ws: A, name: "hello", aliases: ["hi"], reply: "Sat Sri Akal {user}! #{count}", userCooldown: 0, cooldown: 60 } }); await db.command.create({ data: { ws: A, name: "secret", reply: "x", role: "moderator" } });
    await say("!hello"); await say("!hi"); await say("!secret"); await say("!nothere"); expect(said).toEqual(["Sat Sri Akal Ann! #1"]);
    await say("!hi", { role: "moderator" }); expect(said.at(-1)).toBe("Sat Sri Akal Ann! #2");
    await say("!hello", { ws: B }); expect(said).toHaveLength(2);                                          // another workspace has no such command
  });
  it("hears a message once and never a bot", async () => { await db.command.create({ data: { ws: A, name: "x", reply: "y", cooldown: 0, userCooldown: 0 } }); await say("!x", { id: "same" }); await say("!x", { id: "same" }); await say("!x", { bot: true }); expect(said).toHaveLength(1); });
  it("a viewer's words can't become a platform command or a new command", async () => { await db.command.create({ data: { ws: A, name: "echo", reply: "{args}", cooldown: 0, userCooldown: 0 } }); await say("!echo /ban streamer"); await say("!echo {points} {random:a|b}"); expect(said).toEqual(["ban streamer", "{points} {random:a|b}"]); });
  it("points can't go below zero, even all at once", async () => {
    await change(A, "twitch", "u1", "Ann", 100, "start"); const r = await Promise.all(Array.from({ length: 10 }, () => change(A, "twitch", "u1", "Ann", -30, "spend"))); expect(r.filter(Boolean)).toHaveLength(3);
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
    const g = await db.giveaway.create({ data: { ws: A, title: "Key", keyword: "!win", cost: 10 } }); await change(A, "twitch", "u1", "Ann", 25, "x"); await change(A, "twitch", "u2", "Bob", 25, "x");
    await Promise.all([say("!win"), say("!WIN "), say("!win")]); await say("!win", { uid: "u2", name: "Bob" }); await say("!win", { uid: "u3", name: "Poor" }); expect(await db.entry.count()).toBe(2); expect((await db.viewer.findFirst({ where: { uid: "u1" } }))!.points).toBeLessThanOrEqual(20); expect((await db.viewer.findFirst({ where: { uid: "u1" } }))!.points).toBeGreaterThanOrEqual(15);
    const w = [await draw(A, g.id), await draw(A, g.id)]; expect(new Set(w.map(x => x!.uid)).size).toBe(2); expect(await draw(A, g.id)).toBeNull(); expect(await draw(B, g.id)).toBeNull();
  });
});
describe("clips from chat", () => {
  const ask = async () => { await say("!clip30", { role: "moderator" }); return (await db.clipRequest.findFirst({ where: { ws: A } }))!; };
  it("only moderators, one at a time, and the request reaches SuluClip once", async () => {
    await say("!clip30"); expect(await db.clipRequest.count()).toBe(0); const r = await ask(); await say("!clip", { role: "moderator", uid: "u9" }); expect(await db.clipRequest.count()).toBe(1); expect(said.at(-1)).toContain("just made");
    await makeClip(A, r.id); await makeClip(A, r.id); const c = clip.seen.filter(s => s.path.endsWith("/clip")); expect(c).toHaveLength(1); expect(c[0]!.body).toMatchObject({ ws: A, seconds: 30, req: r.id }); expect(c[0]!.headers["x-sb-sign"]).toMatch(/^[0-9a-f]{64}$/);
  });
  it("says so when nothing is recorded, and asks OBS when it is connected", async () => {
    recording = false; const r = await ask(); await makeClip(A, r.id); expect((await db.clipRequest.findUnique({ where: { id: r.id } }))!).toMatchObject({ status: "failed" }); expect(JSON.stringify(await out())).toContain("Nothing is being recorded");
    await put(`bridge:${A}`, {}, 60); const heard: string[] = [], off = await listen(`live:${A}`, m => heard.push(m)); const r2 = await db.clipRequest.create({ data: { ws: A, platform: "twitch", uid: "u", name: "Mod", kind: "clip" } }); await makeClip(A, r2.id); await until(() => heard.some(h => h.includes("saveReplay"))); off(); expect((await db.clipRequest.findUnique({ where: { id: r2.id } }))!.status).toBe("obs");
  });
  const row = (req: string) => ({ job: "J1", clip: "clip001", title: "Big win", status: "done", score: 90, seconds: 30, at: 1, req, error: "" });
  it("waits for approval, then tells Discord once", async () => {
    await saveSettings(A, { announce: { on: true } }); const r = await ask(); await makeClip(A, r.id); await Promise.all([clipDone(A, row(r.id)), clipDone(A, row(r.id))]); expect(clip.seen.some(s => s.path.endsWith("/share"))).toBe(false);
    expect(await approve(B, r.id)).toBe(false); expect(await approve(A, r.id)).toBe(true); expect(await approve(A, r.id)).toBe(false); await Promise.all([announce(A, r.id), announce(A, r.id)]);
    const cards = (await out()).filter(j => j.do === "send" && j.card); expect(cards).toHaveLength(1); expect(cards[0]).toMatchObject({ channel: "clips", card: { title: "NEW CLIP READY", url: "https://x.test/pub/clip/J1-clip001" } });
    expect(await decline(A, r.id)).toBe(true); expect(clip.seen.at(-1)!.path).toMatch(/unshare$/);
  });
  it("stays quiet about clips nobody asked for in chat, unless wanted", async () => { await saveSettings(A, { announce: { on: true } }); await clipDone(A, row("")); expect(await db.clipRequest.count()).toBe(0); await saveSettings(A, { announce: { everyClip: true } }); await clipDone(A, row("")); await clipDone(A, row("")); expect(await db.clipRequest.count()).toBe(1); await chase(); });
});
describe("timers, AI and automations", () => {
  it("a timer waits for chat", async () => { await db.timer.create({ data: { ws: A, name: "t", messages: ["one", "two"], everyMin: 5, minLines: 2, lastAt: new Date(Date.now() - 6e5) } }); await timers(); expect(await out()).toHaveLength(0); await say("a"); await say("b"); await Promise.all([timers(), timers()]); expect(await out()).toMatchObject([{ text: "one", platforms: ["youtube", "twitch"] }]); });
  it("the AI's daily limit holds when many ask at once", async () => { expect((await Promise.all(Array.from({ length: 12 }, () => mayAsk(A, 5)))).filter(Boolean)).toHaveLength(5); expect(await mayAsk(B, 5)).toBe(true); });
  it("an automation runs on an event, told once", async () => {
    await db.automation.create({ data: { ws: A, name: "raid", trigger: { type: "event", match: "raid" }, conditions: { minAmount: 5 }, actions: [{ type: "chat", platforms: [], text: "Welcome {user} and {amount}!" }] } }); const e = { ws: A, platform: "twitch" as const, kind: "raid" as const, name: "Bob", amount: 9, text: "", dedupe: "r1", at: Date.now() };
    await engine.event(e); await engine.event(e); await until(async () => (await out()).length); await new Promise(r => setTimeout(r, 100)); expect((await out()).map(j => (j as { text: string }).text)).toEqual(["Welcome Bob and 9!"]);
  });
  it("the workers do it all together", async () => {
    await saveSettings(A, { ai: { on: true } }); const stop = await startJobs(), hub = new Hub(); hub.links.set(`${A}:twitch`, { link: { ...port, platform: "twitch", start: async () => {}, stop: async () => {} }, stamp: "x" }); vi_sync(hub); await hub.start();
    await say("!ai ki haal aa?"); await until(() => said.includes("@Ann GG veere!")); expect(clip.seen.find(s => s.path.endsWith("/ai"))!.body).toMatchObject({ text: "ki haal aa?", persona: "punjabi" });
    await say("!clip", { role: "moderator" }); await until(() => said.some(s => s.includes("clipping the last 30"))); await hub.stop(); await stop(); await clean();
  });
});
function vi_sync(h: Hub) { h.sync = async () => {}; }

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
    expect((await api("POST", `/v1/clips?ws=${A}`, { seconds: 30 }, bob)).code).toBe(200); for (const [m, u, b] of [["PUT", `/v1/members/${B}`, { role: "administrator" }], ["POST", "/v1/connect/twitch/start", { clientId: "abcdefghijkl" }], ["POST", "/v1/obs/stream", { do: "stop", sure: true }], ["GET", "/v1/logs", undefined], ["PUT", "/v1/settings", { ai: { perDay: 5000 } }]] as const) expect((await api(m, `${u}?ws=${A}`, b, bob)).code, u).toBe(403);
  });
  it("never shows a platform's keys", async () => { await db.connection.create({ data: { ws: A, platform: "twitch", label: "jia", secret: seal({ clientId: "cid", clientSecret: "shh-secret", access: "tok-access", refresh: "tok-ref", until: 0 }, `${A}:twitch`), meta: { id: "1", login: "jia" } } }); const all = JSON.stringify([(await api("GET", "/v1/connections")).d, (await api("GET", "/v1/overview")).d]); expect(all).toContain("jia"); expect(all).not.toMatch(/shh-secret|tok-|v1\./); });
  it("refuses settings and automations that make no sense", async () => { expect((await api("PUT", "/v1/settings", { ai: { perDay: 1e9 } })).code).toBe(400); expect((await api("PUT", "/v1/settings", { prefix: "/" })).code).toBe(400); expect((await api("POST", "/v1/automations", { name: "x", trigger: { type: "event", match: "raid" }, actions: [{ type: "shell", run: "ls" }] })).code).toBe(400); expect((await api("PUT", "/v1/settings", { points: { perMessage: 7 } })).d.points).toMatchObject({ perMessage: 7, on: true }); });
  it("overlay links show only their kind, and stop when switched off", async () => {
    const o = (await api("POST", "/v1/overlays", { name: "Chat", kind: "chat" })).d; expect(JSON.stringify((await api("GET", "/v1/overlays")).d)).not.toContain(o.token); await app.listen({ port: 18790, host: "127.0.0.1" }); const got: any[] = []; let ended = false;
    const open = (token: string, path = "/overlay/live") => fetch(`http://127.0.0.1:18790${path}`, { headers: { ...sign("GET", path), "x-sb-token": token } }); expect((await open("wrong")).status).toBe(404); expect((await open(o.token, "/bridge/live")).status).toBe(404);
    const r = await open(o.token); void (async () => { for await (const c of r.body as unknown as AsyncIterable<Uint8Array>) for (const l of Buffer.from(c).toString().split("\n")) if (l.startsWith("data: ")) got.push(JSON.parse(l.slice(6))); ended = true; })(); await until(() => got.length); await new Promise(x => setTimeout(x, 150));
    await say("hello there"); await api("POST", "/v1/overlays/test"); await until(() => got.some(g => g.type === "chat")); expect(got.map(g => g.type)).toEqual(["hello", "chat"]); expect(got[1]).not.toHaveProperty("uid"); await api("DELETE", `/v1/overlays/${o.id}`); await until(() => ended); expect((await open(o.token)).status).toBe(404);
  });
  it("draining queues leaves nothing broken", async () => { for (const q of [OUT, WORK]) { const x = new Queue(q, { connection: connection() }); expect(await x.getFailedCount()).toBe(0); await x.close(); } });
});
