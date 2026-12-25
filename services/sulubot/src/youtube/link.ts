/** SULUBOT in one channel's live chat. The streaming channel's sign-in finds the stream and reads chat; the SULUBOT
 *  channel's own sign-in writes and moderates, so viewers see SULUBOT's name. */
import type { ChatMessage, ChatRole, EventKind, Live, Port, Song } from "../core/types.js";
import { LIMIT } from "../core/text.js";
import { Echo, nap, objects, Pace, SignInAgain, type Hooks } from "./base.js";
import { COST, oops, usedUp, type Google, type J } from "./client.js";

/** How long one look at chat should last so the allowance holds for `hours` more. A quarter is kept for answering. */
export const pace = (left: number, hours: number) => left <= 0 ? 60000 : Math.max(1000, hours * 3600_000 / (left * 0.75 / COST.read));
export const youtubeRole = (a: J = {}): ChatRole => a.isChatOwner ? "owner" : a.isChatModerator ? "moderator" : a.isChatSponsor ? "member" : "everyone";
export const seconds = (iso = "") => { const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso); return m ? Number(m[1] ?? 0) * 86400 + Number(m[2] ?? 0) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0) : 0; };
export const videoId = (t: string) => /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^\s#]*&)?v=|shorts\/|embed\/|live\/))([\w-]{11})(?![\w-])/.exec(t)?.[1] ?? "";
const OVER = new Set(["liveChatEnded", "liveChatNotFound", "liveChatDisabled"]);

export interface Say { as: "bot" | "me"; hours: number }
export class YouTube implements Port {
  private off = new AbortController(); private echo = new Echo(); private pace = new Pace(5, 15000);
  private chat = ""; private now: Live | null = null; private mod: boolean | null = null; private stream = true; private infoAt = 0; private modAt = 0;
  constructor(private ws: string, private me: Google, private bot: Google | null, private h: Hooks, private how: () => Promise<Say>, private slow = 1) {}
  get live() { return this.now; }
  start() { void this.loop(); }
  async stop() { this.off.abort(); this.h.live(null); }

