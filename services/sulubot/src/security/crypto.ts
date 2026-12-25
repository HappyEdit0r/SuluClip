import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "../core/config.js";

const aes = () => Buffer.from(hkdfSync("sha256", env.key, "sulubot", "platform credentials v1", 32));

/** Lock a channel's keys for the database. `where` (workspace and which channel) is part of the lock, so a locked value
 *  copied into someone else's row can't be opened there. */
export function seal(value: unknown, where: string): string {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", aes(), iv);
  c.setAAD(Buffer.from(where));
  const out = Buffer.concat([c.update(JSON.stringify(value), "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), out.toString("base64url")].join(".");
}
export function unseal<T>(locked: string, where: string): T {
  const [v, iv, tag, body] = locked.split(".");
  if (v !== "v1" || !iv || !tag || !body) throw new Error("Unreadable credentials.");
  const d = createDecipheriv("aes-256-gcm", aes(), Buffer.from(iv, "base64url"));
  d.setAAD(Buffer.from(where));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(body, "base64url")), d.final()]).toString("utf8")) as T;
}

export const sha = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");
export const newToken = () => randomBytes(32).toString("base64url");
export const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

/** The same signature as studio/sulubot.py: time, one-time number, method, address, who, body. */
const sum = (ts: string, nonce: string, method: string, path: string, who: string, body: string | Buffer) =>
  createHmac("sha256", env.secret).update([ts, nonce, method.toUpperCase(), path, who, sha(body)].join("\n")).digest("hex");

export function sign(method: string, path: string, body: string | Buffer = "", who = ""): Record<string, string> {
  const ts = String(Math.floor(Date.now() / 1000)), nonce = randomBytes(16).toString("hex");
  return { "x-sb-time": ts, "x-sb-nonce": nonce, "x-sb-who": who, "x-sb-sign": sum(ts, nonce, method, path, who, body) };
}
export const SKEW = 60;
/** `fresh` says whether the one-time number is new (kept in Redis, so it holds for every copy of the program). */
export async function verify(method: string, path: string, h: Record<string, unknown>, body: string | Buffer, fresh: (n: string) => Promise<boolean>) {
  const s = (k: string) => typeof h[k] === "string" ? h[k] as string : "";
  const ts = s("x-sb-time"), nonce = s("x-sb-nonce");
  if (env.secret.length < 32 || !/^\d{9,12}$/.test(ts) || !/^[0-9a-f]{32}$/.test(nonce)) return false;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > SKEW) return false;
  if (!same(sum(ts, nonce, method, path, s("x-sb-who"), body), s("x-sb-sign"))) return false;
  return fresh(nonce);
}
