/** SuluBot's own web address. It is not reachable from the internet: only SuluClip talks to it, and every request must
 *  carry SuluClip's signature. Who is asking comes from inside that signature. */
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { z, ZodError } from "zod";
import { db } from "../db/client.js";
import { checkCode, startCode, type App } from "../platforms/oauth.js";
import { Actions, Conditions, Trigger } from "./automations.js";
import { drop, get, listen, once, poke, publish, put, queueOut, queueWork, recent, redis } from "./bus.js";
import { approve, clipDone, decline } from "./clips.js";
import { BUILT } from "./commands.js";
import { env } from "./config.js";
import { newToken, seal, sha, unseal, verify } from "./crypto.js";
import { draw } from "./giveaways.js";
import { log } from "./log.js";
import { PERMS, permsOf, ROLES, type Perm, type Role } from "./perms.js";
import { change, top } from "./points.js";
import { saveSettings, settings } from "./settings.js";
import { ask, type ClipRow, type ClipStatus } from "./suluclip.js";
import { youtubeKey } from "./hub.js";
import { PLATFORMS, type Platform } from "./types.js";

class No extends Error { constructor(public code: number, message: string) { super(message); } }
interface Who { id: string; name: string; admin: boolean }
declare module "fastify" { interface FastifyRequest { raw_: string; who: Who; ws: string; may: Set<Perm>; role: Role } }

/** see channels, write, embed, read back, delete messages, roles, channels, ban, time out */
const BOT_NEEDS = [10n, 11n, 14n, 16n, 13n, 28n, 4n, 2n, 40n].reduce((a, b) => a | 1n << b, 0n);
const OVERLAYS = ["chat", "alerts", "countdown", "clip", "progress", "giveaway", "leaderboard", "text"] as const;
/** What each overlay is allowed to hear. A chat overlay never learns about moderation, logs or settings. */
const HEARS: Record<string, string[]> = { chat: ["chat", "mod"], alerts: ["event"], countdown: ["countdown"], clip: ["clip"], progress: ["clip"], giveaway: ["giveaway", "winner"], leaderboard: ["points"], text: ["text"] };
const plats = z.array(z.enum(PLATFORMS)).max(3).default([]), chatRole = z.enum(["everyone", "subscriber", "vip", "moderator", "owner"]).default("everyone"), id = z.string().uuid();
const Cmd = z.object({ name: z.string().trim().toLowerCase().regex(/^[\p{L}\p{M}\p{N}_-]{1,30}$/u), aliases: z.array(z.string().trim().toLowerCase().regex(/^[\p{L}\p{M}\p{N}_-]{1,30}$/u)).max(10).default([]), reply: z.string().trim().min(1).max(500), role: chatRole,
  cooldown: z.number().int().min(0).max(3600).default(5), userCooldown: z.number().int().min(0).max(3600).default(10), platforms: plats, enabled: z.boolean().default(true) });
const Tim = z.object({ name: z.string().trim().min(1).max(60), messages: z.array(z.string().trim().min(1).max(400)).min(1).max(20), everyMin: z.number().int().min(2).max(1440).default(15), minLines: z.number().int().min(0).max(1000).default(5), platforms: plats, enabled: z.boolean().default(true) });
const Auto = z.object({ name: z.string().trim().min(1).max(60), trigger: Trigger, conditions: Conditions.prefault({}), actions: Actions, cooldown: z.number().int().min(1).max(86400).default(10), enabled: z.boolean().default(true) });
const Give = z.object({ title: z.string().trim().min(1).max(100), keyword: z.string().trim().toLowerCase().min(2).max(40), cost: z.number().int().min(0).max(100000).default(0), minutes: z.number().int().min(0).max(1440).default(0) });
const snow = z.string().regex(/^\d{5,25}$/);

async function discord<T>(token: string, path: string): Promise<T> {
  const r = await fetch(`https://discord.com/api/v10${path}`, { headers: { Authorization: `Bot ${token}` }, signal: AbortSignal.timeout(12000) });
  if (r.status === 401) throw new No(400, "That bot token isn't valid. Copy it again from the Discord Developer Portal.");
  if (!r.ok) throw new No(502, `Discord answered ${r.status}.`);
  return r.json() as Promise<T>;
}

