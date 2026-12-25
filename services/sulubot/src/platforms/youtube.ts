/** YouTube Live chat through the YouTube Data API. Every request costs units of a daily allowance (10,000 for a new
 *  project), so the pace is worked out from what is left of the day, and the bot stops before the allowance does. */
import type { ChatRole, PlatformEvent } from "../core/types.js";
import { Echo, nap, Pace, SignInAgain, cardText, type Hooks, type Link } from "./base.js";
import type { Keyring } from "./oauth.js";

const API = "https://www.googleapis.com/youtube/v3";
type J = Record<string, any>;
export const COST = { list: 5, look: 1, write: 50 };
export interface Budget { used(): Promise<number>; spend(n: number): Promise<void>; max: number }
/** How long to wait between two looks at chat: at least what YouTube asks, and slow enough that the allowance lasts
 *  `hours` more. */
export function wait(asked: number, left: number, hours = 6) { return Math.max(asked, 3000, left <= 0 ? 60000 : hours * 3600_000 / (left / COST.list)); }
export const youtubeRole = (a: J = {}): ChatRole => a.isChatOwner ? "owner" : a.isChatModerator ? "moderator" : a.isChatSponsor ? "subscriber" : "everyone";

export class YouTube implements Link {
  platform = "youtube" as const;
  private off = new AbortController(); private echo = new Echo(); private pace = new Pace(5, 15000); private chat = "";
  constructor(private ws: string, private keys: Keyring, private me: { id: string; name: string }, private h: Hooks, private money: Budget, private api = API, private slow = 1) {}
  async start() { void this.loop(); }
  async stop() { this.off.abort(); }

