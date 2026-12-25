import type { Settings } from "./settings.js";
import { RANK, type ChatMessage } from "./types.js";

export type Act = "off" | "log" | "delete" | "warn" | "timeout" | "ban";
export interface Verdict { rule: string; act: Exclude<Act, "off"> }
const HARD: Record<Act, number> = { off: 0, log: 1, delete: 2, warn: 3, timeout: 4, ban: 5 };

/** Letters made plain, so "b.a.d", "BÀD" and "b4d" are still found. Gurmukhi, Devanagari and Urdu keep their signs. */
export function plain(t: string) {
  return t.normalize("NFKD").replace(/[\u0300-\u036f\u200b-\u200f\u2060\ufeff]/g, "").normalize("NFC").toLowerCase()
    .replace(/[@4]/g, "a").replace(/3/g, "e").replace(/1|(?<=[\p{L}\p{N}])[!|](?=[\p{L}\p{N}])/gu, "i").replace(/0/g, "o").replace(/[$5]/g, "s").replace(/7/g, "t");
}
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function hasWord(text: string, words: string[]) {
  const p = plain(text);
  return words.some(w => {
    const x = plain(w).trim(); if (!x) return false;
    const body = [...x].map(c => /\s/.test(c) ? "\\s+" : esc(c)).join(/^[\p{L}\p{N}]+$/u.test(x) ? "[\\s._\\-*]{0,2}" : "");
    return new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, "u").test(p);
  });
}
const LINK = /(?:https?:\/\/|www\.)[^\s]+|\b[a-z0-9][a-z0-9\-]{0,62}\.(?:com|net|org|gg|tv|io|co|me|ly|xyz|live|link|shop|site|online|app|dev|info|ru|in|pk|uk|ca|be)\b(?:\/[^\s]*)?/gi;
export function badLink(text: string, allow: string[]) {
  return (text.match(LINK) ?? []).some(l => {
    const host = l.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#:]/)[0] ?? "";
    return !allow.some(a => { const h = a.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0]; return h && (host === h || host.endsWith("." + h)); });
  });
}
const EMOJI = /\p{Extended_Pictographic}/gu;

/** The strictest rule a message breaks, or null. `same`: how often this person just sent this exact text. */
export function judge(m: ChatMessage, s: Settings["mod"], same: number): Verdict | null {
  if (!s.on || RANK[m.role] >= Math.max(RANK[s.exempt], 1) || RANK[m.role] >= RANK.moderator) return null;
  const letters = m.text.replace(/[^\p{L}]/gu, ""), up = letters.replace(/[^\p{Lu}]/gu, "").length;
  const hits: [string, Act, boolean][] = [
    ["banned word", s.wordsDo, s.words.length > 0 && hasWord(m.text, s.words)],
    ["link", s.linksDo, badLink(m.text, s.allow)],
    ["capital letters", s.capsDo, letters.length >= 10 && up / letters.length * 100 >= s.capsPct],
    ["repeating", s.repeatDo, same >= s.repeatMax],
    ["too many emoji", s.emojiDo, (m.text.match(EMOJI) ?? []).length > s.emojiMax],
    ["too long", s.longDo, [...m.text].length > s.longMax],
  ];
  let best: Verdict | null = null;
  for (const [rule, act, hit] of hits) if (hit && act !== "off" && HARD[act] > HARD[best?.act ?? "off"]) best = { rule, act };
  return best;
}
