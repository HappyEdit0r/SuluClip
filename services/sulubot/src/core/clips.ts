/** Clip requests from chat, from the ask to the shared link. */
import { db } from "../db/client.js";
import { happened } from "./automations.js";
import { get, once, publish, queueOut, queueWork } from "./bus.js";
import { log } from "./log.js";
import { settings } from "./settings.js";
import { ask, Refused, type ClipRow } from "./suluclip.js";
import { today } from "./text.js";
import type { Platform } from "./types.js";

const tell = (r: { ws: string; platform: string }, text: string) => r.platform ? queueOut({ do: "send", ws: r.ws, platforms: [r.platform as Platform], text }) : null;

export async function makeClip(ws: string, id: string) {
  const r = await db.clipRequest.findFirst({ where: { id, ws, status: "waiting" } }); if (!r) return;
  try {
    const d = await ask<{ job: string }>("clip", ws, { platform: r.platform, seconds: r.seconds, req: r.id });
    await db.clipRequest.update({ where: { id }, data: { status: "making", job: d.job } });
    await db.dayStat.updateMany({ where: { ws, day: today(), platform: r.platform }, data: { clips: { increment: 1 } } });
    await publish(ws, { type: "clip", id, status: "making", name: r.name, seconds: r.seconds });
    await tell(r, `@${r.name} clipping the last ${r.seconds} seconds ✂️`);
  } catch (e) {
    if (e instanceof Refused && (e.status === 0 || e.status >= 500)) throw e;                  // SuluClip is restarting: tried again
    const why = (e as Error).message, obs = e instanceof Refused && e.status === 409 && await get(`bridge:${ws}`);
    if (obs) {                                                                                // nothing recorded here, but OBS is connected
      await publish(ws, { type: "bridge", do: "saveReplay", req: id });
      await db.clipRequest.update({ where: { id }, data: { status: "obs", error: "" } });
      return void await tell(r, `@${r.name} asked OBS to save the replay.`);
    }
    await db.clipRequest.update({ where: { id }, data: { status: "failed", error: why } });
    await publish(ws, { type: "clip", id, status: "failed", error: why });
    await tell(r, `@${r.name} ${why}`);
  }
}
/** SuluClip finished a clip (or gave up). Told twice, it still counts once. */
export async function clipDone(ws: string, c: ClipRow) {
  const s = await settings(ws);
  let r = c.req ? await db.clipRequest.findFirst({ where: { id: c.req, ws } }) : await db.clipRequest.findFirst({ where: { ws, job: c.job, clip: c.clip } });
  if (c.status === "error") {
    if (r && r.status !== "failed") { await db.clipRequest.update({ where: { id: r.id }, data: { status: "failed", error: c.error || "The clip couldn't be made." } }); await publish(ws, { type: "clip", id: r.id, status: "failed" }); await tell(r, `@${r.name} that clip couldn't be made.`); }
    return;
  }
  if (c.status !== "done" || r?.status === "ready") return;
  if (!r) {
    if (!s.announce.on || !s.announce.everyClip || !await once(86400, "newclip", ws, c.job, c.clip)) return;       // clips nobody asked for in chat: only when wanted
    r = await db.clipRequest.create({ data: { ws, platform: "", uid: "", name: "SuluClip", kind: "auto", seconds: c.seconds, status: "making", job: c.job } });
  }
  const won = await db.clipRequest.updateMany({ where: { id: r.id, status: { not: "ready" } }, data: { status: "ready", job: c.job, clip: c.clip, title: c.title.slice(0, 200), score: c.score, length: c.seconds, error: "", review: s.announce.on ? "waiting" : "none" } });
  if (!won.count) return;
  await publish(ws, { type: "clip", id: r.id, status: "ready", title: c.title, seconds: c.seconds });
  await happened({ ws, type: "clip_ready", name: r.name, title: c.title, amount: c.score });
  if (s.announce.on && !s.announce.needApproval) await approve(ws, r.id);
  else await tell(r, `@${r.name} your clip is ready and waits for a look ✅`);
}
/** Approved: only now does a link exist that people without an account can open. */
export async function approve(ws: string, id: string) {
  const n = await db.clipRequest.updateMany({ where: { id, ws, status: "ready", review: { in: ["waiting", "none"] } }, data: { review: "approved" } });
  if (n.count) await queueWork({ do: "announce", ws, id }, `announce-${id}`);
  return n.count > 0;
}
export async function announce(ws: string, id: string) {
  const r = await db.clipRequest.findFirst({ where: { id, ws, status: "ready", review: "approved" } }); if (!r || r.announcedAt) return;
  const url = r.url || (await ask<{ url: string }>("share", ws, { job: r.job, clip: r.clip })).url;
  await db.clipRequest.update({ where: { id }, data: { url } });
  // whoever sets the time sends it: two workers can't announce the same clip twice
  if (!(await db.clipRequest.updateMany({ where: { id, announcedAt: null }, data: { announcedAt: new Date() } })).count) return;
  const s = (await settings(ws)).announce, who = s.creator || r.name;
  for (const p of s.platforms) await queueOut(p === "discord"
    ? { do: "send", ws, platforms: ["discord"], channel: "clips", text: "", card: { title: "NEW CLIP READY", text: r.title, url, image: `${url}/cover.jpg`, color: 0xff8b33, fields: [{ name: "Creator", value: who }, { name: "Duration", value: `${r.length} seconds` }] } }
    : { do: "send", ws, platforms: [p], text: `New clip: ${r.title} ${url}` }, `said-${id}-${p}`);
  await publish(ws, { type: "clip", id, status: "shared", title: r.title, seconds: r.length, url });
  await log(ws, "info", "clips", `Shared "${r.title}"`);
}
export async function decline(ws: string, id: string) {
  const r = await db.clipRequest.findFirst({ where: { id, ws } }); if (!r) return false;
  if (r.url) await ask("unshare", ws, { job: r.job, clip: r.clip });
  await db.clipRequest.update({ where: { id }, data: { review: "declined", url: "" } });
  return true;
}
/** In case a "clip is ready" message got lost while something restarted. */
export async function chase() {
  const old = await db.clipRequest.findMany({ where: { status: { in: ["making", "obs"] } }, take: 200 });
  for (const ws of new Set(old.map(r => r.ws))) {
    const mine = old.filter(r => r.ws === ws && r.status === "making");
    try { for (const c of mine.length ? (await ask<{ clips: ClipRow[] }>("requests", ws, { reqs: mine.map(r => r.id) })).clips : []) await clipDone(ws, c); } catch { /* next time */ }
  }
  await db.clipRequest.updateMany({ where: { status: { in: ["waiting", "making", "obs"] }, at: { lt: new Date(Date.now() - 2 * 3600_000) } }, data: { status: "failed", error: "It took too long." } });
}
