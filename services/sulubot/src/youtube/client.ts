/** One channel's way to the YouTube Data API. Every request costs units of a daily allowance that belongs to the Google
 *  Cloud project (10,000 for a new one), so each is counted before it is made. */
import { redis } from "../core/bus.js";
import { env } from "../core/config.js";
import { SignInAgain } from "./base.js";
import { Keyring, type App, type Tokens } from "./oauth.js";
import { db } from "../database/client.js";
import { seal, unseal } from "../security/crypto.js";

/** developers.google.com/youtube/v3/determine_quota_cost */
export const COST = { look: 1, read: 5, send: 20, remove: 20, ban: 200, mods: 50, addMod: 200 } as const;
export const SEARCHES = 90;                                   // searches have an allowance of their own: 100 a day
export type J = Record<string, any>;
const USED_UP = "Today's YouTube allowance is used up. It starts again at midnight Pacific time.";
export const usedUp = (e: unknown) => (e as Error)?.message === USED_UP;

export const pacificDay = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });     // the allowance starts again then
const key = (clientId: string, what = "units") => `${env.prefix}:yt${what}:${clientId}:${pacificDay()}`;
export interface Budget { max: number; used(): Promise<number>; spend(n: number): Promise<void> }
export const budget = (clientId: string, max = env.youtubeUnits, what = "units"): Budget => ({ max, used: async () => Number(await redis.get(key(clientId, what)) ?? 0),
  spend: async n => { const k = key(clientId, what); await redis.incrby(k, n); await redis.expire(k, 172800); } });

export class Google {
  constructor(private keys: Keyring, readonly money: Budget, readonly searches: Budget, readonly id = "", readonly name = "") {}
  private async ask(method: string, path: string, cost: number, body: unknown, signal: AbortSignal, again = true): Promise<Response> {
    const purse = path.startsWith("/search") ? this.searches : this.money;
    if (cost) { if (await purse.used() + cost > purse.max) throw new Error(USED_UP); await purse.spend(cost); }
    const r = await fetch((env.practice || "https://www.googleapis.com") + "/youtube/v3" + path, { method, signal, headers: { Authorization: `Bearer ${await this.keys.access()}`, ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    if (r.status === 401 && again) { await r.body?.cancel(); await this.keys.access(true); return this.ask(method, path, 0, body, signal, false); }
    if (r.ok) return r;
    if (r.status === 401) throw new SignInAgain("YouTube asks you to connect again.");
    throw oops(await r.json().catch(() => ({})) as J, r.status);
  }
  async call(method: string, path: string, cost: number, body?: unknown): Promise<J> { const r = await this.ask(method, path, cost, body, AbortSignal.timeout(20000)); return r.status === 204 ? {} : await r.json().catch(() => ({})) as J; }
  /** An answer that keeps coming. */
  async open(path: string, cost: number, signal: AbortSignal) { return this.ask("GET", path, cost, undefined, AbortSignal.any([signal, AbortSignal.timeout(60000)])); }
}
export function oops(d: J, status = 0) {
  const e = d.error ?? {}, why = String(e.errors?.[0]?.reason ?? e.details?.[0]?.reason ?? "");
  return Object.assign(new Error(why === "quotaExceeded" ? USED_UP : `YouTube: ${String(e.message ?? status).replace(/<[^>]+>/g, "").slice(0, 200)}`), { why, status: status || Number(e.code) || 0 });
}

export const ME = "youtube", BOT = "bot";                      // the two connections: the streaming channel and SULUBOT's own
export interface Row { id: string; ws: string; platform: string; secret: string; meta: unknown }
export function google(r: Row): Google {
  const where = `${r.ws}:${r.platform}`, s = unseal<App & Tokens>(r.secret, where), m = r.meta as { id?: string; name?: string };
  const keys = new Keyring({ clientId: s.clientId, clientSecret: s.clientSecret }, { access: s.access, refresh: s.refresh, until: s.until }, async sec => { await db.connection.updateMany({ where: { id: r.id }, data: { secret: seal(sec, where) } }); });
  return new Google(keys, budget(s.clientId), budget(s.clientId, SEARCHES, "search"), m.id, m.name);
}
