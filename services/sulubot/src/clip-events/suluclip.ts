/** Asking SuluClip for something. Every request is signed; SuluClip answers nothing else. */
import { env } from "../core/config.js";
import { sign } from "../security/crypto.js";

export class Refused extends Error { constructor(public status: number, message: string) { super(message); } }

export async function ask<T = Record<string, unknown>>(what: string, ws: string, data: Record<string, unknown> = {}, timeout = 15000): Promise<T> {
  const path = `/pub/sulubot/in/${what}`, body = JSON.stringify({ ...data, ws });
  // signed again each time: a one-time number works once. A kept connection can close just as it is used, so that is tried twice.
  const go = () => fetch(env.suluclipUrl + path, { method: "POST", body, headers: { ...sign("POST", path, body), "content-type": "application/json" }, signal: AbortSignal.timeout(timeout), redirect: "error" });
  const cut = (e: unknown) => /ECONNRESET|EPIPE|UND_ERR_SOCKET/.test(String((e as { cause?: { code?: string } })?.cause?.code));
  let r: Response;
  try { r = await go().catch(e => { if (cut(e)) return go(); throw e; }); }
  catch { throw new Refused(0, "SuluClip isn't answering."); }
  const d = await r.json().catch(() => ({})) as { detail?: string };
  if (!r.ok) throw new Refused(r.status, typeof d.detail === "string" ? d.detail : "SuluClip refused that.");
  return d as T;
}
export interface ClipRow { job: string; clip: string; title: string; status: string; score: number; seconds: number; at: number; req: string; error: string; url?: string }
export interface ClipStatus { creators: { id: string; name: string }[]; ai: boolean; recording: { job: string; creator: string; name: string; platform: string; title: string; seconds: number }[] }
