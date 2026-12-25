import { fake, type Seen } from "./fake.js";

export const CID = "123456-abcdef.apps.googleusercontent.com";
const item = (id: string, text: string, a: object = {}, ago = 0) => ({ id, snippet: { type: "textMessageEvent", liveChatId: "LC", publishedAt: new Date(Date.now() - ago).toISOString(), textMessageDetails: { messageText: text } }, authorDetails: { channelId: "UCann", displayName: "@Ann", ...a } });
/** A pretend Google: sign-in, two channels, one livestream with a chat that can be written to. */
export async function pretend(port = 18801) {
  const g = { item, live: true, canStream: true, mods: [] as string[], chat: [] as object[], sent: [] as { by: string; text: string }[], removed: [] as string[], bans: [] as any[], signedIn: "UCbot", waitFor: 0, fail: null as null | ((r: Seen) => { status: number; body: unknown } | undefined), refreshes: 0, seen: [] as Seen[], close: async () => {} };
  const who = (r: Seen) => String(r.headers.authorization).includes("bot") ? "UCbot" : "UCme";
  const s = await fake(port, r => {
    const bad = g.fail?.(r); if (bad) return bad;
    const u = new URL("http://x" + r.path), p = u.pathname.replace("/youtube/v3", "");
    if (p === "/device/code") return { body: { device_code: "DEV", user_code: "ABCD-EFGH", verification_url: "https://www.google.com/device", expires_in: 1800, interval: 1 } };
    if (p === "/token" && String(r.body).includes("device_code")) return g.waitFor-- > 0 ? { status: 428, body: { error: "authorization_pending" } } : { body: { access_token: g.signedIn === "UCbot" ? "bot-acc" : "me-acc", refresh_token: "ref-secret", expires_in: 3600 } };
    if (p === "/token") { g.refreshes++; return { body: { access_token: String(r.body).includes("bot") ? "bot-new" : "me-new", expires_in: 3600 } }; }
    if (p === "/revoke") return { body: {} };
    if (p === "/channels") return { body: { items: [{ id: who(r), snippet: { title: who(r) === "UCbot" ? "SULUBOT" : "JIA PLAYS" } }] } };
    if (p === "/liveBroadcasts") return { body: { items: g.live ? [{ id: "VID00000001", snippet: { title: "Ranked night", liveChatId: "LC", actualStartTime: new Date(Date.now() - 3720_000).toISOString() } }] : [] } };
    if (p === "/videos" && u.searchParams.get("part")!.includes("contentDetails")) { const id = u.searchParams.get("id"); return { body: { items: id === "gone0000000" ? [] : [{ id, snippet: { title: `Song ${id}`, liveBroadcastContent: "none" }, contentDetails: { duration: id === "long0000000" ? "PT2H" : "PT3M20S" }, status: { embeddable: id !== "noembed0000" } }] } }; }
    if (p === "/videos") return { body: { items: [{ id: "VID00000001", snippet: { title: "Ranked night" }, liveStreamingDetails: { actualStartTime: new Date(Date.now() - 3720_000).toISOString(), concurrentViewers: "42" } }] } };
    if (p === "/search") return { body: { items: [{ id: { videoId: "found000000" } }] } };
    if (p === "/liveChat/moderators" && r.method === "GET") return { body: { items: g.mods.map(id => ({ snippet: { moderatorDetails: { channelId: id } } })) } };
    if (p === "/liveChat/moderators") { g.mods.push(r.body.snippet.moderatorDetails.channelId); return { body: { id: "mod1" } }; }
    if (p === "/liveChat/bans" && r.method === "POST") { g.bans.push({ by: who(r), ...r.body.snippet }); return { body: { id: `ban${g.bans.length}` } }; }
    if (p === "/liveChat/bans") return { status: 204 };
    if (p === "/liveChat/messages" && r.method === "POST") { const text = r.body.snippet.textMessageDetails.messageText, id = `own${g.sent.length}`; g.sent.push({ by: who(r), text }); g.chat.push(item(id, text, { channelId: who(r), displayName: who(r) === "UCbot" ? "SULUBOT" : "JIA PLAYS", isChatModerator: g.mods.includes(who(r)), isChatOwner: who(r) === "UCme" })); return { body: { id } }; }
    if (p === "/liveChat/messages" && r.method === "DELETE") { g.removed.push(u.searchParams.get("id")!); return { status: 204 }; }
    if (p.startsWith("/liveChat/messages")) {
      if (p.endsWith("/stream") && !g.canStream) return { status: 404, body: { error: { code: 404, message: "nope" } } };
      const from = Number(u.searchParams.get("pageToken") ?? 0), d = { kind: "youtube#liveChatMessageListResponse", nextPageToken: String(g.chat.length), items: g.chat.slice(from), ...(p.endsWith("/stream") ? {} : { pollingIntervalMillis: 1000 }), ...(g.live ? {} : { offlineAt: new Date().toISOString() }) };
      return { body: p.endsWith("/stream") ? [d] : d };
    }
    return undefined;
  });
  g.seen = s.seen; g.close = s.close; return g;
}