  private async call(method: string, path: string, cost: number, body?: unknown, again = true): Promise<J> {
    if (await this.money.used() + cost > this.money.max) throw new Error("Today's YouTube allowance is used up. It starts again at midnight Pacific time.");
    await this.money.spend(cost);
    const r = await fetch(this.api + path, { method, signal: AbortSignal.timeout(20000), headers: { Authorization: `Bearer ${await this.keys.access()}`, ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    if (r.status === 401 && again) { await this.keys.access(true); return this.call(method, path, 0, body, false); }
    if (r.status === 204) return {};
    const d = await r.json().catch(() => ({})) as J, why = d.error?.errors?.[0]?.reason ?? "";
    if (r.status === 401) throw new SignInAgain("YouTube asks you to connect again.");
    if (!r.ok) throw Object.assign(new Error(why === "quotaExceeded" ? "Today's YouTube allowance is used up. It starts again at midnight Pacific time." : `YouTube: ${d.error?.message ?? r.status}`), { why });
    return d;
  }
  private async loop() {
    while (!this.off.signal.aborted) {
      let rest = 90000;
      try {
        const d = await this.call("GET", "/liveBroadcasts?part=snippet&broadcastStatus=active&broadcastType=all&maxResults=5", COST.look), b = (d.items ?? []).find((x: J) => x.snippet?.liveChatId);
        if (b) {
          this.chat = b.snippet.liveChatId; this.h.status("on", `Live: ${b.snippet.title}`);
          this.h.event({ ws: this.ws, platform: "youtube", kind: "online", name: this.me.name, amount: 0, text: "", title: b.snippet.title, url: `https://www.youtube.com/watch?v=${b.id}`, dedupe: `yt:online:${b.id}`, at: Date.now() });
          await this.read();
          this.h.event({ ws: this.ws, platform: "youtube", kind: "offline", name: this.me.name, amount: 0, text: "", dedupe: `yt:offline:${b.id}`, at: Date.now() });
          rest = 30000;
        } else this.h.status("waiting", "Waiting for you to go live on YouTube.");
      } catch (e) {
        if (this.off.signal.aborted) return;
        this.h.status("error", (e as Error).message);
        if (e instanceof SignInAgain) return;
        rest = /allowance/.test((e as Error).message) ? 1800_000 : 120_000;
      } finally { this.chat = ""; }
      await nap(rest * this.slow, this.off.signal);
    }
  }
  private async read() {
    let page = "", first = true, bad = 0;
    while (!this.off.signal.aborted) {
      let d: J;
      try { d = await this.call("GET", `/liveChat/messages?part=snippet,authorDetails&maxResults=500&liveChatId=${encodeURIComponent(this.chat)}${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`, COST.list); bad = 0; }
      catch (e) {
        const why = (e as { why?: string }).why;
        if (why === "liveChatEnded" || why === "liveChatNotFound" || why === "liveChatDisabled") return;
        if (e instanceof SignInAgain || /allowance/.test((e as Error).message) || ++bad > 5) throw e;
        await nap(5000 * bad * this.slow, this.off.signal); continue;
      }
      for (const i of d.items ?? []) this.item(i, first);
      if (d.offlineAt) return;
      page = d.nextPageToken ?? page; first = false;
      await nap(wait(d.pollingIntervalMillis ?? 5000, this.money.max - await this.money.used()) * this.slow, this.off.signal);
    }
  }
  /** `old`: written before the bot arrived. Never answered. */
  item(i: J, old = false) {
    const s = i.snippet ?? {}, a = i.authorDetails ?? {}, at = Date.parse(s.publishedAt) || Date.now(), base = { ws: this.ws, platform: "youtube" as const, name: a.displayName ?? "", dedupe: `yt:${i.id}`, at, history: old };
    const ev = (kind: PlatformEvent["kind"], amount: number, text = "") => this.h.event({ ...base, kind, amount, text });
    if (s.type === "superChatEvent") ev("superchat", Number(s.superChatDetails?.amountMicros ?? 0) / 1e6, `${s.superChatDetails?.amountDisplayString ?? ""} ${s.superChatDetails?.userComment ?? ""}`.trim());
    if (s.type === "superStickerEvent") ev("superchat", Number(s.superStickerDetails?.amountMicros ?? 0) / 1e6, s.superStickerDetails?.amountDisplayString ?? "");
    if (s.type === "newSponsorEvent") ev("member", 1);
    if (s.type === "memberMilestoneChatEvent") ev("member", s.memberMilestoneChatDetails?.memberMonth ?? 1, s.memberMilestoneChatDetails?.userComment ?? "");
    if (s.type === "membershipGiftingEvent") ev("gift", s.membershipGiftingDetails?.giftMembershipsCount ?? 1);
    if (s.type !== "textMessageEvent" || old) return;
    const text = String(s.textMessageDetails?.messageText ?? s.displayMessage ?? "");
    this.h.message({ ws: this.ws, platform: "youtube", id: i.id, channel: s.liveChatId, uid: a.channelId, name: String(a.displayName ?? "").replace(/^@/, ""), text, role: youtubeRole(a), at, bot: a.channelId === this.me.id && this.echo.mine(i.id, text) });
  }
  async send(text: string, to?: { card?: { title: string; text?: string; url?: string } }) {
    if (!this.chat) throw new Error("You aren't live on YouTube right now.");
    const t = [...(to?.card ? cardText(to.card) : text)].slice(0, 200).join("");
    await this.pace.run(async () => { this.echo.sending(t); this.echo.sent((await this.call("POST", "/liveChat/messages?part=snippet", COST.write, { snippet: { liveChatId: this.chat, type: "textMessageEvent", textMessageDetails: { messageText: t } } })).id); });
  }
  async remove(m: { id: string }) { await this.call("DELETE", `/liveChat/messages?id=${encodeURIComponent(m.id)}`, COST.write); }
  private ban_(uid: string, type: string, sec?: number) { return this.call("POST", "/liveChat/bans?part=snippet", COST.write, { snippet: { liveChatId: this.chat, type, bannedUserDetails: { channelId: uid }, ...(sec ? { banDurationSeconds: String(sec) } : {}) } }); }
  async timeout(uid: string, seconds: number) { await this.ban_(uid, "temporary", Math.max(10, Math.min(86400, seconds))); }
  async ban(uid: string) { await this.ban_(uid, "permanent"); }
}
