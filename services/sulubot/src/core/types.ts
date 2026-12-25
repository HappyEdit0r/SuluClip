export const PLATFORMS = ["youtube", "twitch", "discord"] as const;
export type Platform = (typeof PLATFORMS)[number];
export const RANK = { everyone: 0, subscriber: 1, vip: 2, moderator: 3, owner: 4 } as const;
export type ChatRole = keyof typeof RANK;

/** One chat message, the same shape whichever platform it came from. */
export interface ChatMessage {
  ws: string; platform: Platform; id: string; channel: string; uid: string; name: string; text: string; role: ChatRole; at: number;
  /** written by a bot, or by us */
  bot?: boolean;
}
export type EventKind = "follow" | "sub" | "gift" | "cheer" | "superchat" | "member" | "raid" | "online" | "offline";
export interface PlatformEvent { ws: string; platform: Platform; kind: EventKind; name: string; amount: number; text: string; dedupe: string; at: number; title?: string; url?: string; history?: boolean }

export interface Card { title: string; text?: string; url?: string; image?: string; color?: number; fields?: { name: string; value: string }[] }
/** What a connected platform can do. */
export interface Port {
  send(text: string, to?: { channel?: string; card?: Card }): Promise<void>;
  remove(m: Pick<ChatMessage, "id" | "channel">): Promise<void>;
  timeout(uid: string, seconds: number, reason: string): Promise<void>;
  ban(uid: string, reason: string): Promise<void>;
}
export type OutJob =
  | { do: "send"; ws: string; platforms: Platform[]; text: string; channel?: string; card?: Card }
  | { do: "remove"; ws: string; platform: Platform; id: string; channel: string }
  | { do: "timeout" | "ban"; ws: string; platform: Platform; uid: string; seconds: number; reason: string }
  | { do: "menu"; ws: string; id: string } | { do: "ticketPanel"; ws: string; channel: string };
export type WorkJob =
  | { do: "clip"; ws: string; id: string } | { do: "announce"; ws: string; id: string }
  | { do: "ai"; ws: string; platform: Platform; channel: string; name: string; text: string }
  | { do: "tick" } | { do: "clean" };
