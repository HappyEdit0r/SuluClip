/** SuluBot is for YouTube Live only. The database still has a platform column; this is what goes in it. */
export const YT = "youtube";
export const RANK = { everyone: 0, member: 1, regular: 2, moderator: 3, owner: 4 } as const;
export type ChatRole = keyof typeof RANK;
export const CHAT_ROLES = ["everyone", "member", "regular", "moderator", "owner"] as const;

export interface ChatMessage {
  ws: string; id: string; uid: string; name: string; text: string; role: ChatRole; at: number;
  /** written by SULUBOT itself */
  bot?: boolean;
}
export const EVENTS = ["superchat", "supersticker", "member", "milestone", "gift", "jewels", "online", "offline"] as const;
export type EventKind = (typeof EVENTS)[number];
export interface StreamEvent { ws: string; kind: EventKind; name: string; amount: number; text: string; dedupe: string; at: number; title?: string; url?: string; history?: boolean }
/** The livestream the bot is in right now. */
export interface Live { video: string; title: string; start: number; viewers: number | null }

export interface Song { video: string; title: string; seconds: number }
/** What the bot can do in the chat it is in. `low`: nice to have, left out when YouTube's allowance runs low. */
export interface Port {
  send(text: string, o?: { low?: boolean }): Promise<void>;
  remove(id: string): Promise<void>;
  /** Both give back YouTube's id of the ban, which undoes it. */
  timeout(uid: string, seconds: number): Promise<string>;
  ban(uid: string): Promise<string>;
  unban(ref: string): Promise<void>;
  /** a video for the song list, or why not */
  song(q: string, search: boolean, maxSec: number): Promise<Song | string>;
}
export type OutJob =
  | { do: "send"; ws: string; text: string; low?: boolean }
  | { do: "remove"; ws: string; id: string }
  | { do: "timeout" | "ban"; ws: string; uid: string; seconds: number; log?: string }
  | { do: "unban"; ws: string; ref: string };
export type WorkJob =
  | { do: "clip"; ws: string; id: string } | { do: "announce"; ws: string; id: string }
  | { do: "ai"; ws: string; name: string; text: string; to?: string }
  | { do: "tick" } | { do: "clean" };
