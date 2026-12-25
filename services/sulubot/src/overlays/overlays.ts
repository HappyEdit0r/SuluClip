/** What OBS and the OBS bridge listen to. Each opens with a secret of its own that can be switched off, and hears only
 *  what its kind needs: a chat overlay never learns about moderation, logs or settings. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { get, listen, live, publish, put } from "../core/bus.js";
import { No } from "../core/no.js";
import { settings } from "../core/settings.js";
import { now, step } from "../commands/songs.js";
import { db } from "../database/client.js";
import { top } from "../loyalty/points.js";
import { sha } from "../security/crypto.js";

export const OVERLAYS = ["chat", "superchat", "sticker", "member", "alerts", "countdown", "uptime", "giveaway", "leaderboard", "clip", "progress", "song", "text"] as const;
const HEARS: Record<string, string[]> = { chat: ["chat", "mod"], superchat: ["event"], sticker: ["event"], member: ["event"], alerts: ["event"], countdown: ["countdown"], uptime: [], clip: ["clip"], progress: ["clip"], giveaway: ["giveaway", "winner"], leaderboard: [], text: ["text"], song: ["song"] };
const KINDS: Record<string, string[]> = { superchat: ["superchat"], sticker: ["supersticker"], member: ["member", "milestone", "gift"], alerts: ["superchat", "supersticker", "member", "milestone", "gift", "jewels", "online"] };

export const stream = (r: FastifyReply, start: (send: (e: unknown) => void) => Promise<() => void>, still: () => Promise<boolean>) => {
  r.hijack(); const w = r.raw; w.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" }); w.write(":\n\n");
  let end = () => {}, gone = false; const send = (e: unknown) => { if (!gone && w.writableLength < 1e6) w.write(`data: ${JSON.stringify(e)}\n\n`); };
  const beat = setInterval(async () => { w.write(":\n\n"); if (!await still().catch(() => true)) w.end(); }, 20000);
  w.on("close", () => { gone = true; clearInterval(beat); end(); });
  void start(send).then(x => { end = x; if (gone) x(); }, () => w.end());
};
export function overlays(f: FastifyInstance) {
  const byToken = async (q: FastifyRequest, kind: "overlay" | "bridge") => { const o = await db.overlay.findUnique({ where: { tokenHash: sha(String(q.headers["x-sb-token"] ?? "")) } }); if (!o || o.revokedAt || (kind === "bridge") !== (o.kind === "bridge")) throw new No(404, "That link was switched off."); return o; };
  const works = (oid: string) => async () => !(await db.overlay.findUnique({ where: { id: oid } }))?.revokedAt;
  f.get("/overlay/live", async (q, r) => {
    const o = await byToken(q, "overlay"), hears = HEARS[o.kind] ?? [], every = { leaderboard: 15000, uptime: 15000, song: 20000 }[o.kind];
    stream(r, async send => {
      const s = await settings(o.ws); send({ type: "hello", kind: o.kind, settings: o.settings, countdown: s.countdown, text: s.overlayText });
      const again = async () => {
        if (o.kind === "leaderboard") send({ type: "points", name: s.points.name, top: (await top(o.ws, 10)).map(v => ({ name: v.name, points: v.points })) });
        if (o.kind === "uptime") { const l = await live(o.ws); send({ type: "uptime", start: l?.start ?? 0 }); }
        if (o.kind === "song") { await put(`songs:${o.ws}`, 1, 45); await step(o.ws); }
      };
      await again(); if (o.kind === "song") send(await now(o.ws));
      if (o.kind === "clip") { const c = await db.clipRequest.findFirst({ where: { ws: o.ws, review: "approved", url: { not: "" } }, orderBy: { at: "desc" } }); if (c) send({ type: "clip", status: "shared", title: c.title, url: c.url, seconds: c.length }); }
      const t = every ? setInterval(() => void again().catch(() => {}), every) : null;
      const off = await listen(`live:${o.ws}`, m => {
        const e = JSON.parse(m) as Record<string, unknown>;
        if (e.type === "revoked" && e.id === o.id) return r.raw.end();
        if (e.type === "test" && KINDS[o.kind]) return send(e);
        if (!hears.includes(String(e.type)) || (o.kind === "clip" && e.status !== "shared") || (e.type === "event" && !KINDS[o.kind]?.includes(String(e.kind)))) return;
        if (e.type === "chat") { const { uid: _, ...x } = e; return send(x); }
        if (e.type === "mod") return void (e.gone && send({ type: "mod", id: e.id }));
        send(e);
      });
      return () => { off(); if (t) clearInterval(t); };
    }, works(o.id));
  });
  f.get("/bridge/live", async (q, r) => {
    const o = await byToken(q, "bridge"), key = `bridge:${o.ws}`; await put(key, { at: Date.now() }, 60);
    stream(r, async send => { send({ type: "hello", stream: (o.settings as { stream?: boolean }).stream === true }); return listen(`live:${o.ws}`, m => { const e = JSON.parse(m); if (e.type === "revoked" && e.id === o.id) return r.raw.end(); if (e.type === "bridge") send(e); }); },
      async () => { await put(key, { ...await get<object>(key), at: Date.now() }, 60); return works(o.id)(); });
  });
  f.post("/bridge/report", async q => {
    const o = await byToken(q, "bridge"), b = z.object({ req: z.string().max(60).default(""), ok: z.boolean(), note: z.string().max(300).default(""), status: z.record(z.string(), z.unknown()).optional() }).parse(q.body);
    if (b.status) await put(`bridge:${o.ws}`, { at: Date.now(), ...b.status }, 60);
    if (b.req) { await db.clipRequest.updateMany({ where: { id: b.req, ws: o.ws, status: "obs" }, data: b.ok ? { status: "saved", error: "", title: `Saved by OBS: ${b.note}`.slice(0, 200) } : { status: "failed", error: b.note || "OBS couldn't save it." } }); await publish(o.ws, { type: "clip", id: b.req, status: b.ok ? "saved" : "failed" }); }
    await publish(o.ws, { type: "obs", ok: b.ok, note: b.note, at: Date.now() }); return { ok: true };
  });
}
