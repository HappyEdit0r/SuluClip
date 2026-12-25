import "./env.js";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { WebSocketServer, type WebSocket } from "ws";
import { redis } from "../src/core/bus.js";
import type { ChatMessage } from "../src/core/types.js";
import { db } from "../src/db/client.js";
import { Discord } from "../src/platforms/discord.js";
import { until } from "./fake.js";

// A pretend Discord: its web address and its live connection, enough for the real discord.js to believe it.
const G = "100", OWNER = "1", ANN = "2", BOB = "3", BOT = "9", GAMER = "201", STAFF = "202", BOTROLE = "203", CHAT = "301", NEWS = "302", ELSEWHERE = "399";
const user = (id: string, username: string, bot = false) => ({ id, username, discriminator: "0", global_name: null, avatar: null, bot });
const member = (id: string, name: string, roles: string[] = [], bot = false) => ({ user: user(id, name, bot), roles, joined_at: "2026-01-01T00:00:00.000Z", deaf: false, mute: false, flags: 0, nick: null });
const role = (id: string, name: string, position: number, permissions = "0") => ({ id, name, position, permissions, color: 0, colors: { primary_color: 0 }, hoist: false, managed: false, mentionable: false, flags: 0 });
const room = (id: string, name: string, guild_id = G) => ({ id, name, type: 0, guild_id, position: 0, permission_overwrites: [] as unknown[], parent_id: null });
const members = [member(OWNER, "Jia"), member(ANN, "Ann"), member(BOB, "Bob", [STAFF]), member(BOT, "SuluBot", [BOTROLE], true)];
const roles = [role(G, "@everyone", 0, "3072"), role(GAMER, "Gamer", 1), role(STAFF, "Staff", 2, "8192"), role(BOTROLE, "SuluBot", 5, "8")];
const guild = { id: G, name: "Jia Plays", owner_id: OWNER, roles, members, channels: [room(CHAT, "chat"), room(NEWS, "news")], emojis: [], stickers: [], features: [], threads: [], presences: [], voice_states: [], stage_instances: [], guild_scheduled_events: [], soundboard_sounds: [], member_count: 4, premium_tier: 0, premium_subscription_count: 0, system_channel_flags: 0, verification_level: 0, mfa_level: 0, nsfw_level: 0, default_message_notifications: 0, explicit_content_filter: 0, preferred_locale: "en-US", afk_timeout: 0 };

type Call = { did: string; body: any };
let web: Server, live: WebSocketServer, sock: WebSocket | null = null, calls: Call[] = [], n = 1000, seq = 1, heard: ChatMessage[] = [], states: string[] = [], bot: Discord;
const read = async (q: IncomingMessage) => { let s = ""; for await (const x of q) s += x; try { return JSON.parse(s); } catch { return s; } };
const push = (t: string, d: unknown) => sock!.send(JSON.stringify({ op: 0, t, s: ++seq, d }));
const did = (x: string) => calls.filter(c => c.did === x);
const say = (id: string, m: ReturnType<typeof member>, content: string, more = {}) => push("MESSAGE_CREATE", { id, channel_id: CHAT, guild_id: G, author: m.user, member: { ...m, user: undefined }, content, timestamp: "2026-12-25T00:00:00.000Z", edited_timestamp: null, tts: false, mention_everyone: false, mentions: [], mention_roles: [], attachments: [], embeds: [], pinned: false, type: 0, ...more });
const press = (custom_id: string, m: ReturnType<typeof member>, channel = CHAT) => push("INTERACTION_CREATE", { id: String(++n), application_id: BOT, type: 3, token: "tok" + n, version: 1, guild_id: G, channel_id: channel, channel: room(channel, "x"), member: { ...m, permissions: "0" }, locale: "en-US", guild_locale: "en-US", app_permissions: "8", entitlements: [], authorizing_integration_owners: {}, context: 0, attachment_size_limit: 1000, data: { custom_id, component_type: 2 }, message: { id: "5000", channel_id: channel, author: user(BOT, "SuluBot", true), content: "", timestamp: "2026-12-25T00:00:00.000Z", edited_timestamp: null, tts: false, mention_everyone: false, mentions: [], mention_roles: [], attachments: [], embeds: [], pinned: false, type: 0, components: [] } });
const told = () => did("PATCH /webhooks/9/@original").map(c => c.body.content as string);

