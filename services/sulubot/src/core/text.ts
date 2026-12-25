import { randomInt } from "node:crypto";

export const LIMIT = 200;                                       // the most letters YouTube takes in one chat message
/** Ready to be sent: one line, no hidden characters, never too long. */
export function clean(text: string) {
  const t = text.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim(), c = [...t];
  return c.length > LIMIT ? c.slice(0, LIMIT - 1).join("") + "…" : t;
}
export interface Vars { user: string; args: string[]; [k: string]: unknown }
/** Fills in {user}, {1}, {args}, {count}, {random:a|b|c} … Only names in this list do anything: a message can never
 *  run code, and what a viewer typed is put in once, as plain text. */
export function fill(tpl: string, v: Vars) {
  return tpl.replace(/\{(random:[^{}]{1,300}|[a-z]{1,12}|[1-9])\}/gi, (all, key: string) => {
    if (/^random:/i.test(key)) { const o = key.slice(7).split("|"); return o[randomInt(o.length)] ?? ""; }
    if (/^\d$/.test(key)) return v.args[Number(key) - 1] ?? "";
    const k = key.toLowerCase();
    if (k === "args" || k === "query") return v.args.join(" ");
    const x = Object.hasOwn(v, k) ? v[k] : undefined;
    return typeof x === "string" || typeof x === "number" ? String(x) : all;
  });
}
/** Nightbot writes $(user) where SuluBot writes {user}. The two that run code or open web addresses are refused. */
export function fromNightbot(t: string) {
  if (/\$\((?:urlfetch|eval|customapi)\b/i.test(t)) throw new Error("urlfetch and eval don't work here: they could run anything.");
  return t.replace(/\$\((user|touser|query|count|channel|[1-9])\)/gi, (_, k: string) => `{${k.toLowerCase()}}`);
}
export const pick = <T>(a: readonly T[]): T => a[randomInt(a.length)]!;
export const today = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
export const span = (sec: number) => { const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60); return h ? `${h}h ${m}m` : m ? `${m}m` : `${Math.floor(sec)}s`; };