export async function buildApi(): Promise<FastifyInstance> {
  const f = Fastify({ logger: false, bodyLimit: 256 * 1024 });
  f.addContentTypeParser("application/json", { parseAs: "string" }, (req, body, done) => { req.raw_ = body as string; try { done(null, body ? JSON.parse(body as string) : {}); } catch { done(Object.assign(new Error("Bad request."), { statusCode: 400 })); } });
  f.setErrorHandler((e: Error & { statusCode?: number; code?: string }, _q, r) => {
    const no = (code: number, detail: string) => r.code(code).send({ detail } as never);
    if (e instanceof No) return no(e.code, e.message);
    if (e instanceof ZodError) { const i = e.issues[0]; return no(400, `${i?.path.join(".") || "That"}: ${i?.message ?? "isn't valid"}`); }
    if (e.code === "P2002") return no(409, "There is one with that name already.");
    if (e.code === "P2025") return no(404, "That isn't there any more.");
    if (e.statusCode && e.statusCode < 500) return no(e.statusCode, "Bad request.");
    void log("", "error", "api", e); return no(500, "Something went wrong in SuluBot.");
  });
  f.get("/healthz", async (_q, r: FastifyReply) => {
    const ok = await Promise.race([Promise.all([db.$queryRaw`SELECT 1`, redis.ping()]).then(() => true, () => false), new Promise<boolean>(x => setTimeout(() => x(false), 3000))]);
    const bot = ok && Number(await redis.get(`${env.prefix}:beat:bot`)) > Date.now() - 45000, jobs = ok && Number(await redis.get(`${env.prefix}:beat:jobs`)) > Date.now() - 45000;
    return r.code(ok ? 200 : 503).send({ ok, bot, jobs, version: "1.0.0" });
  });

  f.addHook("preHandler", async q => {
    if (q.url === "/healthz") return;
    const good = await verify(q.method, q.url, q.headers, q.raw_ ?? "", async n => (await redis.set(`${env.prefix}:nonce:${n}`, "1", "EX", 180, "NX")) === "OK");
    if (!good) throw new No(401, "Not signed.");
    if (!q.url.startsWith("/v1/")) return;
    const w = JSON.parse(String(q.headers["x-sb-who"] || "{}")) as Who;
    if (!w.id) throw new No(401, "Who is asking?");
    q.who = w; q.ws = String((q.query as Record<string, string>).ws || w.id);
    if (q.ws === w.id) { q.role = "owner"; q.may = permsOf("owner"); return; }
    const m = await db.member.findUnique({ where: { ws_userId: { ws: q.ws, userId: w.id } } });
    if (!m) throw new No(404, "No such workspace.");                       // the same answer whether it exists or not
    q.role = m.role as Role; q.may = permsOf(q.role, m.grants as Partial<Record<Perm, boolean>>);
  });
  const need = (q: FastifyRequest, p: Perm) => { if (!q.may.has(p)) throw new No(403, "You don't have permission for that."); };
  const one = (q: FastifyRequest) => id.parse((q.params as { id: string }).id);

  // ---- what SuluClip tells us
  f.post("/internal/events", async q => { const b = q.body as ClipRow & { type: string; ws: string }; if (b.type === "clip_ready" && b.ws) await clipDone(b.ws, b); return { ok: true }; });

  // ---- streams of what is happening
  const stream = (r: FastifyReply, start: (send: (e: unknown) => void) => Promise<() => void>, still: () => Promise<boolean>) => {
    r.hijack(); const w = r.raw; w.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" }); w.write(":\n\n");
    let end = () => {}, gone = false; const send = (e: unknown) => { if (!gone && w.writableLength < 1e6) w.write(`data: ${JSON.stringify(e)}\n\n`); };
    const beat = setInterval(async () => { w.write(":\n\n"); if (!await still().catch(() => true)) w.end(); }, 20000);
    w.on("close", () => { gone = true; clearInterval(beat); end(); });
    void start(send).then(x => { end = x; if (gone) x(); }, () => w.end());
  };
  f.get("/v1/live", (q, r) => {
    const mine = q.ws === q.who.id;
    stream(r, async send => { for (const m of await recent(q.ws)) send({ type: "chat", ...m, old: true }); return listen(`live:${q.ws}`, m => { const e = JSON.parse(m); if (e.type !== "bridge" && (e.type !== "log" || q.may.has("bot"))) send(e); }); },
      async () => mine || !!await db.member.findUnique({ where: { ws_userId: { ws: q.ws, userId: q.who.id } } }));
  });
  const byToken = async (q: FastifyRequest, kind: "overlay" | "bridge") => { const o = await db.overlay.findUnique({ where: { tokenHash: sha(String(q.headers["x-sb-token"] ?? "")) } }); if (!o || o.revokedAt || (kind === "bridge") !== (o.kind === "bridge")) throw new No(404, "That link was switched off."); return o; };
  const works = (oid: string) => async () => !(await db.overlay.findUnique({ where: { id: oid } }))?.revokedAt;
  f.get("/overlay/live", async (q, r) => {
    const o = await byToken(q, "overlay"), hears = HEARS[o.kind] ?? [];
    stream(r, async send => {
      const s = await settings(o.ws); send({ type: "hello", kind: o.kind, settings: o.settings, countdown: s.countdown, text: s.overlayText });
      const board = async () => send({ type: "points", name: s.points.name, top: (await top(o.ws, 10)).map(v => ({ name: v.name, points: v.points })) });
      if (o.kind === "leaderboard") await board();
      if (o.kind === "clip") { const c = await db.clipRequest.findFirst({ where: { ws: o.ws, review: "approved", url: { not: "" } }, orderBy: { at: "desc" } }); if (c) send({ type: "clip", status: "shared", title: c.title, url: c.url, seconds: c.length }); }
      const t = o.kind === "leaderboard" ? setInterval(() => void board().catch(() => {}), 15000) : null;
      const off = await listen(`live:${o.ws}`, m => {
        const e = JSON.parse(m) as Record<string, unknown>;
        if (e.type === "revoked" && e.id === o.id) return r.raw.end();
        if (!hears.includes(String(e.type)) || (o.kind === "clip" && e.status !== "shared")) return;
        if (e.type === "chat") { const { uid: _, channel: __, ...x } = e; return send(x); }
        if (e.type === "mod") return send({ type: "mod", id: e.id });
        send(e);
      });
      return () => { off(); if (t) clearInterval(t); };
    }, works(o.id));
  });
  f.get("/bridge/live", async (q, r) => {
    const o = await byToken(q, "bridge"), key = `bridge:${o.ws}`; await put(key, { at: Date.now() }, 60);
    stream(r, async send => { send({ type: "hello", stream: (o.settings as { stream?: boolean }).stream === true }); return listen(`live:${o.ws}`, m => { const e = JSON.parse(m); if (e.type === "revoked" && e.id === o.id) return r.raw.end(); if (e.type === "bridge") send(e); }); },
      async () => { await put(key, { at: Date.now() }, 60); return works(o.id)(); });
  });
  f.post("/bridge/report", async q => {
    const o = await byToken(q, "bridge"), b = z.object({ req: z.string().max(60).default(""), ok: z.boolean(), note: z.string().max(300).default(""), status: z.record(z.string(), z.unknown()).optional() }).parse(q.body);
    if (b.status) await put(`bridge:${o.ws}`, { at: Date.now(), ...b.status }, 60);
    if (b.req) { await db.clipRequest.updateMany({ where: { id: b.req, ws: o.ws, status: "obs" }, data: b.ok ? { status: "saved", error: "", title: `Saved by OBS: ${b.note}`.slice(0, 200) } : { status: "failed", error: b.note || "OBS couldn't save it." } }); await publish(o.ws, { type: "clip", id: b.req, status: b.ok ? "saved" : "failed" }); }
    await publish(o.ws, { type: "obs", ok: b.ok, note: b.note, at: Date.now() }); return { ok: true };
  });

  // ---- the dashboard
  f.get("/v1/me", async q => ({ ws: q.ws, role: q.role, perms: [...q.may], all: PERMS, roles: ROLES, builtin: Object.keys(BUILT), kinds: OVERLAYS,
    workspaces: [{ ws: q.who.id, name: "Mine", role: "owner" }, ...(await db.member.findMany({ where: { userId: q.who.id } })).map(m => ({ ws: m.ws, name: m.name, role: m.role }))] }));
  f.get("/v1/overview", async q => {
    const since = new Date(Date.now() - 86400000), [conns, days, waiting, viewers, events, ai, clip] = await Promise.all([db.connection.findMany({ where: { ws: q.ws } }), db.dayStat.findMany({ where: { ws: q.ws, day: { gte: new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10) } }, orderBy: { day: "asc" } }),
      db.clipRequest.count({ where: { ws: q.ws, status: "ready", review: "waiting" } }), db.viewer.count({ where: { ws: q.ws, lastAt: { gte: since } } }), db.streamEvent.findMany({ where: { ws: q.ws }, orderBy: { id: "desc" }, take: 20 }), db.aiUse.findUnique({ where: { ws_day: { ws: q.ws, day: new Date().toISOString().slice(0, 10) } } }), ask<ClipStatus>("status", q.ws, {}, 4000).catch(() => null)]);
    return { connections: conns.map(c => ({ platform: c.platform, label: c.label, status: c.status, note: c.error, enabled: c.enabled })), days, waiting, viewers, events: events.map(e => ({ ...e, id: String(e.id) })), ai: { today: ai?.count ?? 0, tokens: ai?.tokens ?? 0 }, suluclip: clip, obs: await get(`bridge:${q.ws}`) };
  });
  f.get("/v1/settings", async q => settings(q.ws));
  f.put("/v1/settings", async q => {
    const b = z.record(z.string(), z.unknown()).parse(q.body); need(q, Object.keys(b).every(k => k === "ai") ? "ai" : Object.keys(b).every(k => k === "countdown" || k === "overlayText") ? "obs" : "bot");
    const s = await saveSettings(q.ws, b); await poke(q.ws);
    if (b.countdown) await publish(q.ws, { type: "countdown", ...s.countdown });
    if (b.overlayText !== undefined) await publish(q.ws, { type: "text", text: s.overlayText, at: Date.now(), stay: true });
    return s;
  });

  // simple lists: see, add, change, remove
  const list = <T extends z.ZodObject>(name: string, t: { findMany(a: object): Promise<object[]>; create(a: object): Promise<object>; updateMany(a: object): Promise<{ count: number }>; deleteMany(a: object): Promise<{ count: number }>; count(a: object): Promise<number> }, shape: T, perm: Perm, max: number, order: object) => {
    f.get(`/v1/${name}`, async q => t.findMany({ where: { ws: q.ws }, orderBy: order, take: max }));
    f.post(`/v1/${name}`, async q => { need(q, perm); const data = shape.parse(q.body); if (await t.count({ where: { ws: q.ws } }) >= max) throw new No(400, `${max} is the most you can have.`); return t.create({ data: { ...data, ws: q.ws } }); });
    f.put(`/v1/${name}/:id`, async q => { need(q, perm); const data = shape.parse(q.body), n = await t.updateMany({ where: { id: one(q), ws: q.ws }, data }); if (!n.count) throw new No(404, "That isn't there any more."); return { ok: true }; });
    f.delete(`/v1/${name}/:id`, async q => { need(q, perm); await t.deleteMany({ where: { id: one(q), ws: q.ws } }); return { ok: true }; });
  };
  const any = (x: unknown) => x as Parameters<typeof list>[1];
  list("commands", any(db.command), Cmd, "bot", 300, { name: "asc" }); list("timers", any(db.timer), Tim, "bot", 50, { name: "asc" }); list("automations", any(db.automation), Auto, "auto", 100, { name: "asc" });

  // chat
  f.post("/v1/chat", async q => {
    need(q, "chat"); const b = z.object({ text: z.string().trim().min(1).max(500), platforms: z.array(z.enum(PLATFORMS)).min(1).max(3), channel: snow.optional() }).parse(q.body);
    if (!await once(1, "dashsend", q.ws, q.who.id)) throw new No(429, "One message a second.");
    await queueOut({ do: "send", ws: q.ws, ...b }); return { ok: true };
  });
  f.post("/v1/chat/act", async q => {
    need(q, "chat"); const b = z.object({ do: z.enum(["remove", "timeout", "ban"]), platform: z.enum(PLATFORMS), id: z.string().max(200).default(""), channel: z.string().max(200).default(""), uid: z.string().max(100).default(""), name: z.string().max(80).default(""), text: z.string().max(300).default(""), seconds: z.number().int().min(10).max(86400).default(300) }).parse(q.body);
    if (b.do === "remove") await queueOut({ do: "remove", ws: q.ws, platform: b.platform, id: b.id, channel: b.channel });
    else await queueOut({ do: b.do, ws: q.ws, platform: b.platform, uid: b.uid, seconds: b.seconds, reason: `By ${q.who.name}` });
    await db.modLog.create({ data: { ws: q.ws, platform: b.platform, uid: b.uid, name: b.name, rule: `by ${q.who.name}`.slice(0, 80), action: b.do, text: b.text } });
    await publish(q.ws, { type: "mod", id: b.id, platform: b.platform, name: b.name, rule: `by ${q.who.name}`, action: b.do, at: Date.now() }); return { ok: true };
  });
  f.get("/v1/modlog", async q => (await db.modLog.findMany({ where: { ws: q.ws }, orderBy: { id: "desc" }, take: 100 })).map(r => ({ ...r, id: String(r.id) })));
  f.get("/v1/logs", async q => { need(q, "bot"); return (await db.botLog.findMany({ where: { ws: q.ws }, orderBy: { id: "desc" }, take: 200 })).map(r => ({ ...r, id: String(r.id) })); });

  // points and giveaways
  f.get("/v1/viewers", async q => db.viewer.findMany({ where: { ws: q.ws, ...((q.query as { find?: string }).find ? { name: { contains: (q.query as { find: string }).find.slice(0, 60), mode: "insensitive" } } : {}) }, orderBy: [{ points: "desc" }, { messages: "desc" }], take: 100 }));
  f.post("/v1/viewers/points", async q => { need(q, "bot"); const b = z.object({ platform: z.enum(PLATFORMS), uid: z.string().max(100), name: z.string().max(80), delta: z.number().int().min(-1e6).max(1e6) }).parse(q.body); if (!await change(q.ws, b.platform, b.uid, b.name, b.delta, `by ${q.who.name}`)) throw new No(400, "They don't have that many."); return { ok: true }; });
  f.get("/v1/giveaways", async q => { const g = await db.giveaway.findMany({ where: { ws: q.ws }, orderBy: { createdAt: "desc" }, take: 30 }); const n = await db.entry.groupBy({ by: ["giveawayId"], where: { giveawayId: { in: g.map(x => x.id) } }, _count: true }); return g.map(x => ({ ...x, entries: n.find(y => y.giveawayId === x.id)?._count ?? 0 })); });
  f.post("/v1/giveaways", async q => { need(q, "bot"); const { minutes, ...b } = Give.parse(q.body); if (await db.giveaway.findFirst({ where: { ws: q.ws, status: "open", keyword: b.keyword } })) throw new No(409, "An open giveaway uses that word already."); return db.giveaway.create({ data: { ...b, ws: q.ws, endsAt: minutes ? new Date(Date.now() + minutes * 60000) : null } }); });
  f.post("/v1/giveaways/:id/draw", async q => {
    need(q, "bot"); const g = await db.giveaway.findFirst({ where: { id: one(q), ws: q.ws } }); if (!g) throw new No(404, "That isn't there any more.");
    const w = await draw(q.ws, g.id); if (!w) throw new No(400, "Nobody is left to win.");
    await queueOut({ do: "send", ws: q.ws, platforms: [...PLATFORMS], text: `🎉 ${w.name} won "${g.title}"!` }); return w;
  });
  f.delete("/v1/giveaways/:id", async q => { need(q, "bot"); await db.giveaway.updateMany({ where: { id: one(q), ws: q.ws, status: "open" }, data: { status: "cancelled" } }); return { ok: true }; });

  // clips and highlights
  f.get("/v1/clips", async q => db.clipRequest.findMany({ where: { ws: q.ws }, orderBy: { at: "desc" }, take: 60 }));
  f.post("/v1/clips", async q => { need(q, "clip"); const b = z.object({ seconds: z.number().int().min(5).max(180) }).parse(q.body); if (!await once(5, "dashclip", q.ws)) throw new No(429, "A clip was just asked for."); const r = await db.clipRequest.create({ data: { ws: q.ws, platform: "", uid: q.who.id, name: q.who.name, kind: "clip", seconds: b.seconds } }); await queueWork({ do: "clip", ws: q.ws, id: r.id }, `clip-${r.id}`); return r; });
  f.post("/v1/clips/:id/approve", async q => { need(q, "publish"); if (!await approve(q.ws, one(q))) throw new No(409, "That clip isn't waiting for approval."); return { ok: true }; });
  f.post("/v1/clips/:id/decline", async q => { need(q, "publish"); if (!await decline(q.ws, one(q))) throw new No(404, "That isn't there any more."); return { ok: true }; });
  f.get("/v1/highlights", async q => db.highlight.findMany({ where: { ws: q.ws }, orderBy: { at: "desc" }, take: 60 }));
  f.post("/v1/highlights/:id/:what", async q => {
    need(q, "clip"); const what = (q.params as { what: string }).what, h = await db.highlight.findFirst({ where: { id: one(q), ws: q.ws, status: "new" } }); if (!h || !["clip", "skip"].includes(what)) throw new No(404, "That isn't there any more.");
    if (what === "clip") { const r = await db.clipRequest.create({ data: { ws: q.ws, platform: "", uid: q.who.id, name: q.who.name, kind: "highlight", seconds: 45, status: "making", job: h.job } });
      try { await ask("clip", q.ws, { req: r.id, start: Math.max(0, h.streamAt - 35), end: h.streamAt + 10 }); } catch (e) { await db.clipRequest.delete({ where: { id: r.id } }); throw new No(409, (e as Error).message); } }
    await db.highlight.update({ where: { id: h.id }, data: { status: what === "clip" ? "clipped" : "skipped" } }); return { ok: true };
  });

  // overlays and the OBS bridge
  f.get("/v1/overlays", async q => (await db.overlay.findMany({ where: { ws: q.ws, revokedAt: null }, orderBy: { createdAt: "asc" } })).map(({ tokenHash: _, ...o }) => o));
  f.post("/v1/overlays", async q => {
    need(q, "obs"); const b = z.object({ name: z.string().trim().min(1).max(60), kind: z.enum([...OVERLAYS, "bridge"]), settings: z.record(z.string(), z.union([z.string().max(200), z.number(), z.boolean()])).default({}) }).parse(q.body);
    if (b.kind === "bridge" && q.role !== "owner") throw new No(403, "Only the owner can connect OBS.");
    if (await db.overlay.count({ where: { ws: q.ws, revokedAt: null } }) >= 40) throw new No(400, "40 is the most you can have.");
    const token = newToken(), { tokenHash: _, ...o } = await db.overlay.create({ data: { ...b, ws: q.ws, tokenHash: sha(token) } }); return { ...o, token };          // shown this once; only its fingerprint is kept
  });
  f.put("/v1/overlays/:id", async q => { need(q, "obs"); const b = z.object({ name: z.string().trim().min(1).max(60), settings: z.record(z.string(), z.union([z.string().max(200), z.number(), z.boolean()])) }).parse(q.body); await db.overlay.updateMany({ where: { id: one(q), ws: q.ws, kind: { not: "bridge" } }, data: b }); return { ok: true }; });
  f.delete("/v1/overlays/:id", async q => { need(q, "obs"); const oid = one(q); await db.overlay.updateMany({ where: { id: oid, ws: q.ws }, data: { revokedAt: new Date() } }); await publish(q.ws, { type: "revoked", id: oid }); return { ok: true }; });
  f.post("/v1/overlays/test", async q => { need(q, "obs"); await publish(q.ws, { type: "event", kind: "follow", platform: "twitch", name: "Test viewer", amount: 0, text: "", at: Date.now(), test: true }); return { ok: true }; });
  f.post("/v1/obs/replay", async q => { need(q, "clip"); if (!await get(`bridge:${q.ws}`)) throw new No(409, "OBS isn't connected."); await publish(q.ws, { type: "bridge", do: "saveReplay", req: "" }); return { ok: true }; });
  f.post("/v1/obs/stream", async q => {
    if (q.role !== "owner" || !q.may.has("obs")) throw new No(403, "Only the owner can start or stop the stream.");
    const b = z.object({ do: z.enum(["start", "stop"]), sure: z.literal(true) }).parse(q.body); if (!await get(`bridge:${q.ws}`)) throw new No(409, "OBS isn't connected.");
    await publish(q.ws, { type: "bridge", do: b.do === "start" ? "startStream" : "stopStream", req: "" }); await log(q.ws, "info", "obs", `${q.who.name} asked OBS to ${b.do} the stream`); return { ok: true };
  });

  // platforms
  f.get("/v1/connections", async q => Promise.all((await db.connection.findMany({ where: { ws: q.ws } })).map(async c => { let units; if (c.platform === "youtube") try { units = { used: Number(await redis.get(youtubeKey(unseal<App>(c.secret, `${q.ws}:youtube`).clientId)) ?? 0), max: env.youtubeUnits }; } catch { /* shown without */ }
    return { platform: c.platform, label: c.label, status: c.status, note: c.error, enabled: c.enabled, meta: c.meta, units }; })));
  const keep = async (q: FastifyRequest, platform: Platform, secret: object, label: string, meta: object) => {
    const old = await db.connection.findUnique({ where: { ws_platform: { ws: q.ws, platform } } }), data = { label, secret: seal(secret, `${q.ws}:${platform}`), meta: { ...(old?.meta as object ?? {}), ...meta }, enabled: true, status: "connecting", error: "" };
    if (old) await db.connection.delete({ where: { id: old.id } });              // a new row, so the bot starts a fresh connection
    await db.connection.create({ data: { ...data, ws: q.ws, platform } }); await poke(q.ws); await log(q.ws, "info", platform, `Connected as ${label}`);
  };
  f.post("/v1/connect/discord", async q => {
    need(q, "connect"); const b = z.object({ token: z.string().trim().min(50).max(120).regex(/^[\w.\-]+$/), guild: snow.optional() }).parse(q.body);
    const me = await discord<{ id: string; username: string; bot?: boolean }>(b.token, "/users/@me"); if (!me.bot) throw new No(400, "Use a bot token, never your own account's.");
    const guilds = await discord<{ id: string; name: string }[]>(b.token, "/users/@me/guilds"), invite = `https://discord.com/oauth2/authorize?client_id=${me.id}&scope=bot&permissions=${BOT_NEEDS}`;
    const g = guilds.find(x => x.id === b.guild) ?? (guilds.length === 1 ? guilds[0] : undefined);
    if (!g) return { invite, guilds: guilds.map(({ id, name }) => ({ id, name })) };
    await keep(q, "discord", { token: b.token }, `${me.username} in ${g.name}`, { guild: g.id }); return { ok: true, invite };
  });
  f.get("/v1/discord/rooms", async q => {
    const c = await db.connection.findUnique({ where: { ws_platform: { ws: q.ws, platform: "discord" } } }); if (!c) throw new No(404, "Discord isn't connected.");
    const { token } = unseal<{ token: string }>(c.secret, `${q.ws}:discord`), g = (c.meta as { guild: string }).guild, [ch, ro] = await Promise.all([discord<{ id: string; name: string; type: number }[]>(token, `/guilds/${g}/channels`), discord<{ id: string; name: string; managed: boolean }[]>(token, `/guilds/${g}/roles`)]);
    return { text: ch.filter(x => x.type === 0 || x.type === 5).map(({ id, name }) => ({ id, name })), folders: ch.filter(x => x.type === 4).map(({ id, name }) => ({ id, name })), roles: ro.filter(x => x.id !== g && !x.managed).map(({ id, name }) => ({ id, name })) };
  });
  f.put("/v1/discord/meta", async q => { need(q, "bot"); const opt = snow.or(z.literal("")).optional(), b = z.object({ chat: opt, notify: opt, clips: opt, tickets: opt, staff: opt }).parse(q.body), c = await db.connection.findUniqueOrThrow({ where: { ws_platform: { ws: q.ws, platform: "discord" } } }); await db.connection.update({ where: { id: c.id }, data: { meta: { ...(c.meta as object), ...b } } }); await poke(q.ws); return { ok: true }; });
  f.post("/v1/discord/tickets/panel", async q => { need(q, "bot"); await queueOut({ do: "ticketPanel", ws: q.ws, channel: z.object({ channel: snow }).parse(q.body).channel }); return { ok: true }; });
  f.get("/v1/tickets", async q => db.ticket.findMany({ where: { ws: q.ws }, orderBy: { at: "desc" }, take: 60 }));
  f.get("/v1/rolemenus", async q => db.roleMenu.findMany({ where: { ws: q.ws } }));
  f.post("/v1/rolemenus", async q => { need(q, "bot"); const b = z.object({ channelId: snow, title: z.string().trim().min(1).max(200), roles: z.array(z.object({ id: snow, label: z.string().trim().min(1).max(80) })).min(1).max(25) }).parse(q.body), m = await db.roleMenu.create({ data: { ...b, ws: q.ws } }); await queueOut({ do: "menu", ws: q.ws, id: m.id }); return m; });
  f.delete("/v1/rolemenus/:id", async q => { need(q, "bot"); await db.roleMenu.deleteMany({ where: { id: one(q), ws: q.ws } }); return { ok: true }; });

  f.post("/v1/connect/:p/start", async q => {
    need(q, "connect"); const p = z.enum(["twitch", "youtube"]).parse((q.params as { p: string }).p), app = z.object({ clientId: z.string().trim().min(10).max(200).regex(/^[\w.\-]+$/), clientSecret: z.string().trim().max(200).default("") }).parse(q.body);
    if (p === "youtube" && !app.clientSecret) throw new No(400, "YouTube needs the Client secret too.");
    let c; try { c = await startCode(p, app); } catch (e) { throw new No(400, (e as Error).message); }
    await put(`code:${q.ws}:${p}`, seal({ app, device: c.device }, `${q.ws}:${p}:code`), 1800); return { code: c.code, url: c.url, every: c.every, until: c.until };
  });
  f.post("/v1/connect/:p/check", async q => {
    need(q, "connect"); const p = z.enum(["twitch", "youtube"]).parse((q.params as { p: string }).p), key = `code:${q.ws}:${p}`, kept = await get<string>(key); if (!kept) throw new No(410, "That code ran out. Start again.");
    const { app, device } = unseal<{ app: App; device: string }>(kept, `${q.ws}:${p}:code`); let t; try { t = await checkCode(p, app, device); } catch (e) { await drop(key); throw new No(400, (e as Error).message); }
    if (!t) return { waiting: true };
    const h = { Authorization: `Bearer ${t.access}`, ...(p === "twitch" ? { "Client-Id": app.clientId } : {}) }, r = await fetch(p === "twitch" ? "https://api.twitch.tv/helix/users" : "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", { headers: h, signal: AbortSignal.timeout(15000) }), d = await r.json().catch(() => ({})) as { data?: { id: string; login: string; display_name: string }[]; items?: { id: string; snippet: { title: string } }[]; error?: { message?: string } };
    const tw = d.data?.[0], yt = d.items?.[0]; if (!tw && !yt) throw new No(400, d.error?.message ?? (p === "youtube" ? "That Google account has no YouTube channel." : "Twitch didn't say who that is."));
    await drop(key); await keep(q, p, { ...app, ...t }, tw ? tw.display_name : yt!.snippet.title, tw ? { id: tw.id, login: tw.login } : { id: yt!.id, name: yt!.snippet.title }); return { ok: true };
  });
  f.put("/v1/connections/:p", async q => { need(q, "connect"); const enabled = z.object({ enabled: z.boolean() }).parse(q.body).enabled; await db.connection.updateMany({ where: { ws: q.ws, platform: (q.params as { p: string }).p }, data: { enabled, status: enabled ? "connecting" : "off", error: "" } }); await poke(q.ws); return { ok: true }; });
  f.delete("/v1/connections/:p", async q => {
    need(q, "connect"); const platform = (q.params as { p: string }).p, c = await db.connection.findFirst({ where: { ws: q.ws, platform } }); if (!c) return { ok: true };
    try { const s = unseal<App & { access?: string }>(c.secret, `${q.ws}:${platform}`); if (s.access) await fetch(platform === "twitch" ? "https://id.twitch.tv/oauth2/revoke" : "https://oauth2.googleapis.com/revoke", { method: "POST", body: new URLSearchParams({ token: s.access, client_id: s.clientId }), signal: AbortSignal.timeout(8000) }); } catch { /* the keys are deleted here either way */ }
    await db.connection.delete({ where: { id: c.id } }); await poke(q.ws); return { ok: true };
  });

  // people
  f.get("/v1/members", async q => { need(q, "bot"); return db.member.findMany({ where: { ws: q.ws } }); });
  f.put("/v1/members/:user", async q => {
    if (q.role !== "owner") throw new No(403, "Only the owner can give roles."); const userId = z.string().regex(/^[\w\-]{1,60}$/).parse((q.params as { user: string }).user); if (userId === q.ws) throw new No(400, "That's you.");
    const b = z.object({ role: z.enum(["administrator", "moderator", "editor", "member"]), grants: z.partialRecord(z.enum(PERMS), z.boolean()).default({}) }).parse(q.body);
    return db.member.upsert({ where: { ws_userId: { ws: q.ws, userId } }, create: { ...b, ws: q.ws, userId, name: `${q.who.name}'s SuluBot`.slice(0, 100) }, update: b });
  });
  f.delete("/v1/members/:user", async q => { if (q.role !== "owner") throw new No(403, "Only the owner can do that."); await db.member.deleteMany({ where: { ws: q.ws, userId: (q.params as { user: string }).user } }); return { ok: true }; });

  return f;
}
