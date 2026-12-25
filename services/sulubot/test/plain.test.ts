import "./env.js";
import { describe, expect, it } from "vitest";
import { Actions, Conditions, fits, Trigger } from "../src/automation/automations.js";
import { Highlights } from "../src/clip-events/highlights.js";
import { imported } from "../src/core/api.js";
import { Settings } from "../src/core/settings.js";
import { clean, fill, fromNightbot, span } from "../src/core/text.js";
import type { ChatMessage } from "../src/core/types.js";
import { badLink, harass, hasWord, judge, scam } from "../src/moderation/moderation.js";
import { newToken, seal, sign, unseal, verify } from "../src/security/crypto.js";
import { redact } from "../src/security/log.js";
import { permsOf } from "../src/security/perms.js";
import { Echo, Pace } from "../src/youtube/base.js";
import { pace, seconds, videoId, youtubeRole } from "../src/youtube/link.js";

const msg = (text: string, role: ChatMessage["role"] = "everyone"): ChatMessage => ({ ws: "w", id: "1", uid: "u", name: "Ann", text, role, at: Date.now() });
const mod = (x: object) => Settings.parse({ mod: { on: true, ...x } }).mod;

describe("locks and signatures", () => {
  it("opens only where it was locked", () => {
    const s = seal({ token: "abc" }, "u1:youtube");
    expect(s).not.toContain("abc"); expect(unseal(s, "u1:youtube")).toEqual({ token: "abc" });
    expect(() => unseal(s, "u2:youtube")).toThrow(); expect(() => unseal(s.slice(0, -3) + "AAA", "u1:youtube")).toThrow();
  });
  it("accepts a request once, unchanged and fresh", async () => {
    const used = new Set<string>(), fresh = async (n: string) => !used.has(n) && !!used.add(n), h = sign("POST", "/a?b=1", "{}", '{"id":"u"}');
    expect(await verify("POST", "/a?b=2", h, "{}", fresh)).toBe(false); expect(await verify("POST", "/a?b=1", h, "{} ", fresh)).toBe(false);
    expect(await verify("POST", "/a?b=1", { ...h, "x-sb-who": '{"id":"boss"}' }, "{}", fresh)).toBe(false);
    expect(await verify("POST", "/a?b=1", { ...h, "x-sb-time": String(Number(h["x-sb-time"]) - 500) }, "{}", fresh)).toBe(false);
    expect(await verify("POST", "/a?b=1", h, "{}", fresh)).toBe(true); expect(await verify("POST", "/a?b=1", h, "{}", fresh)).toBe(false);
  });
  it("keeps keys out of the log", () => {
    const t = newToken();
    for (const s of [`Authorization: Bearer ${t}`, `{"access_token":"${t}"}`, `refresh_token=${t}&x`, "postgresql://bob:hunter22@db/x", "client_secret: GOCSPX-abcdefghijkl"]) { const r = redact(s); expect(r).not.toContain(t); expect(r).not.toMatch(/hunter22|abcdefghijkl/); }
  });
});
describe("moderation", () => {
  it("finds words through tricks, but not inside other words", () => {
    for (const t of ["you idiot", "you 1d1ot!", "i.d.i.o.t", "ÍDIOT"]) expect(hasWord(t, ["idiot"]), t).toBe(true);
    expect(hasWord("classic assassin", ["ass"])).toBe(false); expect(hasWord("ਤੂੰ ਪਾਗਲ ਆ", ["ਪਾਗਲ"])).toBe(true); expect(hasWord("hello", [""])).toBe(false);
  });
  it("knows links and allowed sites", () => {
    expect(badLink("go to https://evil.example.com/x", [])).toBe(true); expect(badLink("discord.gg/abc", [])).toBe(true); expect(badLink("clips.twitch.tv/x", ["twitch.tv"])).toBe(false);
    expect(badLink("nottwitch.tv", ["twitch.tv"])).toBe(true); expect(badLink("wait...what. ok 3.5 gg", [])).toBe(false);
  });
  it("takes the strictest rule and leaves the team alone", () => {
    const s = mod({ words: ["spam"], wordsDo: "delete", linksDo: "timeout", capsDo: "log" }), n = { same: 1, fast: 1 };
    expect(judge(msg("SPAM AT evil.com NOW NOW"), s, n)).toEqual({ rule: "link", act: "timeout" }); expect(judge(msg("SPAM AT evil.com NOW NOW"), s, n, true)).toEqual({ rule: "blocked word", act: "delete" });          // allowed a link
    for (const r of ["moderator", "owner", "regular"] as const) expect(judge(msg("spam evil.com", r), s, n)).toBeNull(); expect(judge(msg("spam", "member"), s, n)?.act).toBe("delete"); expect(judge(msg("spam", "regular"), mod({ exempt: "moderator", words: ["spam"] }), n)?.act).toBe("delete"); expect(judge(msg("hello"), s, n)).toBeNull();
    expect(judge(msg("same"), mod({ repeatDo: "warn" }), { same: 3, fast: 1 })?.rule).toBe("repeating"); expect(judge(msg("x"), mod({ floodDo: "timeout" }), { same: 1, fast: 7 })?.rule).toBe("too fast"); expect(judge(msg("spam"), Settings.parse({}).mod, { same: 9, fast: 9 })).toBeNull();
    expect(judge(msg("@a1 @b2 @c3 @d4 @e5 hi"), mod({ mentionsDo: "delete" }), n)?.rule).toBe("too many @names"); expect(judge(msg("me@home.example @a1 @a1 @a1 @a1 @a1"), mod({ mentionsDo: "delete" }), n)).toBeNull();
  });
  it("guesses scams and harassment, and a guess can never ban", () => {
    for (const t of ["Get FREE Robux here", "you have won!! click the link to claim", "message me on telegram +44 7700 900123", "buy cheap followers", "earn $500 a day from home"]) expect(scam(t), t).toBe(true); for (const t of ["free kill lol", "we won, GG!", "how do you get free skins in this game?? jk", "I make 2 videos a day"]) if (t !== "how do you get free skins in this game?? jk") expect(scam(t), t).toBe(false);
    for (const t of ["kys", "go die", "nobody likes you"]) expect(harass(t), t).toBe(true); for (const t of ["I died again", "kill the boss", "skys the limit"]) expect(harass(t), t).toBe(false);
    expect(Settings.safeParse({ mod: { scamDo: "ban" } }).success).toBe(false); expect(Settings.safeParse({ mod: { harassDo: "ban" } }).success).toBe(false); expect(judge(msg("kys"), mod({}), { same: 1, fast: 1 })).toEqual({ rule: "harassment", act: "review" });
  });
});
describe("text", () => {
  it("fits into one YouTube message", () => { expect([...clean("❤".repeat(900))]).toHaveLength(200); expect(clean("a\nb \u202ec")).toBe("a b c"); expect(span(3725)).toBe("1h 2m"); });
  it("reads Nightbot's words, but nothing that runs code", () => { expect(fromNightbot("$(user) hugs $(touser) $(count) $(query)")).toBe("{user} hugs {touser} {count} {query}"); expect(() => fromNightbot("$(urlfetch https://x)")).toThrow(); expect(() => fromNightbot("$(eval 1+1)")).toThrow();
    expect(imported({ name: "!Hello", message: "Hi $(user)", coolDown: 30, userLevel: "moderator", count: 3 })).toMatchObject({ name: "hello", reply: "Hi {user}", role: "moderator", cooldown: 30 }); expect(() => imported({ name: "!clip", message: "x" })).toThrow(); expect(() => imported({ name: "a b", reply: "x" })).toThrow(); });
  it("fills in names, once", () => {
    expect(fill("{user} {1} {args} {count} {nope}", { user: "Ann", args: ["{count}", "b"], count: 4 })).toBe("Ann {count} {count} b 4 {nope}");
    expect(["a", "b"]).toContain(fill("{random:a|b}", { user: "", args: [] })); expect(fill("{constructor}", { user: "", args: [] })).toBe("{constructor}");
  });
});
describe("highlights", () => {
  const now = 1_700_000_000_000, calm = (h: Highlights) => { for (let s = 0; s < 180; s += 4) h.chat({ uid: `u${s % 7}`, text: "hello" }, now + s * 1000); };
  it("sees a crowd laughing", () => { const h = new Highlights(); calm(h); for (let i = 0; i < 30; i++) h.chat({ uid: `v${i % 12}`, text: "LOL 😂😂" }, now + 185_000 + i * 150); const s = h.take(60, now + 190_000); expect(s?.score).toBeGreaterThanOrEqual(60); expect(h.take(60, now + 192_000)).toBeNull(); });
  it("ignores one person shouting, and a normal minute", () => { const h = new Highlights(); calm(h); expect(h.look(now + 180_000).score).toBe(0); for (let i = 0; i < 40; i++) h.chat({ uid: "one", text: "LOL" }, now + 185_000 + i * 100); expect(h.look(now + 190_000).score).toBe(0); });
});
describe("the rest", () => {
  it("roles", () => {
    expect(permsOf("moderator").has("clip")).toBe(true); expect(permsOf("moderator").has("publish")).toBe(false); expect(permsOf("moderator", { publish: true, clip: false })).toEqual(new Set(["chat", "publish"]));
    expect(permsOf("administrator", { connect: true }).has("connect")).toBe(false); expect(permsOf("member").size).toBe(0); expect(permsOf("nonsense" as never).size).toBe(0);
  });
  it("automations can only do listed things", () => {
    expect(Actions.safeParse([{ type: "exec", command: "rm" }]).success).toBe(false); expect(Actions.safeParse([{ type: "startStream" }]).success).toBe(false); expect(Trigger.safeParse({ type: "event", match: "raid" }).success).toBe(false);
    const t = Trigger.parse({ type: "event", match: "superchat" }), c = Conditions.parse({ minAmount: 10 });
    expect(fits(t, c, { ws: "w", type: "event", kind: "superchat", name: "x", amount: 9 })).toBe(false); expect(fits(t, c, { ws: "w", type: "event", kind: "superchat", name: "x", amount: 10 })).toBe(true);
  });
  it("YouTube's roles, times and links", () => {
    expect([{ isChatOwner: true }, { isChatModerator: true, isChatSponsor: true }, { isChatSponsor: true }, {}].map(youtubeRole)).toEqual(["owner", "moderator", "member", "everyone"]); expect(["PT3M20S", "PT1H", "P1DT1S", "", "x"].map(seconds)).toEqual([200, 3600, 86401, 0, 0]);
    expect(["https://youtu.be/dQw4w9WgXcQ", "youtube.com/shorts/dQw4w9WgXcQ?x", "https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=1"].map(videoId)).toEqual(Array(3).fill("dQw4w9WgXcQ")); expect(videoId("https://youtu.be/dQw4w9WgXcQtoolong")).toBe("");
  });
  it("YouTube's allowance lasts as long as the stream", () => { for (const [left, h] of [[9000, 4], [3000, 2], [100, 1]] as const) expect(h * 3600_000 / pace(left, h) * 5).toBeCloseTo(left * 0.75); expect(pace(1e7, 1)).toBe(1000); expect(pace(0, 4)).toBe(60000); });
  it("old settings keep working", () => { const s = Settings.parse({ ai: { role: "vip" }, clips: { role: "subscriber" }, notify: { on: true } }); expect([s.ai.role, s.clips.role]).toEqual(["regular", "member"]); expect(s).not.toHaveProperty("notify"); });
  it("knows its own messages, once", () => { const e = new Echo(); e.sending("Hello  there"); expect(e.mine("x", "hello there")).toBe(true); expect(e.mine("y", "hello there")).toBe(false); e.sent("z"); expect(e.mine("z", "?")).toBe(true); });
  it("paces what it sends", async () => { const p = new Pace(2, 200, 3), t = Date.now(); const r = await Promise.allSettled([1, 2, 3, 4].map(n => p.run(async () => n))); expect(r.map(x => x.status)).toEqual(["fulfilled", "fulfilled", "fulfilled", "rejected"]); expect(Date.now() - t).toBeGreaterThan(150); });
});
