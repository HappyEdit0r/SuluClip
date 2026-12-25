import { randomInt } from "node:crypto";
import type { Platform } from "./types.js";

export const LIMIT: Record<Platform, number> = { youtube: 200, twitch: 500, discord: 1900 };
/** Ready to be sent: one line (Discord may have several), never a platform command, never too long. */
export function clean(text: string, p: Platform) {
  let t = text.replace(/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ");
  if (p !== "discord") t = t.replace(/\s+/g, " ").trim().replace(/^[/.\\\s]+/, "");          // "/ban x" and ".ban x" would be commands on Twitch
  t = t.trim();
  const c = [...t];
  return c.length > LIMIT[p] ? c.slice(0, LIMIT[p] - 1).join("") + "…" : t;
}
export interface Vars { user: string; args: string[]; [k: string]: unknown }
/** Fills in {user}, {1}, {args}, {count}, {points}, {random:a|b|c} … Only names in this list do anything: a message
 *  can never run code, and what a viewer typed is put in once, as plain text. */
export function fill(tpl: string, v: Vars) {
  return tpl.replace(/\{(random:[^{}]{1,300}|[a-z]{1,12}|[1-9])\}/gi, (all, key: string) => {
    if (/^random:/i.test(key)) { const o = key.slice(7).split("|"); return o[randomInt(o.length)] ?? ""; }
    if (/^\d$/.test(key)) return v.args[Number(key) - 1] ?? "";
    if (key === "args") return v.args.join(" ");
    const x = v[key.toLowerCase()];
    return typeof x === "string" || typeof x === "number" ? String(x) : all;
  });
}
export const today = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
export const span = (sec: number) => { const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60); return h ? `${h}h ${m}m` : m ? `${m}m` : `${Math.floor(sec)}s`; };
