/** Connecting the two channels, joining, leaving, and checking that it all works. */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { drop, get, live, poke, put } from "../core/bus.js";
import { No } from "../core/no.js";
import { saveSettings, settings } from "../core/settings.js";
import { db } from "../database/client.js";
import { seal, unseal } from "../security/crypto.js";
import { log } from "../security/log.js";
import type { Perm } from "../security/perms.js";
import { BOT, budget, COST, google, Google, ME, SEARCHES, type J } from "./client.js";
import { checkCode, Keyring, revoke, startCode, type App, type Tokens } from "./oauth.js";

const Which = z.enum([ME, BOT]), row = (ws: string, platform: string) => db.connection.findUnique({ where: { ws_platform: { ws, platform } } });
/** The owner's Google project, for the other accounts in their own workspace: they don't have to make one. It stays on the server; the page only hears that it is there. */
export async function shared(q: FastifyRequest): Promise<App | null> {
  if (q.ws !== q.who.id || q.who.admin || !q.who.owner || q.who.owner === q.who.id) return null;
  for (const p of [ME, BOT]) { const r = await row(q.who.owner, p); if (r) try { const s = unseal<App>(r.secret, `${r.ws}:${r.platform}`); if (s.clientId && s.clientSecret) return { clientId: s.clientId, clientSecret: s.clientSecret }; } catch { /* unreadable: as if it wasn't there */ } }
  return null;
}
const OLD = ["discord", "twitch"];                            // what SuluBot was before it was for YouTube only
export function youtube(f: FastifyInstance, need: (q: FastifyRequest, p: Perm) => void) {
  const which = (q: FastifyRequest) => Which.parse((q.params as { p: string }).p), say = (q: FastifyRequest, t: string) => log(q.ws, "info", "audit", `${q.who.name}: ${t}`);
  f.get("/v1/connections", async q => {
    const rows = await db.connection.findMany({ where: { ws: q.ws, platform: { in: [ME, BOT] } } }), me = rows.find(r => r.platform === ME), units: Record<string, unknown> = {};
    for (const r of rows) try { const { clientId } = unseal<App>(r.secret, `${q.ws}:${r.platform}`), b = budget(clientId), s = budget(clientId, SEARCHES, "search"); units[r.platform] = { used: await b.used(), max: b.max, searches: await s.used(), searchMax: SEARCHES }; } catch { /* shown without */ }
    const one = (p: string) => { const r = rows.find(x => x.platform === p); return r ? { label: r.label, status: r.status, note: r.error, id: (r.meta as J).id, units: units[p] } : null; };
    return { youtube: one(ME), bot: one(BOT), joined: !!me?.enabled, live: await live(q.ws), speakAs: (await settings(q.ws)).bot.speakAs };
  });
  f.post("/v1/connect/:p/start", async q => {
    need(q, "connect"); const p = which(q), b = z.object({ clientId: z.string().trim().max(200).regex(/^[\w.\-]*$/).default(""), clientSecret: z.string().trim().max(200).default("") }).parse(q.body); let app: App = b;
    if (!b.clientId) { const other = await row(q.ws, p) ?? await row(q.ws, p === ME ? BOT : ME); const s = other ? unseal<App>(other.secret, `${q.ws}:${other.platform}`) : await shared(q); if (!s) throw new No(400, "Paste the Client ID first."); app = { clientId: s.clientId, clientSecret: s.clientSecret }; }      // the second channel uses the same Google project
    else if (!/^\d+-\w+\.apps\.googleusercontent\.com$/.test(b.clientId)) throw new No(400, "That isn't a Client ID. It ends in .apps.googleusercontent.com");
    if (!app.clientSecret) throw new No(400, "Paste the Client secret too.");
    let c; try { c = await startCode(app); } catch (e) { throw new No(400, (e as Error).message); }
    await put(`code:${q.ws}:${p}`, seal({ app, device: c.device }, `${q.ws}:${p}:code`), 1800); return { code: c.code, url: c.url, every: c.every, until: c.until };
  });
  f.post("/v1/connect/:p/check", async q => {
    need(q, "connect"); const p = which(q), key = `code:${q.ws}:${p}`, kept = await get<string>(key); if (!kept) throw new No(410, "That code ran out. Start again.");
    const { app, device } = unseal<{ app: App; device: string }>(kept, `${q.ws}:${p}:code`); let t: Tokens | null; try { t = await checkCode(app, device); } catch (e) { await drop(key); throw new No(400, (e as Error).message); }
    if (!t) return { waiting: true }; await drop(key);
    let c: J | undefined; try { c = (await new Google(new Keyring(app, t, async () => {}), budget(app.clientId), budget(app.clientId, SEARCHES, "search")).call("GET", "/channels?part=snippet&mine=true", COST.look)).items?.[0]; } catch (e) { throw new No(400, (e as Error).message); }
    if (!c) throw new No(400, "That Google account has no YouTube channel. Make one on YouTube first, then try again.");
    if (((await row(q.ws, p === ME ? BOT : ME))?.meta as J | undefined)?.id === c.id) return { same: true, name: String(c.snippet.title) };       // the page explains how to pick the other one. Not taken back at Google: that would end the first sign-in too
    const old = await row(q.ws, p), name = String(c.snippet.title), same = (old?.meta as J | undefined)?.id === c.id;
    if (old) await db.connection.delete({ where: { id: old.id } });              // a new row, so the bot starts fresh with the new sign-in
    await db.connection.create({ data: { ws: q.ws, platform: p, label: name, secret: seal({ ...app, ...t }, `${q.ws}:${p}`), meta: { id: c.id, name }, enabled: p === BOT || (same && !!old?.enabled), status: p === BOT ? "on" : "off" } });
    if (p === BOT) await saveSettings(q.ws, { bot: { speakAs: "bot" } });
    await poke(q.ws); await say(q, `connected ${p === BOT ? "the SULUBOT channel" : "the streaming channel"} ${name}`); return { ok: true, name };
  });
  f.delete("/v1/connections/:p", async q => {
    need(q, "connect"); const p = which(q), c = await row(q.ws, p); if (!c) return { ok: true };
    try { await revoke(unseal<Tokens>(c.secret, `${q.ws}:${p}`).refresh); } catch { /* unreadable: nothing to take back */ }
    await db.connection.delete({ where: { id: c.id } }); await poke(q.ws); await say(q, `disconnected ${c.label}`); return { ok: true };
  });
  f.post("/v1/join", async q => {
    need(q, "connect"); if (!await row(q.ws, ME)) throw new No(409, "Connect your streaming channel first.");
    if (!await row(q.ws, BOT) && (await settings(q.ws)).bot.speakAs === "bot") throw new No(409, "Connect the SULUBOT channel first.");
    await db.connection.updateMany({ where: { ws: q.ws, platform: ME }, data: { enabled: true, status: "connecting", error: "" } }); await poke(q.ws); await say(q, "told the bot to join"); return { ok: true };
  });
  f.post("/v1/leave", async q => { need(q, "connect"); await db.connection.updateMany({ where: { ws: q.ws, platform: ME }, data: { enabled: false, status: "off", error: "" } }); await poke(q.ws); await say(q, "told the bot to leave"); return { ok: true }; });
  /** Asks YouTube for real. Sends nothing to chat. */
  f.post("/v1/connections/test", async q => {
    need(q, "connect"); const out: { what: string; ok: boolean | null; text: string }[] = [], add = (what: string, ok: boolean | null, text: string) => out.push({ what, ok, text });
    const m = await row(q.ws, ME), b = await row(q.ws, BOT), me = m && google(m), bot = b && google(b); let chat = "";
    for (const [g, what] of [[me, "Your streaming channel"], [bot, "The SULUBOT channel"]] as const) {
      if (!g) { add(what, false, "Not connected yet."); continue; }
      try { const c = (await g.call("GET", "/channels?part=snippet&mine=true", COST.look)).items?.[0]; add(what, c?.id === g.id, c?.id === g.id ? `Signed in as ${c.snippet.title}.` : "The sign-in is for another channel. Connect again."); } catch (e) { add(what, false, (e as Error).message); }
    }
    if (me) try { const l = ((await me.call("GET", "/liveBroadcasts?part=snippet&broadcastStatus=active&broadcastType=all&maxResults=5", COST.look)).items ?? []).find((x: J) => x.snippet?.liveChatId); chat = l?.snippet.liveChatId ?? ""; add("Your livestream", l ? true : null, l ? `Live: ${l.snippet.title}` : "You aren't live now. The bot looks every 90 seconds and joins by itself."); }
    catch (e) { add("Your livestream", false, /not enabled for live|liveStreamingNotEnabled/i.test((e as Error).message + (e as J).why) ? "Live streaming isn't switched on for your channel yet. YouTube needs up to 24 hours after you ask for it." : (e as Error).message); }
    if (bot) if (!chat) add("SULUBOT is a moderator", null, "YouTube only tells this while you are live."); else try { const yes = ((await me!.call("GET", `/liveChat/moderators?part=snippet&maxResults=50&liveChatId=${encodeURIComponent(chat)}`, COST.mods)).items ?? []).some((x: J) => x.snippet?.moderatorDetails?.channelId === bot.id); await put(`mod:${q.ws}`, yes, 60); await poke(q.ws); add("SULUBOT is a moderator", yes, yes ? "Yes. It can delete messages and time people out." : "Not yet. It can write, but not delete or time out."); } catch (e) { add("SULUBOT is a moderator", null, (e as Error).message); }
    const l = await live(q.ws); add("The bot is in your chat", m?.enabled ? !!l || (chat ? false : null) : null, !m?.enabled ? "It hasn't joined. Press Join Channel." : l ? "Yes." : chat ? "Not yet. It joins within 90 seconds." : "It joins when you go live.");
    await say(q, "tested the connection"); return out;
  });
  /** The channel's owner makes SULUBOT a moderator, through YouTube's own way of doing it. */
  f.post("/v1/moderator", async q => {
    need(q, "connect"); const m = await row(q.ws, ME), b = await row(q.ws, BOT), l = await live(q.ws); if (!m || !b) throw new No(409, "Connect both channels first."); if (!l) throw new No(409, "YouTube only allows this while the bot is in your live chat. Go live first, or add SULUBOT in YouTube Studio: Settings, Community, Moderators.");
    try { await google(m).call("POST", "/liveChat/moderators?part=snippet", COST.addMod, { snippet: { liveChatId: l.chat, moderatorDetails: { channelId: (b.meta as J).id } } }); } catch (e) { throw new No(400, (e as Error).message); }
    await put(`mod:${q.ws}`, true, 60); await poke(q.ws); await say(q, `made ${b.label} a moderator`); return { ok: true };
  });

  // what is left of the time with Discord and Twitch: kept until the owner says otherwise
  const left = async (ws: string) => { const c = await db.connection.findMany({ where: { ws, platform: { in: OLD } }, select: { platform: true, label: true } }), n = await db.$queryRaw<{ n: bigint }[]>`SELECT (SELECT count(*) FROM "Ticket" WHERE ws = ${ws}) + (SELECT count(*) FROM "RoleMenu" WHERE ws = ${ws}) AS n`; return { connections: c, rows: Number(n[0]?.n ?? 0) }; };
  f.get("/v1/leftovers", async q => { need(q, "bot"); return left(q.ws); });
  f.post("/v1/leftovers/delete", async q => {
    if (q.role !== "owner") throw new No(403, "Only the owner can do that."); z.object({ sure: z.literal(true) }).parse(q.body);
    await db.$transaction([db.connection.deleteMany({ where: { ws: q.ws, platform: { in: OLD } } }), db.$executeRaw`DELETE FROM "Ticket" WHERE ws = ${q.ws}`, db.$executeRaw`DELETE FROM "RoleMenu" WHERE ws = ${q.ws}`]); await say(q, "deleted the saved Discord and Twitch sign-ins"); return { ok: true };
  });
}
