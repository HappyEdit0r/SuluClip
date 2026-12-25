/** Twitch: EventSub over WebSocket to hear, Helix to answer. Official API only. */
import type { ChatRole, PlatformEvent } from "../core/types.js";
import { Echo, nap, Pace, SignInAgain, cardText, type Hooks, type Link } from "./base.js";
import type { Keyring } from "./oauth.js";

const HELIX = "https://api.twitch.tv/helix", WS = "wss://eventsub.wss.twitch.tv/ws?keepalive_timeout_seconds=30";
type J = Record<string, any>;
export const twitchRole = (badges: { set_id: string }[] = []): ChatRole => {
  const b = new Set(badges.map(x => x.set_id));
  return b.has("broadcaster") ? "owner" : b.has("moderator") || b.has("lead_moderator") ? "moderator" : b.has("vip") ? "vip" : b.has("subscriber") || b.has("founder") ? "subscriber" : "everyone";
};
/** An EventSub notification as our event; null for the ones that aren't shown. */
export function twitchEvent(ws: string, type: string, id: string, e: J, at = Date.now()): PlatformEvent | null {
  const base = { ws, platform: "twitch" as const, dedupe: `tw:${id}`, at, text: "", amount: 0 };
  switch (type) {
    case "channel.follow": return { ...base, kind: "follow", name: e.user_name, dedupe: `tw:follow:${e.user_id}` };          // unfollow and follow again: told once
    case "channel.subscribe": return e.is_gift ? null : { ...base, kind: "sub", name: e.user_name, amount: Number(e.tier) / 1000 || 1 };
    case "channel.subscription.message": return { ...base, kind: "sub", name: e.user_name, amount: e.cumulative_months ?? 1, text: e.message?.text ?? "" };
    case "channel.subscription.gift": return { ...base, kind: "gift", name: e.is_anonymous ? "Anonymous" : e.user_name, amount: e.total ?? 1 };
    case "channel.cheer": return { ...base, kind: "cheer", name: e.is_anonymous ? "Anonymous" : e.user_name, amount: e.bits ?? 0, text: e.message ?? "" };
    case "channel.raid": return { ...base, kind: "raid", name: e.from_broadcaster_user_name, amount: e.viewers ?? 0 };
    case "stream.online": return { ...base, kind: "online", name: e.broadcaster_user_name, url: `https://www.twitch.tv/${e.broadcaster_user_login}`, dedupe: `tw:online:${e.id}` };
    case "stream.offline": return { ...base, kind: "offline", name: e.broadcaster_user_name };
  }
  return null;
}
export class Twitch implements Link {
  platform = "twitch" as const;
  private off = new AbortController(); private echo = new Echo(); private pace = new Pace(18, 30000); private sock: WebSocket | null = null;
  constructor(private ws: string, private keys: Keyring, private me: { id: string; login: string }, private h: Hooks, private api = HELIX, private socketUrl = WS) {}