  private tell() { this.h.live(this.now ? { ...this.now, chat: this.chat, mod: this.mod } : null); }
  private event(kind: EventKind, name: string, dedupe: string, x: Partial<Parameters<Hooks["event"]>[0]> = {}) { this.h.event({ ws: this.ws, kind, name, amount: 0, text: "", dedupe: `yt:${dedupe}`, at: Date.now(), ...x }); }
  private async loop() {
    while (!this.off.signal.aborted) {
      let rest = 90000;
      try {
        const d = await this.me.call("GET", "/liveBroadcasts?part=snippet&broadcastStatus=active&broadcastType=all&maxResults=5", COST.look), b = (d.items ?? []).find((x: J) => x.snippet?.liveChatId);
        if (b) {
          this.chat = b.snippet.liveChatId; this.mod = null; this.infoAt = this.modAt = 0; this.now = { video: b.id, title: b.snippet.title ?? "", start: Date.parse(b.snippet.actualStartTime) || Date.now(), viewers: null };
          this.h.status("on", `Live: ${this.now.title}`); this.tell();
          this.event("online", this.me.name, `online:${b.id}`, { title: this.now.title, url: `https://www.youtube.com/watch?v=${b.id}` });
          void this.look();
          await this.read();
          if (this.off.signal.aborted) return;
          this.event("offline", this.me.name, `offline:${b.id}`);
          rest = 30000;
        } else this.h.status("waiting", "Waiting for you to go live.");
      } catch (e) {
        if (this.off.signal.aborted) return;
        this.h.status("error", (e as Error).message);
        if (e instanceof SignInAgain) return;
        rest = usedUp(e) ? 1800_000 : 60_000;
      } finally { if (this.chat) { this.chat = ""; this.now = null; this.tell(); } }
      await nap(rest * this.slow, this.off.signal);
    }
  }
  /** Is SULUBOT a moderator here? YouTube only tells the channel's owner. */
  private async look() {
    if (!this.bot || await this.me.money.used() > this.me.money.max / 2) return;
    try { const d = await this.me.call("GET", `/liveChat/moderators?part=snippet&maxResults=50&liveChatId=${encodeURIComponent(this.chat)}`, COST.mods); this.isMod((d.items ?? []).some((x: J) => x.snippet?.moderatorDetails?.channelId === this.bot!.id)); } catch { /* its first message will show it */ }
  }
  /** `at`: when that was so. A message written before can't undo what was found out later. */
  isMod(yes: boolean, at = Date.now()) { if (at < this.modAt) return; this.modAt = at; if (this.mod !== yes) { this.mod = yes; this.tell(); } }
  /** Title, start and viewers now and then: one unit each time. */
  private async info() {
    const d = await this.me.call("GET", `/videos?part=snippet,liveStreamingDetails&id=${this.now!.video}`, COST.look).catch(() => null), v = d?.items?.[0]; if (!v || !this.now) return;
    const l = v.liveStreamingDetails ?? {}; this.now = { ...this.now, title: v.snippet?.title ?? this.now.title, start: Date.parse(l.actualStartTime) || this.now.start, viewers: l.concurrentViewers ? Number(l.concurrentViewers) : null };
  }
  private async read() {
    const since = Date.now(), chat = `liveChatId=${encodeURIComponent(this.chat)}`; let page = "", first = true, bad = 0, asked = 0, over = false;
    const batch = (d: J) => {
      if (d.error) throw oops(d);
      for (const i of d.items ?? []) this.item(i, first && Date.parse(i.snippet?.publishedAt) < since - 10000);
      if (d.items || d.nextPageToken) first = false;
      page = d.nextPageToken ?? page; asked = d.pollingIntervalMillis ?? 0; if (d.offlineAt) over = true;
    };
    while (!this.off.signal.aborted) {
      const t = Date.now(), next = page ? `&pageToken=${encodeURIComponent(page)}` : "", { hours } = await this.how();
      if (t - this.infoAt > 120000 * this.slow) { this.infoAt = t; await this.info(); }
      this.tell();
      try {
        if (this.stream) { let n = 0; const r = await this.me.open(`/liveChat/messages/stream?part=id,snippet,authorDetails&${chat}${next}`, COST.read, this.off.signal); if (r.body) for await (const d of objects(r.body as unknown as AsyncIterable<Uint8Array>)) { n++; batch(d); } if (!n) throw new Error("YouTube sent nothing."); asked = 0; }
        else batch(await this.me.call("GET", `/liveChat/messages?part=id,snippet,authorDetails&maxResults=500&${chat}${next}`, COST.read));
        bad = 0;
      } catch (e) {
        if (this.off.signal.aborted) return;
        const { why = "", status = 0 } = e as { why?: string; status?: number };
        if (OVER.has(why)) return;
        if (e instanceof SignInAgain || usedUp(e)) throw e;
        if (this.stream && (status === 404 || status === 400 || status === 501 || ++bad >= 3)) { this.stream = false; bad = 0; }     // the older way of asking
        else if (++bad > 6) throw e;
        await nap(2000 * (bad + 1) * this.slow, this.off.signal); continue;
      }
      if (over) return;
      const left = this.me.money.max - await this.me.money.used(), still = Math.max(1, hours - (Date.now() - this.now!.start) / 3600_000);
      await nap(Math.max(asked, pace(left, still) - (Date.now() - t)) * this.slow, this.off.signal);
    }
  }
  /** `old`: written before the bot arrived. Never answered. */
  item(i: J, old = false) {
    const s = i.snippet ?? {}, a = i.authorDetails ?? {}, at = Date.parse(s.publishedAt) || Date.now(), name = String(a.displayName ?? "").replace(/^@/, "");
    const ev = (kind: EventKind, amount: number, text = "") => this.event(kind, name, i.id, { amount, text, at, history: old }), money = (d: J = {}) => Number(d.amountMicros ?? 0) / 1e6, d = s.type?.replace(/Event$/, "Details") ?? "", x = s[d] ?? {};
    if (s.type === "superChatEvent") ev("superchat", money(x), `${x.amountDisplayString ?? ""} ${x.userComment ?? ""}`.trim());
    if (s.type === "superStickerEvent") ev("supersticker", money(x), `${x.amountDisplayString ?? ""} ${x.superStickerMetadata?.altText ?? ""}`.trim());
    if (s.type === "newSponsorEvent") ev("member", 1, x.memberLevelName ?? "");
    if (s.type === "memberMilestoneChatEvent") ev("milestone", Number(x.memberMonth) || 1, x.userComment ?? "");
    if (s.type === "membershipGiftingEvent") ev("gift", Number(x.giftMembershipsCount) || 1, x.giftMembershipsLevelName ?? "");
    if (s.type === "giftEvent") ev("jewels", Number(x.jewelsAmount) || 1, x.giftName ?? x.altText ?? "");
    if (s.type !== "textMessageEvent" || old) return;
    const text = String(s.textMessageDetails?.messageText ?? s.displayMessage ?? ""), bots = !!this.bot && a.channelId === this.bot.id;
    if (bots) this.isMod(!!a.isChatModerator || !!a.isChatOwner, at);
    const m: ChatMessage = { ws: this.ws, id: i.id, uid: a.channelId ?? "", name, text, role: youtubeRole(a), at, bot: bots || (a.channelId === this.me.id && this.echo.mine(i.id, text)) };
    this.h.message(m);
  }

