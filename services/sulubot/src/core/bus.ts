/** Redis: what is happening right now (pub/sub), waiting work (BullMQ) and short memories (cooldowns, last messages). */
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { env } from "./config.js";
import type { Live, OutJob, WorkJob } from "./types.js";

const P = env.prefix;
export const redis = new Redis(env.redisUrl, { maxRetriesPerRequest: null, lazyConnect: true });
redis.on("error", () => {});                          // it reconnects by itself; health checks report it
export const connection = () => ({ url: env.redisUrl, maxRetriesPerRequest: null });

let out: Queue | null = null, work: Queue | null = null;
const opts = { attempts: 3, backoff: { type: "exponential", delay: 2000 }, removeOnComplete: 200, removeOnFail: 500 } as const;
export const OUT = `${P}-out`, WORK = `${P}-work`;
export const outQueue = () => out ??= new Queue(OUT, { connection: connection() });
export const workQueue = () => work ??= new Queue(WORK, { connection: connection() });
/** `id`: the same work asked for twice is done once. */
export const queueOut = (j: OutJob, id?: string) => outQueue().add(j.do, j, { ...opts, ...(id ? { jobId: id.replace(/:/g, "_") } : {}) });
export const queueWork = (j: WorkJob, id?: string) => workQueue().add(j.do, j, { ...opts, ...(id ? { jobId: id.replace(/:/g, "_") } : {}) });

export interface Said { type: string; [k: string]: unknown }
export const publish = (ws: string, e: Said) => redis.publish(`${P}:live:${ws}`, JSON.stringify(e));
/** Something in the settings or connections changed: the bot looks again. */
export const poke = (ws: string) => redis.publish(`${P}:poke`, ws);

let sub: Redis | null = null;
const hear = new Map<string, Set<(m: string) => void>>();
export async function listen(channel: string, fn: (m: string) => void): Promise<() => void> {
  const name = `${P}:${channel}`;
  if (!sub) {
    sub = new Redis(env.redisUrl, { maxRetriesPerRequest: null });
    sub.on("error", () => {});
    sub.on("message", (c, m) => hear.get(c)?.forEach(f => f(m)));
  }
  let set = hear.get(name);
  if (!set) { hear.set(name, set = new Set()); await sub.subscribe(name); }
  set.add(fn);
  return () => { set.delete(fn); if (!set.size) { hear.delete(name); void sub?.unsubscribe(name); } };
}

const k = (...p: (string | number)[]) => [P, ...p].join(":");
/** True once per `seconds` for this name. */
export const once = async (seconds: number, ...name: (string | number)[]) => (await redis.set(k("once", ...name), "1", "EX", Math.max(1, Math.round(seconds)), "NX")) === "OK";
/** Counts up within a window; the number so far. */
export async function count(windowSec: number, ...name: (string | number)[]): Promise<number> {
  const key = k("n", ...name), n = await redis.incr(key);
  if (n === 1) await redis.expire(key, windowSec);
  return n;
}
export async function remember(ws: string, m: unknown) {
  await redis.multi().lpush(k("chat", ws), JSON.stringify(m)).ltrim(k("chat", ws), 0, 149).expire(k("chat", ws), 86400).exec();
}
export const recent = async (ws: string) => (await redis.lrange(k("chat", ws), 0, 149)).map(x => JSON.parse(x)).reverse();
/** chat lines so far, so a timer doesn't talk to an empty chat */
export const countLine = (ws: string) => redis.incr(k("lines", ws));
export const lines = async (ws: string) => Number(await redis.get(k("lines", ws)) ?? 0);
export const put = (name: string, value: unknown, seconds: number) => redis.set(k("v", name), JSON.stringify(value), "EX", seconds);
export const get = async <T>(name: string): Promise<T | null> => { const v = await redis.get(k("v", name)); return v ? JSON.parse(v) as T : null; };
export const drop = (name: string) => redis.del(k("v", name));
/** The livestream the bot is in, told by the bot at least once a minute. Gone when the bot is. */
export type LiveNow = Live & { chat: string; mod: boolean | null };
export const live = (ws: string) => get<LiveNow>(`live:${ws}`);

export async function closeBus() {
  await Promise.allSettled([out?.close(), work?.close(), sub?.quit(), redis.quit()]);
  out = work = null; sub = null; hear.clear();
}