  async call(method: string, path: string, body?: unknown, again = true): Promise<J> {
    const r = await fetch(this.api + path, { method, signal: AbortSignal.timeout(15000), headers: { Authorization: `Bearer ${await this.keys.access()}`, "Client-Id": this.keys.clientId, ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    if (r.status === 401 && again) { await this.keys.access(true); return this.call(method, path, body, false); }
    if (r.status === 429 && again) { await nap(Math.min(30000, Math.max(1000, Number(r.headers.get("ratelimit-reset")) * 1000 - Date.now() || 2000)), this.off.signal); return this.call(method, path, body, false); }
    const d = r.status === 204 ? {} : await r.json().catch(() => ({})) as J;
    if (r.status === 401) throw new SignInAgain("Twitch asks you to connect again.");
    if (!r.ok) throw new Error(`Twitch: ${d.message ?? r.status}`);
    return d;
  }
  async start() { void this.loop(); }
  async stop() { this.off.abort(); this.sock?.close(); }

  private async loop() {
    let tries = 0;
    while (!this.off.signal.aborted) {
      this.h.status("connecting");
      try { await this.session(() => { tries = 0; }); }
      catch (e) {
        if (this.off.signal.aborted) return;
        this.h.status("error", (e as Error).message);
        if (e instanceof SignInAgain) return;
      }
      await nap(Math.min(120000, 2000 * 2 ** tries++) + Math.random() * 1000, this.off.signal);
    }
  }
  private subs(session: string) {
    const c = { broadcaster_user_id: this.me.id }, t = { method: "websocket", session_id: session };
    return [["channel.chat.message", "1", { ...c, user_id: this.me.id }], ["stream.online", "1", c], ["stream.offline", "1", c], ["channel.raid", "1", { to_broadcaster_user_id: this.me.id }],
      ["channel.follow", "2", { ...c, moderator_user_id: this.me.id }], ["channel.subscribe", "1", c], ["channel.subscription.message", "1", c], ["channel.subscription.gift", "1", c], ["channel.cheer", "1", c]]
      .map(([type, version, condition]) => ({ type, version, condition, transport: t }));
  }
  /** One connection, until it ends. Twitch moves connections now and then: the new one is opened before the old closes. */
  private session(good: () => void): Promise<void> {
    return new Promise((done, fail) => {
      let quiet: NodeJS.Timeout, keep = 40000, ended = false;
      const end = (e?: Error) => { if (ended) return; ended = true; clearTimeout(quiet); this.sock?.close(); e ? fail(e) : done(); };
      const alive = () => { clearTimeout(quiet); quiet = setTimeout(() => end(new Error("Twitch went quiet. Connecting again.")), keep); };
      const open = (url: string, moved: boolean) => {
        const w = new WebSocket(url), old = this.sock;
        if (!moved) this.sock = w;
        w.onmessage = ev => { void (async () => {
          const d = JSON.parse(String(ev.data)) as J, kind = d.metadata?.message_type; alive();
          if (kind === "session_welcome") {
            if (moved) { this.sock = w; if (old) { old.onclose = null; old.close(); } return; }
            keep = ((d.payload.session.keepalive_timeout_seconds ?? 30) + 10) * 1000;
            let missing: string[] = [];
            for (const s of this.subs(d.payload.session.id)) try { await this.call("POST", "/eventsub/subscriptions", s); }
              catch (e) { if (e instanceof SignInAgain || s.type === "channel.chat.message") throw e; missing.push(String(s.type)); }      // subs need Affiliate: chat still works without
            good(); this.h.status("on", missing.length ? `Not available for this channel: ${missing.join(", ")}` : "");
          }
          if (kind === "session_reconnect") open(String(d.payload.session.reconnect_url), true);
          if (kind === "revocation") throw new SignInAgain("Twitch took the permission back. Connect again.");
          if (kind === "notification") this.note(d);
        })().catch(e => end(e as Error)); };
        w.onclose = () => { if (this.sock === w) end(new Error("The connection to Twitch closed.")); };
        w.onerror = () => {};
      };
      this.off.signal.addEventListener("abort", () => end(), { once: true });
      alive(); open(this.socketUrl, false);
    });
  }
  note(d: J) {
    const type = d.metadata.subscription_type as string, e = d.payload.event as J, at = Date.parse(d.metadata.message_timestamp) || Date.now();
    if (Date.now() - at > 600_000) return;                               // more than ten minutes old: a replay
    if (type === "channel.chat.message") {
      const text = String(e.message?.text ?? "");
      if (e.source_broadcaster_user_id && e.source_broadcaster_user_id !== this.me.id) return;           // a shared chat's other channel
      this.h.message({ ws: this.ws, platform: "twitch", id: e.message_id, channel: this.me.id, uid: e.chatter_user_id, name: e.chatter_user_name, text, role: twitchRole(e.badges), at, bot: e.chatter_user_id === this.me.id && this.echo.mine(e.message_id, text) });
      return;
    }
    const x = twitchEvent(this.ws, type, d.metadata.message_id, e, at);
    if (x) this.h.event(x);
  }
  async send(text: string, to?: { card?: { title: string; text?: string; url?: string } }) {
    const t = to?.card ? cardText(to.card) : text;
    await this.pace.run(async () => {
      this.echo.sending(t);
      const d = await this.call("POST", "/chat/messages", { broadcaster_id: this.me.id, sender_id: this.me.id, message: t }), r = d.data?.[0];
      if (r && !r.is_sent) throw new Error(`Twitch didn't post it: ${r.drop_reason?.message ?? "no reason given"}`);
      this.echo.sent(r?.message_id);
    });
  }
  private q = () => `broadcaster_id=${this.me.id}&moderator_id=${this.me.id}`;
  async remove(m: { id: string }) { await this.call("DELETE", `/moderation/chat?${this.q()}&message_id=${encodeURIComponent(m.id)}`); }
  async timeout(uid: string, seconds: number, reason: string) { await this.call("POST", `/moderation/bans?${this.q()}`, { data: { user_id: uid, duration: Math.max(1, Math.min(1209600, seconds)), reason: reason.slice(0, 200) } }); }
  async ban(uid: string, reason: string) { await this.call("POST", `/moderation/bans?${this.q()}`, { data: { user_id: uid, reason: reason.slice(0, 200) } }); }
}
