/** SuluBot's own web address. It is not reachable from the internet: only SuluClip talks to it, and every request must
 *  carry SuluClip's signature. Who is asking comes from inside that signature. */
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { z, ZodError } from "zod";
import { Actions, Conditions, runs, Trigger } from "../automation/automations.js";
import { approve, clipDone, decline } from "../clip-events/clips.js";
import { ask, type ClipRow, type ClipStatus } from "../clip-events/suluclip.js";
import { BUILT, clipper, forWhom, missing, MOST, NAME, on, reserved } from "../commands/commands.js";
import { queue, step } from "../commands/songs.js";
import { db } from "../database/client.js";
import { draw } from "../giveaways/giveaways.js";
import { change } from "../loyalty/points.js";
import { OVERLAYS, overlays, stream } from "../overlays/overlays.js";
import { newToken, sha, verify } from "../security/crypto.js";
import { log } from "../security/log.js";
import { PERMS, permsOf, ROLES, type Perm, type Role } from "../security/perms.js";
import { BOT, ME } from "../youtube/client.js";
import { shared, youtube } from "../youtube/routes.js";
import { count, drop, get, listen, live, once, poke, publish, queueOut, queueWork, recent, redis } from "./bus.js";
import { env } from "./config.js";
import { No } from "./no.js";
import { role, saveSettings, settings } from "./settings.js";
import { fromNightbot } from "./text.js";
import { YT } from "./types.js";

interface Who { id: string; name: string; admin: boolean; /** who set SuluClip up; only told for the other accounts */ owner?: string }
declare module "fastify" { interface FastifyRequest { raw_: string; who: Who; ws: string; may: Set<Perm>; role: Role } }
const id = z.string().uuid(), word = z.string().trim().toLowerCase().transform(x => x.replace(/^[!?.$]/, "")).pipe(z.string().regex(NAME, "letters, numbers, - and _ only"));
const Cmd = z.object({ name: word, aliases: z.array(word).max(10).default([]), reply: z.string().trim().min(1).max(2000), random: z.boolean().default(false), role: role.default("everyone"),
  cooldown: z.number().int().min(0).max(3600).default(5), userCooldown: z.number().int().min(0).max(3600).default(10), enabled: z.boolean().default(true) })
  .refine(c => ![c.name, ...c.aliases].some(reserved), { message: "belongs to SuluBot, take another name", path: ["name"] });
const Tim = z.object({ name: z.string().trim().min(1).max(60), messages: z.array(z.string().trim().min(1).max(200)).min(1).max(20), everyMin: z.number().int().min(5).max(1440).default(15), minLines: z.number().int().min(0).max(1000).default(5), random: z.boolean().default(false), enabled: z.boolean().default(true) });
const Auto = z.object({ name: z.string().trim().min(1).max(60), trigger: Trigger, conditions: Conditions.prefault({}), actions: Actions, cooldown: z.number().int().min(1).max(86400).default(10), enabled: z.boolean().default(true) });
const Give = z.object({ title: z.string().trim().min(1).max(100), keyword: z.string().trim().toLowerCase().min(2).max(40), cost: z.number().int().min(0).max(100000).default(0), minutes: z.number().int().min(0).max(1440).default(0) });
/** One command from a file: SuluBot's own export, or the shape Nightbot's API gives. */
const LEVELS: Record<string, string> = { admin: "owner", owner: "owner", moderator: "moderator", regular: "regular", subscriber: "member", everyone: "everyone" };
export function imported(x: unknown): z.infer<typeof Cmd> {
  const o = z.record(z.string(), z.unknown()).parse(x), n = (v: unknown, d: number) => Math.max(0, Math.min(3600, Math.round(Number(v ?? d)) || 0));
  return Cmd.parse("message" in o ? { name: o.name, reply: fromNightbot(String(o.message)), role: LEVELS[String(o.userLevel ?? "everyone")] ?? "moderator", cooldown: n(o.coolDown, 5), userCooldown: 0 }
    : { ...o, cooldown: n(o.cooldown, 5), userCooldown: n(o.userCooldown, 10) });
}
const big = <T extends { id: bigint }>(rows: T[]) => rows.map(r => ({ ...r, id: String(r.id) }));

