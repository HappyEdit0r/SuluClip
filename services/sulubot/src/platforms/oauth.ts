/** Signing in with a code typed on the platform's own page ("device flow"): nothing is typed into SuluBot, and no
 *  return address has to be registered. Works the same at home and on a server. */
import { SignInAgain } from "./base.js";

export interface App { clientId: string; clientSecret?: string }
export interface Tokens { access: string; refresh: string; until: number }
export interface Code { device: string; code: string; url: string; every: number; until: number }
export const WHERE = {
  twitch: { code: "https://id.twitch.tv/oauth2/device", token: "https://id.twitch.tv/oauth2/token",
    scopes: ["user:read:chat", "user:write:chat", "moderator:manage:banned_users", "moderator:manage:chat_messages", "moderator:read:followers", "channel:read:subscriptions", "bits:read"] },
  youtube: { code: "https://oauth2.googleapis.com/device/code", token: "https://oauth2.googleapis.com/token", scopes: ["https://www.googleapis.com/auth/youtube"] },
};
type P = keyof typeof WHERE;
const post = async (url: string, form: Record<string, string | undefined>) => {
  const body = new URLSearchParams(Object.entries(form).filter((x): x is [string, string] => !!x[1]));
  const r = await fetch(url, { method: "POST", body, signal: AbortSignal.timeout(15000) });
  return { ok: r.ok, status: r.status, d: await r.json().catch(() => ({})) as Record<string, string | number | undefined> };
};
export async function startCode(p: P, app: App): Promise<Code> {
  const s = WHERE[p].scopes.join(" "), { ok, d } = await post(WHERE[p].code, { client_id: app.clientId, ...(p === "twitch" ? { scopes: s } : { scope: s }) });
  if (!ok || !d.device_code) throw new Error(String(d.message ?? d.error_description ?? d.error ?? "The platform refused that Client ID."));
  return { device: String(d.device_code), code: String(d.user_code), url: String(d.verification_uri ?? d.verification_url), every: Number(d.interval) || 5, until: Date.now() + (Number(d.expires_in) || 1800) * 1000 };
}
const tokens = (d: Record<string, unknown>, old = ""): Tokens => ({ access: String(d.access_token), refresh: String(d.refresh_token ?? old), until: Date.now() + (Number(d.expires_in) || 3600) * 1000 });
/** null: the person hasn't finished on the platform's page yet. */
export async function checkCode(p: P, app: App, device: string): Promise<Tokens | null> {
  const { ok, d } = await post(WHERE[p].token, { client_id: app.clientId, client_secret: app.clientSecret, device_code: device, grant_type: "urn:ietf:params:oauth:grant-type:device_code", ...(p === "twitch" ? { scopes: WHERE.twitch.scopes.join(" ") } : {}) });
  if (ok && d.access_token) return tokens(d);
  const why = String(d.message ?? d.error ?? "");
  if (/pending|slow_down/i.test(why)) return null;
  throw new Error(/expired|invalid device/i.test(why) ? "That code ran out. Start again." : /denied/i.test(why) ? "The sign-in was refused." : why || "The sign-in didn't work.");
}
export async function refresh(p: P, app: App, t: Tokens): Promise<Tokens> {
  const { ok, status, d } = await post(WHERE[p].token, { client_id: app.clientId, client_secret: app.clientSecret, refresh_token: t.refresh, grant_type: "refresh_token" });
  if (ok && d.access_token) return tokens(d, t.refresh);
  if (status >= 500) throw new Error("The platform's sign-in isn't answering.");
  throw new SignInAgain("The connection ran out. Connect again.");
}
/** Holds the keys of one connection and renews them a few minutes early, once, however many ask at the same time. */
export class Keyring {
  private busy: Promise<Tokens> | null = null;
  constructor(private p: P, private app: App, public t: Tokens, private keep: (s: Record<string, unknown>) => Promise<void>) {}
  get clientId() { return this.app.clientId; }
  async access(force = false): Promise<string> {
    if (!force && this.t.until > Date.now() + 300_000) return this.t.access;
    this.busy ??= refresh(this.p, this.app, this.t).then(async t => { this.t = t; await this.keep({ ...this.app, ...t }); return t; }).finally(() => { this.busy = null; });
    return (await this.busy).access;
  }
}