  private async side(): Promise<Google> { if ((await this.how()).as === "me") return this.me; if (!this.bot) throw new Error("The SULUBOT channel isn't connected yet."); return this.bot; }
  private here() { if (!this.chat) throw new Error("You aren't live right now."); return this.chat; }
  async send(text: string, o: { low?: boolean } = {}) {
    const chat = this.here(), g = await this.side(), t = [...text].slice(0, LIMIT).join("");
    if (o.low && await g.money.used() > g.money.max * 0.85) return;
    await this.pace.run(async () => { this.echo.sending(t); this.echo.sent((await g.call("POST", "/liveChat/messages?part=snippet", COST.send, { snippet: { liveChatId: chat, type: "textMessageEvent", textMessageDetails: { messageText: t } } })).id); });
  }
  private async guard() { this.here(); const g = await this.side(); if (g === this.bot && this.mod === false) throw new Error("SULUBOT isn't a moderator in this chat yet."); return g; }
  async remove(id: string) { await (await this.guard()).call("DELETE", `/liveChat/messages?id=${encodeURIComponent(id)}`, COST.remove); }
  private async ban_(uid: string, type: string, sec?: number) { return String((await (await this.guard()).call("POST", "/liveChat/bans?part=snippet", COST.ban, { snippet: { liveChatId: this.chat, type, bannedUserDetails: { channelId: uid }, ...(sec ? { banDurationSeconds: String(sec) } : {}) } })).id ?? ""); }
  timeout(uid: string, sec: number) { return this.ban_(uid, "temporary", Math.max(10, Math.min(86400, sec))); }
  ban(uid: string) { return this.ban_(uid, "permanent"); }
  async unban(ref: string) { await (await this.side()).call("DELETE", `/liveChat/bans?id=${encodeURIComponent(ref)}`, COST.ban); }
  /** A song by link (or by name, when that is allowed), checked with YouTube: it exists, may be embedded, isn't too long. */
  async song(q: string, search: boolean, maxSec: number): Promise<Song | string> {
    let id = videoId(q) || (/^[\w-]{11}$/.test(q) ? q : "");
    if (!id) { if (!search) return "send a YouTube link."; id = (await this.me.call("GET", `/search?part=snippet&type=video&videoEmbeddable=true&maxResults=1&safeSearch=strict&q=${encodeURIComponent(q.slice(0, 100))}`, 1)).items?.[0]?.id?.videoId ?? ""; if (!id) return "I found nothing."; }
    const v = (await this.me.call("GET", `/videos?part=snippet,contentDetails,status&id=${id}`, COST.look)).items?.[0]; if (!v) return "that video isn't there.";
    const sec = seconds(v.contentDetails?.duration);
    if (!v.status?.embeddable || v.contentDetails?.contentRating?.ytRating) return "that video can't be played here.";
    if (!sec || v.snippet?.liveBroadcastContent !== "none") return "that is a livestream.";
    if (sec > maxSec) return `that is too long. The most is ${Math.round(maxSec / 60)} minutes.`;
    return { video: id, title: String(v.snippet.title).slice(0, 120), seconds: sec };
  }
}
