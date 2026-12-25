import "./env.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeBus, redis } from "../src/core/bus.js";
import type { ChatMessage, StreamEvent } from "../src/core/types.js";
import { objects, SignInAgain, type Hooks } from "../src/youtube/base.js";
import { budget, COST, Google } from "../src/youtube/client.js";
import { YouTube } from "../src/youtube/link.js";
import { Keyring } from "../src/youtube/oauth.js";
import { until } from "./fake.js";
import { CID, pretend } from "./google.js";
import { afterAll } from "vitest";

const ends: (() => unknown)[] = []; let g: Awaited<ReturnType<typeof pretend>>;
beforeEach(async () => { await redis.flushdb(); g = await pretend(); });
afterEach(async () => { for (const f of ends.splice(0).reverse()) await f(); await g.close(); }); afterAll(closeBus);
const side = (who: "me" | "bot", units = 9000, until_ = Date.now() + 9e6) => { const app = { clientId: CID, clientSecret: "s" }; return new Google(new Keyring(app, { access: `${who}-acc`, refresh: `${who}-ref`, until: until_ }, async () => {}), budget(CID, units), budget(CID, 5, "search"), who === "me" ? "UCme" : "UCbot", who === "me" ? "JIA PLAYS" : "SULUBOT"); };
const join = (x: { bot?: boolean; as?: "bot" | "me"; units?: number } = {}) => { const m: ChatMessage[] = [], e: StreamEvent[] = [], s: string[] = [], l: any[] = [], h: Hooks = { message: x => m.push(x), event: x => e.push(x), status: (a, n) => s.push(`${a} ${n ?? ""}`.trim()), live: x => l.push(x) };
  const y = new YouTube("w", side("me", x.units), x.bot === false ? null : side("bot", x.units), h, async () => ({ as: x.as ?? "bot", hours: 4 }), 0.01); y.start(); ends.push(() => y.stop()); return { y, m, e, s, l }; };