beforeAll(async () => {
  web = createServer(async (q, r) => {
    const path = decodeURIComponent(q.url!).replace(/^\/api\/v10/, "").split("?")[0]!, body = await read(q), name = `${q.method} ${path.replace(/^\/webhooks\/9\/tok\d+\/messages/, "/webhooks/9")}`;
    const send = (d: unknown, code = 200) => { if (code === 204) { r.writeHead(204); return r.end(); } r.writeHead(code, { "Content-Type": "application/json" }); r.end(JSON.stringify(d)); };
    calls.push({ did: name, body });
    if (q.headers.authorization !== "Bot good.token.here" && !path.startsWith("/interactions") && !path.startsWith("/webhooks")) return send({ message: "401: Unauthorized", code: 0 }, 401);
    if (path === "/gateway/bot") return send({ url: `ws://127.0.0.1:${(live.address() as AddressInfo).port}`, shards: 1, session_start_limit: { total: 1000, remaining: 999, reset_after: 1000, max_concurrency: 1 } });
    const msg = { id: String(++n), channel_id: CHAT, author: user(BOT, "SuluBot", true), content: body?.content ?? "", timestamp: "2026-12-25T00:00:00.000Z", edited_timestamp: null, tts: false, mention_everyone: false, mentions: [], mention_roles: [], attachments: [], embeds: [], components: [], pinned: false, type: 0 };
    if (q.method === "POST" && /^\/channels\/\d+\/messages$/.test(path)) return send(msg);
    if (path.endsWith("/@original")) return send(msg);
    if (path === `/channels/${ELSEWHERE}`) return send(room(ELSEWHERE, "other", "777"));
    if (q.method === "GET" && /^\/channels\/\d+$/.test(path)) return send({ message: "Unknown Channel", code: 10003 }, 404);
    if (q.method === "POST" && path === `/guilds/${G}/channels`) return send({ ...room("310", body.name), permission_overwrites: body.permission_overwrites });
    if (q.method === "GET" && path === `/guilds/${G}/members/${ANN}`) return send(members[1]);
    if (q.method === "PATCH" && path === `/guilds/${G}/members/${ANN}`) return send(members[1]);
    if (/roles\/\d+$|\/callback$|\/bans\/|\/messages\/|\/permissions\//.test(path)) return send(null, 204);
    send({ message: "not in this pretend Discord: " + name, code: 0 }, 404);
  });
  live = new WebSocketServer({ port: 0, host: "127.0.0.1" });
  live.on("connection", w => { w.send(JSON.stringify({ op: 10, d: { heartbeat_interval: 40000 } })); w.on("message", raw => { const m = JSON.parse(String(raw)); if (m.op === 1) return w.send(JSON.stringify({ op: 11 })); if (m.op !== 2) return; sock = w;
    push("READY", { v: 10, user: user(BOT, "SuluBot", true), guilds: [{ id: G, unavailable: true }], session_id: "s", resume_gateway_url: `ws://127.0.0.1:${(live.address() as AddressInfo).port}`, application: { id: BOT, flags: 0 } }); push("GUILD_CREATE", guild); }); });
  await new Promise<void>(ok => web.listen(0, "127.0.0.1", ok));
});
const make = (token: string) => new Discord("w1", token, { guild: G, chat: CHAT, notify: NEWS, staff: STAFF }, { message: (m: ChatMessage) => { heard.push(m); }, event: () => {}, status: (s: string, note?: string) => { states.push(note ? `${s}: ${note}` : s); } } as never, `http://127.0.0.1:${(web.address() as AddressInfo).port}/api`);
beforeEach(async () => { await bot?.stop(); await redis.flushdb(); await db.ticket.deleteMany(); await db.roleMenu.deleteMany(); calls = []; heard = []; states = []; bot = make("good.token.here"); });
afterAll(async () => { await bot?.stop(); live.clients.forEach(c => c.terminate()); live.close(); web.close(); });
const start = async () => { await bot.start(); await until(() => states.includes("on: Jia Plays")); };

test("says plainly that a token is wrong", async () => { await bot.stop(); bot = make("bad.token.here"); await bot.start(); expect(states.at(-1)).toBe("error: That bot token isn't valid."); });

test("hears people with their roles, never bots, and answers without waking @everyone", async () => {
  await start();
  say("1", members[0]!, "!clip"); say("2", members[1]!, "hello"); say("3", members[2]!, "!mark"); say("4", members[3]!, "loop"); say("5", members[1]!, "hook", { webhook_id: "77" });
  await until(() => heard.length >= 3); await new Promise(r => setTimeout(r, 100));
  expect(heard.map(m => [m.name, m.role, m.text])).toEqual([["Jia", "owner", "!clip"], ["Ann", "everyone", "hello"], ["Bob", "moderator", "!mark"]]);
  await bot.send("hi @everyone");
  expect(did(`POST /channels/${CHAT}/messages`)[0]!.body).toMatchObject({ content: "hi @everyone", allowed_mentions: { parse: [] } });
  await bot.send("", { channel: "notify", card: { title: "New clip", text: "Big win", url: "https://x.test/a", fields: [{ name: "Score", value: "88" }] } as never });
  expect(did(`POST /channels/${NEWS}/messages`)[0]!.body.embeds[0]).toMatchObject({ title: "New clip", url: "https://x.test/a", fields: [{ name: "Score", value: "88", inline: true }] });
  await expect(bot.send("x", { channel: ELSEWHERE })).rejects.toThrow("wasn't found");
  expect(did(`POST /channels/${ELSEWHERE}/messages`)).toEqual([]);
});

test("deletes, times out and bans", async () => {
  await start(); await bot.remove({ id: "55", channel: CHAT }); await bot.timeout(ANN, 60, "links"); await bot.ban(ANN, "spam");
  expect(did(`DELETE /channels/${CHAT}/messages/55`)).toHaveLength(1); expect(did(`PUT /guilds/${G}/bans/${ANN}`)).toHaveLength(1);
  const until_ = Date.parse(did(`PATCH /guilds/${G}/members/${ANN}`)[0]!.body.communication_disabled_until) - Date.now(); expect(until_).toBeGreaterThan(50000); expect(until_).toBeLessThan(61000);
});

test("gives out only harmless roles", async () => {
  await start(); const row = (id: string, roles: object[]) => db.roleMenu.create({ data: { id, ws: "w1", title: "Pick", channelId: CHAT, roles: roles as never } });
  await row("m1", [{ id: GAMER, label: "Gamer" }]); await row("m2", [{ id: STAFF, label: "Staff" }]);
  await bot.menu("m1"); expect(did(`POST /channels/${CHAT}/messages`)[0]!.body.components[0].components[0]).toMatchObject({ custom_id: `sb:role:m1:${GAMER}`, label: "Gamer" });
  await expect(bot.menu("m2")).rejects.toThrow("can't be given out");
  press(`sb:role:m1:${GAMER}`, members[1]!); await until(() => told().length === 1); expect(told()[0]).toBe("You now have Gamer."); expect(did(`PUT /guilds/${G}/members/${ANN}/roles/${GAMER}`)).toHaveLength(1);
  press(`sb:role:m2:${STAFF}`, members[1]!); press(`sb:role:m1:${STAFF}`, members[1]!); await until(() => told().length === 3);
  expect(told().slice(1)).toEqual(["That role isn't offered any more.", "That role isn't offered any more."]); expect(did(`PUT /guilds/${G}/members/${ANN}/roles/${STAFF}`)).toEqual([]);
});

test("a ticket is private, one each, and only the right people close it", async () => {
  await start(); await bot.ticketPanel(CHAT); expect(did(`POST /channels/${CHAT}/messages`)[0]!.body.components[0].components[0].custom_id).toBe("sb:ticket");
  press("sb:ticket", members[1]!); await until(() => told().length === 1); expect(told()[0]).toBe("Your ticket: <#310>");
  const o = did(`POST /guilds/${G}/channels`)[0]!.body.permission_overwrites as { id: string; allow?: string; deny?: string }[];
  expect(o.find(x => x.id === G)!.deny).toBe("1024"); expect(o.map(x => x.id).sort()).toEqual([G, ANN, STAFF, BOT].sort());
  press("sb:ticket", members[1]!); await until(() => told().length === 2); expect(told()[1]).toContain("already have an open ticket");
  const eve = member("4", "Eve"); press("sb:close", eve, "310"); await until(() => told().length === 3); expect(told()[2]).toContain("Only the team"); expect((await db.ticket.findFirst())!.status).toBe("open");
  press("sb:close", members[2]!, "310"); await until(() => told().length === 4); expect((await db.ticket.findFirst())!.status).toBe("closed");
});