export async function buildApi(): Promise<FastifyInstance> {
  const f = Fastify({ logger: false, bodyLimit: 512 * 1024 });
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
    if (await count(60, "api", w.id) > 400) throw new No(429, "Too many requests. Wait a minute.");
    q.who = w; q.ws = String((q.query as Record<string, string>).ws || w.id);
    if (q.ws === w.id) { q.role = "owner"; q.may = permsOf("owner"); return; }
    const m = await db.member.findUnique({ where: { ws_userId: { ws: q.ws, userId: w.id } } });
    if (!m) throw new No(404, "No such workspace.");                       // the same answer whether it exists or not
    q.role = m.role as Role; q.may = permsOf(q.role, m.grants as Partial<Record<Perm, boolean>>);
  });
  // every change is written down: who, and what kind. Never what was typed.
  f.addHook("onResponse", async (q, r) => { if (q.method !== "GET" && r.statusCode < 400 && q.who && !/\/(chat|connect|connections|join|leave|moderator|leftovers)(\/|\?|$)/.test(q.url)) await log(q.ws, "info", "audit", `${q.who.name}: ${{ POST: "added or ran", PUT: "changed", DELETE: "removed" }[q.method] ?? q.method} ${q.url.split("?")[0]!.replace("/v1/", "").replace(/\/?[0-9a-f]{8}-[0-9a-f-]{27}/, "")}`); });
  const need = (q: FastifyRequest, p: Perm) => { if (!q.may.has(p)) throw new No(403, "You don't have permission for that."); };
  const one = (q: FastifyRequest) => id.parse((q.params as { id: string }).id);

  f.post("/internal/events", async q => { const b = q.body as ClipRow & { type: string; ws: string }; if (b.type === "clip_ready" && b.ws) await clipDone(b.ws, b); return { ok: true }; });
  overlays(f); youtube(f, need);
  f.get("/v1/live", (q, r) => {
    const mine = q.ws === q.who.id;
    stream(r, async send => { for (const m of await recent(q.ws)) send({ type: "chat", ...m, old: true }); return listen(`live:${q.ws}`, m => { const e = JSON.parse(m); if (e.type !== "bridge" && (e.type !== "log" || q.may.has("bot"))) send(e); }); },
      async () => mine || !!await db.member.findUnique({ where: { ws_userId: { ws: q.ws, userId: q.who.id } } }));
  });

  // ---- the dashboard
  f.get("/v1/me", async q => ({ shared: !!await shared(q), own: !!await db.connection.count({ where: { ws: q.who.id, platform: ME } }), ws: q.ws, role: q.role, perms: [...q.may], all: PERMS, roles: ROLES, kinds: OVERLAYS,
    workspaces: [{ ws: q.who.id, name: "Mine", role: "owner" }, ...(await db.member.findMany({ where: { userId: q.who.id } })).map(m => ({ ws: m.ws, name: m.name, role: m.role }))] }));
  f.get("/v1/overview", async q => {
    const since = new Date(Date.now() - 86400000), from = new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10), [conns, days, waiting, review, viewers, events, ai, clip, now] = await Promise.all([db.connection.findMany({ where: { ws: q.ws, platform: { in: [ME, BOT] } } }), db.dayStat.findMany({ where: { ws: q.ws, platform: YT, day: { gte: from } }, orderBy: { day: "asc" } }),
      db.clipRequest.count({ where: { ws: q.ws, status: "ready", review: "waiting" } }), db.modLog.count({ where: { ws: q.ws, state: "waiting" } }), db.viewer.count({ where: { ws: q.ws, platform: YT, lastAt: { gte: since } } }), db.streamEvent.findMany({ where: { ws: q.ws, platform: YT }, orderBy: { id: "desc" }, take: 30 }), db.aiUse.findUnique({ where: { ws_day: { ws: q.ws, day: new Date().toISOString().slice(0, 10) } } }), ask<ClipStatus>("status", q.ws, {}, 4000).catch(() => null), live(q.ws)]);
    const me = conns.find(c => c.platform === ME), bot = conns.find(c => c.platform === BOT);
    return { me: me && { id: (me.meta as { id?: string } | null)?.id ?? "", label: me.label, status: me.status, note: me.error }, bot: bot && { label: bot.label }, joined: !!me?.enabled, live: now, days, waiting, review, viewers, events: big(events), ai: { today: ai?.count ?? 0, tokens: ai?.tokens ?? 0 }, suluclip: clip, obs: await get(`bridge:${q.ws}`) };
  });
  f.get("/v1/analytics", async q => {
    const from = new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10), [days, own, built, people, events] = await Promise.all([db.dayStat.findMany({ where: { ws: q.ws, platform: YT, day: { gte: from } }, orderBy: { day: "asc" } }), db.command.findMany({ where: { ws: q.ws, uses: { gt: 0 } }, orderBy: { uses: "desc" }, take: 15, select: { name: true, uses: true } }), db.builtinUse.findMany({ where: { ws: q.ws }, orderBy: { uses: "desc" }, take: 15, select: { name: true, uses: true } }),
      db.viewer.findMany({ where: { ws: q.ws, platform: YT }, orderBy: { messages: "desc" }, take: 10, select: { name: true, messages: true, activeSec: true } }), db.streamEvent.groupBy({ by: ["kind"], where: { ws: q.ws, platform: YT, at: { gte: new Date(Date.now() - 14 * 86400000) } }, _count: true })]);
    return { days, commands: [...own, ...built].sort((a, b) => b.uses - a.uses).slice(0, 15), people, events: events.map(e => ({ kind: e.kind, n: e._count })) };
  });
  f.get("/v1/settings", async q => settings(q.ws));
  f.put("/v1/settings", async q => {
    const b = z.record(z.string(), z.unknown()).parse(q.body); need(q, Object.keys(b).every(k => k === "ai") ? "ai" : Object.keys(b).every(k => k === "countdown" || k === "overlayText") ? "obs" : "bot");
    if (q.role !== "owner" && b.clips && typeof b.clips === "object") b.clips = Object.fromEntries(Object.entries(b.clips).filter(([k]) => k !== "who" && k !== "invited"));      // only the owner decides who may clip
    const s = await saveSettings(q.ws, b); await poke(q.ws);
    if (b.countdown) await publish(q.ws, { type: "countdown", ...s.countdown });
    if (b.overlayText !== undefined) await publish(q.ws, { type: "text", text: s.overlayText, at: Date.now(), stay: true });
    return s;
  });

  // simple lists: see, add, change, remove
  const list = <T extends z.ZodType<object>>(name: string, t: { findMany(a: object): Promise<object[]>; create(a: object): Promise<object>; updateMany(a: object): Promise<{ count: number }>; deleteMany(a: object): Promise<{ count: number }>; count(a: object): Promise<number> }, shape: T, perm: Perm, max: number, extra: (q: FastifyRequest) => object = () => ({}), show = (x: object): object => x) => {
    f.get(`/v1/${name}`, async q => (await t.findMany({ where: { ws: q.ws }, orderBy: { name: "asc" }, take: max })).map(show));
    f.post(`/v1/${name}`, async q => { need(q, perm); const data = shape.parse(q.body); if (await t.count({ where: { ws: q.ws } }) >= max) throw new No(400, `${max} is the most you can have.`); return t.create({ data: { ...data, ...extra(q), ws: q.ws } }); });
    f.put(`/v1/${name}/:id`, async q => { need(q, perm); const data = shape.parse(q.body), n = await t.updateMany({ where: { id: one(q), ws: q.ws }, data }); if (!n.count) throw new No(404, "That isn't there any more."); return { ok: true }; });
    f.delete(`/v1/${name}/:id`, async q => { need(q, perm); await t.deleteMany({ where: { id: one(q), ws: q.ws } }); return { ok: true }; });
  };
  const any = (x: unknown) => x as Parameters<typeof list>[1];
  list("commands", any(db.command), Cmd, "bot", MOST, q => ({ by: q.who.name })); list("timers", any(db.timer), Tim, "bot", 50); list("automations", any(db.automation), Auto, "auto", 100, undefined, a => ({ ...a, works: runs(a as { trigger: unknown; actions: unknown }) }));
  f.get("/v1/defaults", async q => { const s = await settings(q.ws), uses = await db.builtinUse.findMany({ where: { ws: q.ws } }); return Object.entries(BUILT).map(([name, b]) => ({ name, help: b.help, group: b.group, on: s.cmds[name]?.on ?? true, works: on(name, s), missing: missing(name, s), role: forWhom(name, s), cool: s.cmds[name]?.cool ?? b.cool ?? 0, uses: uses.find(u => u.name === name)?.uses ?? 0 })); });
  f.put("/v1/defaults/:name", async q => { need(q, "bot"); const name = (q.params as { name: string }).name; if (!Object.hasOwn(BUILT, name)) throw new No(404, "There is no such command."); const b = z.object({ on: z.boolean().optional(), role: role.optional(), cool: z.number().int().min(0).max(3600).optional() }).parse(q.body), s = await settings(q.ws); await saveSettings(q.ws, { cmds: { [name]: { ...s.cmds[name], ...b } } }); await poke(q.ws); return { ok: true }; });
  f.get("/v1/export", async q => ({ sulubot: 1, commands: (await db.command.findMany({ where: { ws: q.ws }, orderBy: { name: "asc" } })).map(({ id: _, ws: __, uses: ___, by: ____, ...c }) => c), timers: (await db.timer.findMany({ where: { ws: q.ws }, orderBy: { name: "asc" } })).map(t => ({ name: t.name, messages: t.messages, everyMin: t.everyMin, minLines: t.minLines, random: t.random, enabled: t.enabled })) }));
  f.post("/v1/import", async q => {
    need(q, "bot"); const b = z.object({ commands: z.array(z.unknown()).max(1000).default([]), timers: z.array(z.unknown()).max(100).default([]) }).parse(q.body), skipped: string[] = []; let added = 0;
    for (const x of b.commands) try { const c = imported(x); if (await db.command.count({ where: { ws: q.ws } }) >= MOST) { skipped.push(`${c.name}: ${MOST} is the most`); continue; } await db.command.create({ data: { ...c, ws: q.ws, by: "import" } }); added++; } catch (e) { skipped.push(`${String((x as { name?: string })?.name ?? "?").slice(0, 40)}: ${(e as { code?: string }).code === "P2002" ? "is there already" : e instanceof ZodError ? e.issues[0]?.message ?? "isn't valid" : (e as Error).message}`); }
    for (const x of b.timers) try { const t = Tim.parse(x); if (await db.timer.count({ where: { ws: q.ws } }) >= 50) { skipped.push(`${t.name}: 50 is the most`); continue; } if (await db.timer.count({ where: { ws: q.ws, name: t.name } })) { skipped.push(`${t.name}: is there already`); continue; } await db.timer.create({ data: { ...t, ws: q.ws } }); added++; } catch { skipped.push(`${String((x as { name?: string })?.name ?? "?").slice(0, 40)}: isn't valid`); }
    return { added, skipped };
  });
  f.get("/v1/quotes", async q => db.quote.findMany({ where: { ws: q.ws }, orderBy: { at: "asc" }, take: 1000 }));
  f.post("/v1/quotes", async q => { need(q, "bot"); if (await db.quote.count({ where: { ws: q.ws } }) >= 1000) throw new No(400, "1000 is the most you can have."); return db.quote.create({ data: { ws: q.ws, by: q.who.name, text: z.object({ text: z.string().trim().min(1).max(190) }).parse(q.body).text } }); });
  f.delete("/v1/quotes/:id", async q => { need(q, "bot"); await db.quote.deleteMany({ where: { ws: q.ws, id: one(q) } }); return { ok: true }; });

  // chat and moderation
  f.post("/v1/chat", async q => {
    need(q, "chat"); const { text } = z.object({ text: z.string().trim().min(1).max(200) }).parse(q.body);
    if (!await live(q.ws)) throw new No(409, "The bot isn't in a live chat right now."); if (!await once(1, "dashsend", q.ws, q.who.id)) throw new No(429, "One message a second.");
    await queueOut({ do: "send", ws: q.ws, text }); await log(q.ws, "info", "audit", `${q.who.name}: wrote in chat`); return { ok: true };
  });
  const What = z.enum(["remove", "timeout", "ban"]);
  const act = async (q: FastifyRequest, b: { do: z.infer<typeof What>; id: string; uid: string; name: string; text: string; seconds: number }) => {
    if (!await live(q.ws)) throw new No(409, "This only works while the bot is in your live chat."); if (b.do !== "remove" && !b.uid) throw new No(400, "Nobody was picked.");
    const r = await db.modLog.create({ data: { ws: q.ws, platform: YT, uid: b.uid, name: b.name, rule: `by ${q.who.name}`.slice(0, 80), action: b.do, text: b.text, msg: b.id } });
    if (b.id) await queueOut({ do: "remove", ws: q.ws, id: b.id }); if (b.do !== "remove") await queueOut({ do: b.do, ws: q.ws, uid: b.uid, seconds: b.seconds, log: String(r.id) });
    await publish(q.ws, { type: "mod", id: b.id, name: b.name, rule: `by ${q.who.name}`, action: b.do, gone: true, at: Date.now() }); return { ok: true };
  };
  f.post("/v1/chat/act", async q => { need(q, "chat"); return act(q, z.object({ do: What, id: z.string().max(200).default(""), uid: z.string().max(100).default(""), name: z.string().max(80).default(""), text: z.string().max(300).default(""), seconds: z.number().int().min(10).max(86400).default(300) }).parse(q.body)); });
  f.get("/v1/modlog", async q => big(await db.modLog.findMany({ where: { ws: q.ws, platform: YT, ...((q.query as { state?: string }).state === "waiting" ? { state: "waiting" } : {}) }, orderBy: { id: "desc" }, take: 100 })));
  const num = (q: FastifyRequest) => BigInt(z.string().regex(/^\d{1,18}$/).parse((q.params as { id: string }).id));
  f.post("/v1/modlog/:id/review", async q => {
    need(q, "chat"); const b = z.object({ do: z.enum(["allow", "remove", "timeout", "ban"]) }).parse(q.body), r = await db.modLog.findFirst({ where: { id: num(q), ws: q.ws, state: "waiting" } }); if (!r) throw new No(404, "Someone looked at that already.");
    if (b.do !== "allow") await act(q, { do: b.do, id: r.msg, uid: r.uid, name: r.name, text: r.text, seconds: (await settings(q.ws)).mod.timeoutSec });
    await db.modLog.updateMany({ where: { id: r.id, state: "waiting" }, data: { state: b.do === "allow" ? "allowed" : "done" } }); return { ok: true };
  });
  f.post("/v1/modlog/:id/undo", async q => { need(q, "chat"); const r = await db.modLog.findFirst({ where: { id: num(q), ws: q.ws, ref: { not: "" } } }); if (!r) throw new No(404, "That can't be undone here. Use YouTube Studio."); await queueOut({ do: "unban", ws: q.ws, ref: r.ref }); await db.modLog.update({ where: { id: r.id }, data: { ref: "", state: "undone" } }); return { ok: true }; });
  f.get("/v1/chatlog", async q => { const x = z.object({ find: z.string().max(60).default(""), before: z.string().regex(/^\d{1,18}$/).optional() }).parse(q.query); return big(await db.chatLog.findMany({ where: { ws: q.ws, ...(x.before ? { id: { lt: BigInt(x.before) } } : {}), ...(x.find ? { OR: [{ name: { contains: x.find, mode: "insensitive" } }, { text: { contains: x.find, mode: "insensitive" } }] } : {}) }, orderBy: { id: "desc" }, take: 100 })); });
  f.delete("/v1/chatlog", async q => { if (q.role !== "owner") throw new No(403, "Only the owner can do that."); await db.chatLog.deleteMany({ where: { ws: q.ws } }); return { ok: true }; });
  f.get("/v1/logs", async q => { need(q, "bot"); return big(await db.botLog.findMany({ where: { ws: q.ws }, orderBy: { id: "desc" }, take: 200 })); });

  // people, points, giveaways, songs
  f.get("/v1/viewers", async q => { const find = String((q.query as { find?: string }).find ?? "").slice(0, 60); return db.viewer.findMany({ where: { ws: q.ws, platform: YT, ...(find ? { name: { contains: find, mode: "insensitive" } } : {}) }, orderBy: [{ points: "desc" }, { messages: "desc" }], take: 100, select: { uid: true, name: true, points: true, messages: true, activeSec: true, lastAt: true } }); });
  const Person = z.object({ uid: z.string().min(1).max(100), name: z.string().max(80) });
  f.post("/v1/viewers/points", async q => { need(q, "bot"); const b = Person.extend({ delta: z.number().int().min(-1e6).max(1e6) }).parse(q.body); if (!await change(q.ws, b.uid, b.name, b.delta, `by ${q.who.name}`)) throw new No(400, "They don't have that many."); return { ok: true }; });
  f.get("/v1/regulars", async q => db.regular.findMany({ where: { ws: q.ws }, orderBy: { name: "asc" }, take: 1000 }));
  f.put("/v1/regulars", async q => { need(q, "chat"); const b = Person.extend({ blocked: z.boolean().default(false) }).parse(q.body), r = { name: b.name, blocked: b.blocked, by: q.who.name }; await db.regular.upsert({ where: { ws_uid: { ws: q.ws, uid: b.uid } }, create: { ws: q.ws, uid: b.uid, ...r }, update: r }); await drop(`who:${q.ws}:${b.uid}`); return { ok: true }; });
  f.post("/v1/regulars/remove", async q => { need(q, "chat"); const { uid } = Person.pick({ uid: true }).parse(q.body); await db.regular.deleteMany({ where: { ws: q.ws, uid } }); await drop(`who:${q.ws}:${uid}`); return { ok: true }; });
  f.get("/v1/giveaways", async q => { const g = await db.giveaway.findMany({ where: { ws: q.ws }, orderBy: { createdAt: "desc" }, take: 30 }); const n = await db.entry.groupBy({ by: ["giveawayId"], where: { giveawayId: { in: g.map(x => x.id) } }, _count: true }); return g.map(x => ({ ...x, entries: n.find(y => y.giveawayId === x.id)?._count ?? 0 })); });
  f.post("/v1/giveaways", async q => { need(q, "bot"); const { minutes, ...b } = Give.parse(q.body); if (await db.giveaway.findFirst({ where: { ws: q.ws, status: "open", keyword: b.keyword } })) throw new No(409, "An open giveaway uses that word already."); return db.giveaway.create({ data: { ...b, ws: q.ws, endsAt: minutes ? new Date(Date.now() + minutes * 60000) : null } }); });
  f.post("/v1/giveaways/:id/draw", async q => {
    need(q, "bot"); const g = await db.giveaway.findFirst({ where: { id: one(q), ws: q.ws } }); if (!g) throw new No(404, "That isn't there any more.");
    const w = await draw(q.ws, g.id); if (!w) throw new No(400, "Nobody is left to win.");
    if (await live(q.ws)) await queueOut({ do: "send", ws: q.ws, text: `🎉 ${w.name} won "${g.title}"!` }); return w;
  });
  f.delete("/v1/giveaways/:id", async q => { need(q, "bot"); await db.giveaway.updateMany({ where: { id: one(q), ws: q.ws, status: "open" }, data: { status: "cancelled" } }); return { ok: true }; });
  f.get("/v1/songs", async q => ({ list: await queue(q.ws), player: !!await get(`songs:${q.ws}`) }));
  f.post("/v1/songs/skip", async q => { need(q, "chat"); await step(q.ws, true); return { ok: true }; });
  f.delete("/v1/songs/:id", async q => { need(q, "chat"); await db.song.updateMany({ where: { id: one(q), ws: q.ws, status: "waiting" }, data: { status: "removed" } }); return { ok: true }; });

  // clips and highlights
  // who may make clips: only the owner invites
  f.put("/v1/clippers", async q => { if (q.role !== "owner") throw new No(403, "Only the owner can invite people."); const p = Person.parse(q.body); if (!await clipper(q.ws, p, true)) throw new No(400, "200 people is the most."); await poke(q.ws); return { ok: true }; });
  f.post("/v1/clippers/remove", async q => { if (q.role !== "owner") throw new No(403, "Only the owner can do that."); await clipper(q.ws, { uid: Person.pick({ uid: true }).parse(q.body).uid, name: "" }, false); await poke(q.ws); return { ok: true }; });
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
  const Set_ = z.record(z.string(), z.union([z.string().max(200), z.number(), z.boolean()]));
  f.get("/v1/overlays", async q => (await db.overlay.findMany({ where: { ws: q.ws, revokedAt: null }, orderBy: { createdAt: "asc" } })).map(({ tokenHash: _, ...o }) => o));
  f.post("/v1/overlays", async q => {
    need(q, "obs"); const b = z.object({ name: z.string().trim().min(1).max(60), kind: z.enum([...OVERLAYS, "bridge"]), settings: Set_.default({}) }).parse(q.body);
    if (b.kind === "bridge" && q.role !== "owner") throw new No(403, "Only the owner can connect OBS.");
    if (await db.overlay.count({ where: { ws: q.ws, revokedAt: null } }) >= 40) throw new No(400, "40 is the most you can have.");
    const token = newToken(), { tokenHash: _, ...o } = await db.overlay.create({ data: { ...b, ws: q.ws, tokenHash: sha(token) } }); return { ...o, token };          // shown this once; only its fingerprint is kept
  });
  f.put("/v1/overlays/:id", async q => { need(q, "obs"); const b = z.object({ name: z.string().trim().min(1).max(60), settings: Set_ }).parse(q.body); await db.overlay.updateMany({ where: { id: one(q), ws: q.ws, kind: { not: "bridge" } }, data: b }); return { ok: true }; });
  f.delete("/v1/overlays/:id", async q => { need(q, "obs"); const oid = one(q); await db.overlay.updateMany({ where: { id: oid, ws: q.ws }, data: { revokedAt: new Date() } }); await publish(q.ws, { type: "revoked", id: oid }); return { ok: true }; });
  f.post("/v1/overlays/test", async q => { need(q, "obs"); await publish(q.ws, { type: "test", at: Date.now() }); return { ok: true }; });                     // says TEST on stream, and is counted nowhere
  f.post("/v1/obs/replay", async q => { need(q, "clip"); if (!await get(`bridge:${q.ws}`)) throw new No(409, "OBS isn't connected."); await publish(q.ws, { type: "bridge", do: "saveReplay", req: "" }); return { ok: true }; });
  f.post("/v1/obs/stream", async q => {
    if (q.role !== "owner" || !q.may.has("obs")) throw new No(403, "Only the owner can start or stop the stream.");
    const b = z.object({ do: z.enum(["start", "stop"]), sure: z.literal(true) }).parse(q.body); if (!await get(`bridge:${q.ws}`)) throw new No(409, "OBS isn't connected.");
    await publish(q.ws, { type: "bridge", do: b.do === "start" ? "startStream" : "stopStream", req: "" }); await log(q.ws, "info", "obs", `${q.who.name} asked OBS to ${b.do} the stream`); return { ok: true };
  });

  // the team
  f.get("/v1/members", async q => { need(q, "bot"); return db.member.findMany({ where: { ws: q.ws } }); });
  f.put("/v1/members/:user", async q => {
    if (q.role !== "owner") throw new No(403, "Only the owner can give roles."); const userId = z.string().regex(/^[\w\-]{1,60}$/).parse((q.params as { user: string }).user); if (userId === q.ws) throw new No(400, "That's you.");
    const b = z.object({ role: z.enum(["administrator", "moderator", "editor", "member"]), grants: z.partialRecord(z.enum(PERMS), z.boolean()).default({}) }).parse(q.body);
    return db.member.upsert({ where: { ws_userId: { ws: q.ws, userId } }, create: { ...b, ws: q.ws, userId, name: `${q.who.name}'s SuluBot`.slice(0, 100) }, update: b });
  });
  f.delete("/v1/members/:user", async q => { if (q.role !== "owner") throw new No(403, "Only the owner can do that."); await db.member.deleteMany({ where: { ws: q.ws, userId: (q.params as { user: string }).user } }); return { ok: true }; });
  return f;
}
