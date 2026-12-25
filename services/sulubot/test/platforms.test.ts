import "./env.js";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocketServer, type WebSocket as WS } from "ws";
import type { ChatMessage, PlatformEvent } from "../src/core/types.js";
import type { Hooks } from "../src/platforms/base.js";
import { Keyring } from "../src/platforms/oauth.js";
import { Twitch } from "../src/platforms/twitch.js";
import { YouTube } from "../src/platforms/youtube.js";
import { fake, until } from "./fake.js";

const ends: (() => unknown)[] = []; afterEach(async () => { for (const f of ends.splice(0).reverse()) await f(); });
const hooks = () => { const m: ChatMessage[] = [], e: PlatformEvent[] = [], s: string[] = []; return { m, e, s, h: { message: x => m.push(x), event: x => e.push(x), status: (a, n) => s.push(`${a} ${n ?? ""}`.trim()), keep: async () => {} } as Hooks }; };
const keys = (p: "twitch" | "youtube") => new Keyring(p, { clientId: "client-id" }, { access: "acc", refresh: "ref", until: Date.now() + 9e6 }, async () => {});
const note = (type: string, event: object, id = Math.random().toString()) => JSON.stringify({ metadata: { message_type: "notification", message_id: id, subscription_type: type, message_timestamp: new Date().toISOString() }, payload: { event } });
const welcome = (id: string) => JSON.stringify({ metadata: { message_type: "session_welcome" }, payload: { session: { id, keepalive_timeout_seconds: 30 } } });

describe("Twitch", () => {
  it("subscribes, hears, answers, moderates, moves house, and knows itself", async () => {
    const api = await fake(18801, r => r.path === "/eventsub/subscriptions" ? r.body.type === "channel.cheer" ? { status: 403, body: { message: "no" } } : { status: 202, body: {} } : r.path === "/chat/messages" ? { body: { data: [{ message_id: "own1", is_sent: true }] } } : { status: 204 }); ends.push(api.close);
    const socks: WS[] = [], srv = new WebSocketServer({ port: 18802 }); srv.on("connection", (w, q) => { socks.push(w); w.send(welcome(q.url!.includes("two") ? "s2" : "s1")); }); ends.push(() => new Promise(r => srv.close(r)));
    const x = hooks(), t = new Twitch("w", keys("twitch"), { id: "99", login: "jia" }, x.h, "http://127.0.0.1:18801", "ws://127.0.0.1:18802/one"); await t.start(); ends.push(() => t.stop());
    await until(() => x.s.some(s => s.startsWith("on")));
    expect(x.s.at(-1)).toContain("channel.cheer"); expect(api.seen.filter(s => s.path === "/eventsub/subscriptions").every(s => s.body.transport.session_id === "s1")).toBe(true);
    expect(api.seen[0]!.headers.authorization).toBe("Bearer acc");
    const chat = (text: string, uid = "5", id = "m1") => note("channel.chat.message", { message_id: id, chatter_user_id: uid, chatter_user_name: "Ann", broadcaster_user_id: "99", message: { text }, badges: [{ set_id: "moderator" }] });
    socks[0]!.send(chat("!clip30")); await until(() => x.m.length === 1); expect(x.m[0]).toMatchObject({ text: "!clip30", role: "moderator", bot: false });
    await t.send("hello chat"); expect(api.seen.at(-1)!.body).toEqual({ broadcaster_id: "99", sender_id: "99", message: "hello chat" });
    socks[0]!.send(chat("hello chat", "99", "own1")); socks[0]!.send(chat("I typed this", "99", "m3")); await until(() => x.m.length === 3); expect(x.m.slice(1).map(m => m.bot)).toEqual([true, false]);
    await t.timeout("5", 60, "spam"); expect(api.seen.at(-1)).toMatchObject({ method: "POST", path: "/moderation/bans?broadcaster_id=99&moderator_id=99", body: { data: { user_id: "5", duration: 60 } } });
    await t.remove({ id: "m1" }); expect(api.seen.at(-1)).toMatchObject({ method: "DELETE" });
    const before = api.seen.length; socks[0]!.send(JSON.stringify({ metadata: { message_type: "session_reconnect" }, payload: { session: { reconnect_url: "ws://127.0.0.1:18802/two" } } })); await until(() => socks.length === 2); await until(() => socks[0]!.readyState === 3);
    socks[1]!.send(note("channel.raid", { from_broadcaster_user_name: "Bob", viewers: 12 })); await until(() => x.e.length === 1); expect(x.e[0]).toMatchObject({ kind: "raid", amount: 12 }); expect(api.seen.length).toBe(before);       // moving needs no new subscriptions
  });
});
describe("YouTube", () => {
  it("finds the stream, skips old messages, answers, counts units and stops at the end", async () => {
    let page = 0, live = true; const item = (id: string, text: string, a: object = {}) => ({ id, snippet: { type: "textMessageEvent", liveChatId: "LC", publishedAt: new Date().toISOString(), textMessageDetails: { messageText: text } }, authorDetails: { channelId: "U1", displayName: "@ann", ...a } });
    const api = await fake(18803, r => {
      if (r.path.startsWith("/liveBroadcasts")) return { body: { items: live ? [{ id: "V1", snippet: { title: "GTA", liveChatId: "LC" } }] : [] } };
      if (r.method === "POST") return { body: { id: "own" } };
      page++;
      if (page === 1) return { body: { nextPageToken: "p1", pollingIntervalMillis: 1, items: [item("old", "!clip"), { id: "s0", snippet: { type: "superChatEvent", superChatDetails: { amountMicros: "5000000" } }, authorDetails: {} }] } };
      if (page === 2) return { body: { nextPageToken: "p2", pollingIntervalMillis: 1, items: [item("n1", "!mark", { isChatModerator: true }), { id: "s1", snippet: { type: "superChatEvent", superChatDetails: { amountMicros: "2000000", amountDisplayString: "$2.00", userComment: "GG" } }, authorDetails: { displayName: "Bob" } }] } };
      if (page === 3) return { body: { nextPageToken: "p3", pollingIntervalMillis: 1, items: [item("own", "hi all", { channelId: "ME" })] } };
      live = false; return { status: 403, body: { error: { message: "ended", errors: [{ reason: "liveChatEnded" }] } } };
    }); ends.push(api.close);
    let used = 0; const x = hooks(), y = new YouTube("w", keys("youtube"), { id: "ME", name: "Jia" }, x.h, { max: 9000, used: async () => used, spend: async n => { used += n; } }, "http://127.0.0.1:18803", 0.02); await y.start(); ends.push(() => y.stop());
    await until(() => page >= 1); await y.send("hi all"); await until(() => x.e.some(e => e.kind === "offline"));
    expect(x.m.map(m => [m.text, m.role, m.bot])).toEqual([["!mark", "moderator", false], ["hi all", "everyone", true]]);
    expect(x.e.filter(e => e.kind === "superchat").map(e => [e.amount, !!e.history])).toEqual([[5, true], [2, false]]); expect(used).toBeGreaterThanOrEqual(1 + 4 * 5 + 50);
    await expect(y.send("late")).rejects.toThrow(/aren't live/);
  });
  it("stops before the allowance does", async () => {
    const api = await fake(18804, () => ({ body: {} })); ends.push(api.close); const x = hooks(), y = new YouTube("w", keys("youtube"), { id: "ME", name: "J" }, x.h, { max: 100, used: async () => 100, spend: async () => {} }, "http://127.0.0.1:18804"); await y.start(); ends.push(() => y.stop());
    await until(() => x.s.some(s => s.startsWith("error"))); expect(api.seen).toHaveLength(0);
  });
});
