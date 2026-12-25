/** Signing in with Google by typing a short code on google.com/device: nothing is typed into SuluBot, and no return
 *  address has to be registered. Works the same at home and on a server. */
import { env } from "../core/config.js";
import { SignInAgain } from "./base.js";

export interface App { clientId: string; clientSecret?: string }
export interface Tokens { access: string; refresh: string; until: number }
export interface Code { device: string; code: string; url: string; every: number; until: number }
const SCOPE = "https://www.googleapis.com/auth/youtube";
const post = async (path: string, form: Record<string, string | undefined>) => {
  const body = new URLSearchParams(Object.entries(form).filter((x): x is [string, string] => !!x[1]));
  const r = await fetch((env.practice || "https://oauth2.googleapis.com") + path, { method: "POST", body, signal: AbortSignal.timeout(15000) });
  return { ok: r.ok, status: r.status, d: await r.json().catch(() => ({})) as Record<string, string | number | undefined> };
};
export async function startCode(app: App): Promise<Code> {
  const { ok, d } = await post("/device/code", { client_id: app.clientId, scope: SCOPE });
  if (!ok || !d.device_code) throw new Error(d.error === "invalid_client" ? "Google doesn't know that Client ID. It must be of the type \"TVs and Limited Input devices\"." : String(d.error_description ?? d.error ?? "Google refused that Client ID."));
  return { device: String(d.device_code), code: String(d.user_code), url: String(d.verification_url ?? d.verification_uri), every: Number(d.interval) || 5, until: Date.now() + (Number(d.expires_in) || 1800) * 1000 };
}
const tokens = (d: Record<string, unknown>, old = ""): Tokens => ({ access: String(d.access_token), refresh: String(d.refresh_token ?? old), until: Date.now() + (Number(d.expires_in) || 3600) * 1000 });
/** null: the person hasn't finished on Google's page yet. */
export async function checkCode(app: App, device: string): Promise<Tokens | null> {
  const { ok, d } = await post("/token", { client_id: app.clientId, client_secret: app.clientSecret, device_code: device, grant_type: "urn:ietf:params:oauth:grant-type:device_code" });
  if (ok && d.access_token) return tokens(d);
  const why = String(d.error ?? "");
  if (/pending|slow_down/i.test(why)) return null;
  throw new Error(/expired/i.test(why) ? "That code ran out. Start again." : /denied/i.test(why) ? "The sign-in was refused." : why === "invalid_client" ? "The Client secret isn't right." : String(d.error_description ?? why) || "The sign-in didn't work.");
}
export async function refresh(app: App, t: Tokens): Promise<Tokens> {
  const { ok, status, d } = await post("/token", { client_id: app.clientId, client_secret: app.clientSecret, refresh_token: t.refresh, grant_type: "refresh_token" });
  if (ok && d.access_token) return tokens(d, t.refresh);
  if (status >= 500 || status === 429) throw new Error("Google's sign-in isn't answering.");
  throw new SignInAgain("Google ended the sign-in. Connect again.");
}
/** Takes the permission back at Google. */
export const revoke = (token: string) => post("/revoke", { token }).then(() => {}, () => {});
/** Holds the keys of one channel and renews them a few minutes early, once, however many ask at the same time. */
export class Keyring {
  private busy: Promise<Tokens> | null = null;
  constructor(readonly app: App, public t: Tokens, private keep: (s: Record<string, unknown>) => Promise<void>) {}
  async access(force = false): Promise<string> {
    if (!force && this.t.until > Date.now() + 300_000) return this.t.access;
    this.busy ??= refresh(this.app, this.t).then(async t => { this.t = t; await this.keep({ ...this.app, ...t }); return t; }).finally(() => { this.busy = null; });
    return (await this.busy).access;
  }
}