describe("SULUBOT in a YouTube chat", () => {
  it("finds the stream by itself, answers as SULUBOT, and never hears itself", async () => {
    g.chat.push(g.item("old", "!hello", {}, 60000)); const x = join(); await until(() => x.s.includes("on Live: Ranked night"));
    await until(() => g.seen.some(s => s.path.includes("/messages/stream"))); g.chat.push(g.item("a", "!hello")); await until(() => x.m.length); expect(x.m[0]).toMatchObject({ id: "a", name: "Ann", text: "!hello", role: "everyone", bot: false });
    await x.y.send("Sat Sri Akal!"); expect(g.sent).toEqual([{ by: "UCbot", text: "Sat Sri Akal!" }]); await until(() => x.m.length === 2); expect(x.m[1]).toMatchObject({ bot: true });
    await until(() => x.l.some(l => l?.viewers === 42)); expect(x.l.at(-1)).toMatchObject({ video: "VID00000001", title: "Ranked night" }); expect(x.e).toMatchObject([{ kind: "online" }]);
    g.live = false; await until(() => x.e.some(e => e.kind === "offline")); await until(() => x.l.at(-1) === null); await expect(x.y.send("x")).rejects.toThrow("aren't live"); expect(x.m.some(m => m.id === "old")).toBe(false);
  });
  it("asks the older way when YouTube's stream of messages isn't there", async () => { g.canStream = false; const x = join(); await until(() => g.seen.some(s => /messages\?part/.test(s.path) && s.method === "GET")); g.chat.push(g.item("a", "hi")); await until(() => x.m.length); });
  it("knows whether it is a moderator, and doesn't try without", async () => {
    const x = join(); await until(() => x.l.some(l => l?.mod === false)); await expect(x.y.remove("a")).rejects.toThrow("isn't a moderator"); expect(g.removed).toEqual([]);
    x.y.isMod(true); x.y.isMod(false, Date.now() - 5000); await x.y.remove("a"); expect(await x.y.timeout("UCann", 5)).toBe("ban1"); await x.y.ban("UCann"); expect(g.removed).toEqual(["a"]); expect(g.bans).toMatchObject([{ by: "UCbot", type: "temporary", banDurationSeconds: "10" }, { type: "permanent" }]); await x.y.unban("ban1"); expect(g.seen.at(-1)).toMatchObject({ method: "DELETE", path: "/youtube/v3/liveChat/bans?id=ban1" });
  });
  it("says nothing without the SULUBOT channel, unless it may speak as you", async () => {
    const a = join({ bot: false }); await until(() => a.s.some(s => s.startsWith("on"))); await expect(a.y.send("hi")).rejects.toThrow("SULUBOT channel isn't connected"); await a.y.stop();
    const b = join({ bot: false, as: "me" }); await until(() => b.s.some(s => s.startsWith("on"))); await b.y.send("hi there"); expect(g.sent).toEqual([{ by: "UCme", text: "hi there" }]); await until(() => b.m.some(m => m.bot)); g.chat.push(g.item("mine", "typed by hand", { channelId: "UCme", isChatOwner: true })); await until(() => b.m.some(m => m.id === "mine")); expect(b.m.find(m => m.id === "mine")).toMatchObject({ bot: false, role: "owner" });
  });
  it("hears Super Chats, stickers and members, with what they really were", async () => {
    const x = join(); await until(() => x.s.some(s => s.startsWith("on"))); const ev = (id: string, type: string, d: object) => ({ id, snippet: { type, publishedAt: new Date().toISOString(), [type.replace("Event", "Details")]: d }, authorDetails: { channelId: "U", displayName: "@Bob" } });
    g.chat.push(ev("1", "superChatEvent", { amountMicros: "5000000", amountDisplayString: "₹5.00", userComment: "GG" }), ev("2", "superStickerEvent", { amountMicros: "2000000", amountDisplayString: "$2.00", superStickerMetadata: { altText: "Pear" } }), ev("3", "newSponsorEvent", { memberLevelName: "Gold" }), ev("4", "memberMilestoneChatEvent", { memberMonth: 7, userComment: "wow" }), ev("5", "membershipGiftingEvent", { giftMembershipsCount: 5 }), ev("6", "giftEvent", { jewelsAmount: 30, giftName: "Rose" }), ev("7", "tombstone", {}));
    await until(() => x.e.length >= 7); expect(x.e.slice(1).map(e => [e.kind, e.name, e.amount, e.text])).toEqual([["superchat", "Bob", 5, "₹5.00 GG"], ["supersticker", "Bob", 2, "$2.00 Pear"], ["member", "Bob", 1, "Gold"], ["milestone", "Bob", 7, "wow"], ["gift", "Bob", 5, ""], ["jewels", "Bob", 30, "Rose"]]);
  });
  it("comes back after errors, and stops when Google ended the sign-in", async () => {
    let bad = 2; g.fail = r => r.path.includes("/stream") && bad-- > 0 ? { status: 500, body: { error: { message: "oops" } } } : undefined; const x = join(); await until(() => x.s.some(s => s.startsWith("on"))); g.chat.push(g.item("a", "hi")); await until(() => x.m.length); await x.y.stop();
    g.fail = r => r.path === "/token" ? { status: 400, body: { error: "invalid_grant" } } : r.path.includes("/youtube") ? { status: 401, body: {} } : undefined; const z = join(); await until(() => z.s.some(s => s.includes("Connect again"))); const n = g.seen.length; await new Promise(r => setTimeout(r, 100)); expect(g.seen.length).toBe(n);
  });
  it("counts every request, and stops before the allowance does", async () => {
    const y = side("me", 30); await y.call("GET", "/channels?part=snippet&mine=true", COST.look); await y.call("POST", "/liveChat/messages?part=snippet", COST.send, { snippet: { textMessageDetails: { messageText: "x" } } }); expect(await y.money.used()).toBe(21); await expect(y.call("POST", "/liveChat/messages?part=snippet", COST.send, {})).rejects.toThrow("allowance is used up"); expect(g.sent).toHaveLength(1);
  });
  it("renews the sign-in early, once, however many ask", async () => { const y = side("bot", 9000, Date.now() - 1); await Promise.all(Array.from({ length: 6 }, () => y.call("GET", "/channels?part=snippet&mine=true", 1))); expect(g.refreshes).toBe(1); expect(g.seen.at(-1)!.headers.authorization).toBe("Bearer bot-new"); });
  it("takes only songs that YouTube lets others play", async () => {
    const { y } = join(), s = (q: string, find = false) => y.song(q, find, 480); expect(await s("https://youtu.be/dQw4w9WgXcQ?t=3")).toEqual({ video: "dQw4w9WgXcQ", title: "Song dQw4w9WgXcQ", seconds: 200 }); expect(await s("https://www.youtube.com/watch?list=x&v=long0000000")).toMatch(/too long/); expect(await s("noembed0000")).toMatch(/can't be played/); expect(await s("gone0000000")).toMatch(/isn't there/);
    expect(await s("tere naam")).toMatch(/send a YouTube link/); expect(await s("tere naam", true)).toMatchObject({ video: "found000000" }); expect(await s("https://evil.example/watch?v=dQw4w9WgXcQ")).toMatch(/send a YouTube link/);
  });
});
it("reads answers that come in pieces", async () => {
  const text = `[{"a":"{\\"}","b":[{"c":1}]}\n,\r\n{"d":"ਸਤ"}]`, raw = Buffer.from(text), cut = async function* () { for (const b of raw) yield new Uint8Array([b]); }, got: unknown[] = [];
  for await (const o of objects(cut())) got.push(o); expect(got).toEqual([{ a: '{"}', b: [{ c: 1 }] }, { d: "ਸਤ" }]); expect(new SignInAgain("x")).toBeInstanceOf(Error);
});
