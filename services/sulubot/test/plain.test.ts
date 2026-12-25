import "./env.js";
import { describe, expect, it } from "vitest";
import { Actions, Conditions, fits, Trigger } from "../src/core/automations.js";
import { newToken, seal, sign, unseal, verify } from "../src/core/crypto.js";
import { Highlights } from "../src/core/highlights.js";
import { redact } from "../src/core/log.js";
import { badLink, hasWord, judge } from "../src/core/moderation.js";
import { permsOf } from "../src/core/perms.js";
import { levelAt } from "../src/core/points.js";
import { Settings } from "../src/core/settings.js";
import { clean, fill } from "../src/core/text.js";
import type { ChatMessage } from "../src/core/types.js";
import { Echo, Pace } from "../src/platforms/base.js";
import { twitchEvent, twitchRole } from "../src/platforms/twitch.js";
import { wait } from "../src/platforms/youtube.js";

const msg = (text: string, role: ChatMessage["role"] = "everyone"): ChatMessage => ({ ws: "w", platform: "twitch", id: "1", channel: "c", uid: "u", name: "Ann", text, role, at: Date.now() });
const mod = (x: object) => Settings.parse({ mod: { on: true, ...x } }).mod;

describe("locks and signatures", () => {
  it("opens only where it was locked", () => {
    const s = seal({ token: "abc" }, "u1:discord");
    expect(s).not.toContain("abc"); expect(unseal(s, "u1:discord")).toEqual({ token: "abc" });
    expect(() => unseal(s, "u2:discord")).toThrow(); expect(() => unseal(s.slice(0, -3) + "AAA", "u1:discord")).toThrow();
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
    const parts = ["MTIzNDU2Nzg5MDEyMzQ1Njc4", "GabcdE", "x".repeat(30)]; expect(redact(`login ${parts.join(".")}`)).not.toContain(parts[2]);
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
    const s = mod({ words: ["spam"], wordsDo: "delete", linksDo: "timeout", capsDo: "log" });
    expect(judge(msg("SPAM AT evil.com NOW NOW"), s, 1)).toEqual({ rule: "link", act: "timeout" });
    expect(judge(msg("spam evil.com", "moderator"), s, 1)).toBeNull(); expect(judge(msg("spam", "vip"), s, 1)).toBeNull(); expect(judge(msg("spam", "subscriber"), s, 1)?.act).toBe("delete"); expect(judge(msg("hello"), s, 1)).toBeNull();
    expect(judge(msg("same"), mod({ repeatDo: "warn" }), 3)?.rule).toBe("repeating"); expect(judge(msg("spam"), Settings.parse({}).mod, 9)).toBeNull();
  });
});
describe("text", () => {
  it("never sends a platform command", () => { for (const t of ["/ban bob", ".ban bob", " // /ban bob", "\u202e/ban"]) expect(clean(t, "twitch")).toMatch(/^ban/); expect([...clean("x".repeat(900), "youtube")]).toHaveLength(200); expect(clean("a\nb", "youtube")).toBe("a b"); });
  it("fills in names, once", () => {
    expect(fill("{user} {1} {args} {count} {nope}", { user: "Ann", args: ["{count}", "b"], count: 4 })).toBe("Ann {count} {count} b 4 {nope}");
    expect(["a", "b"]).toContain(fill("{random:a|b}", { user: "", args: [] })); expect(fill("{constructor}", { user: "", args: [] })).toBe("{constructor}");
  });
});
describe("highlights", () => {
  const now = 1_700_000_000_000, calm = (h: Highlights) => { for (let s = 0; s < 180; s += 4) h.chat({ uid: `u${s % 7}`, text: "hello", platform: "youtube" }, now + s * 1000); };
  it("sees a crowd laughing", () => { const h = new Highlights(); calm(h); for (let i = 0; i < 30; i++) h.chat({ uid: `v${i % 12}`, text: "LOL 😂😂", platform: "youtube" }, now + 185_000 + i * 150); const s = h.take(60, now + 190_000); expect(s?.score).toBeGreaterThanOrEqual(60); expect(h.take(60, now + 192_000)).toBeNull(); });
  it("ignores one person shouting, and a normal minute", () => { const h = new Highlights(); calm(h); expect(h.look(now + 180_000).score).toBe(0); for (let i = 0; i < 40; i++) h.chat({ uid: "one", text: "LOL", platform: "youtube" }, now + 185_000 + i * 100); expect(h.look(now + 190_000).score).toBe(0); });
});
describe("the rest", () => {
  it("roles", () => {
    expect(permsOf("moderator").has("clip")).toBe(true); expect(permsOf("moderator").has("publish")).toBe(false); expect(permsOf("moderator", { publish: true, clip: false })).toEqual(new Set(["chat", "publish"]));
    expect(permsOf("administrator", { connect: true }).has("connect")).toBe(false); expect(permsOf("member").size).toBe(0); expect(permsOf("nonsense" as never).size).toBe(0);
  });
  it("levels", () => { expect([0, 99, 100, 264, 265].map(levelAt)).toEqual([0, 0, 1, 1, 2]); });
  it("automations can only do listed things", () => {
    expect(Actions.safeParse([{ type: "exec", command: "rm" }]).success).toBe(false); expect(Actions.safeParse([{ type: "startStream" }]).success).toBe(false);
    const t = Trigger.parse({ type: "event", match: "raid" }), c = Conditions.parse({ minAmount: 10 });
    expect(fits(t, c, { ws: "w", type: "event", kind: "raid", name: "x", amount: 9 })).toBe(false); expect(fits(t, c, { ws: "w", type: "event", kind: "raid", name: "x", amount: 10 })).toBe(true);
  });
  it("Twitch roles and events", () => {
    expect(twitchRole([{ set_id: "subscriber" }, { set_id: "moderator" }])).toBe("moderator"); expect(twitchRole([{ set_id: "broadcaster" }])).toBe("owner"); expect(twitchRole()).toBe("everyone");
    expect(twitchEvent("w", "channel.subscribe", "1", { is_gift: true })).toBeNull(); expect(twitchEvent("w", "channel.cheer", "1", { bits: 100, is_anonymous: true })).toMatchObject({ kind: "cheer", amount: 100, name: "Anonymous" });
  });
  it("YouTube's allowance lasts", () => { expect(wait(2000, 9000)).toBeCloseTo(12000); expect(wait(20000, 9000)).toBe(20000); expect(wait(5000, 0)).toBe(60000); });
  it("knows its own messages, once", () => { const e = new Echo(); e.sending("Hello  there"); expect(e.mine("x", "hello there")).toBe(true); expect(e.mine("y", "hello there")).toBe(false); e.sent("z"); expect(e.mine("z", "?")).toBe(true); });
  it("paces what it sends", async () => { const p = new Pace(2, 200, 3), t = Date.now(); const r = await Promise.allSettled([1, 2, 3, 4].map(n => p.run(async () => n))); expect(r.map(x => x.status)).toEqual(["fulfilled", "fulfilled", "fulfilled", "rejected"]); expect(Date.now() - t).toBeGreaterThan(150); });
});
