import type { ACTS, Settings } from "../core/settings.js";
import { RANK, type ChatMessage } from "../core/types.js";

export type Act = (typeof ACTS)[number];
export interface Verdict { rule: string; act: Exclude<Act, "off"> }
const HARD: Record<Act, number> = { off: 0, log: 1, review: 2, delete: 3, warn: 4, timeout: 5, ban: 6 };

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
const LINK = /(?:https?:\/\/|www\.)[^\s]+|\b[a-z0-9][a-z0-9\-]{0,62}\.(?:com|net|org|gg|tv|io|co|me|ly|be|xyz|live|link|shop|site|online|app|dev|info|top|ru|in|pk|uk|ca)\b(?:\/[^\s]*)?/gi;
const host = (l: string) => l.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#:]/)[0] ?? "";
export function badLink(text: string, allow: string[]) {
  return (text.match(LINK) ?? []).some(l => { const h = host(l); return !allow.some(a => { const ok = host(a); return ok && (h === ok || h.endsWith("." + ok)); }); });
}
/** Things that nearly always are a trick to get money or an account. */
const SCAM = [
  /\bfree\s+(?:v-?\s?bucks|robux|nitro|gift\s?cards?|skins?|diamonds|uc|iphone|crypto|bitcoin|btc)\b/i, /\b(?:v-?\s?bucks|robux|uc|diamonds?)\s+(?:generator|hack|giveaway\s+(?:at|on|link))\b/i,
  /\b(?:double|2x|multiply)\s+(?:your|ur)\s+(?:money|btc|bitcoin|crypto|eth)\b/i, /\b(?:dm|text|message|contact|whats\s?app|telegram)\b.{0,30}(?:\+?\d[\d\s\-]{8,}|t\.me\/|wa\.me\/)/i,
  /\b(?:you(?:'ve| have)?|u)\s+(?:won|win|been\s+selected|are\s+(?:the|a)\s+winner)\b.{0,60}(?:click|link|claim|dm|telegram|whats\s?app|https?:|t\.me)/i, /\b(?:buy|cheap|get)\s+(?:cheap\s+|real\s+)?(?:followers|subscribers|subs|views|viewers|likes)\b/i,
  /\b(?:earn|make)\s+(?:up\s?to\s+)?[$₹£€]?\s?\d[\d,.]*\s?(?:k|\$|₹|usd|dollars|rupees)?\s*(?:per|a|every|\/)\s*(?:day|week|hour|month)\b/i,
];
export const scam = (t: string) => SCAM.some(r => r.test(t.normalize("NFKC")));
/** Wishing harm on somebody. A guess from the words alone, so it never leads to a ban. */
const HARM = [/\bk\W?y\W?s\b/i, /\bkill\s+(?:ur|your)\s?self\b/i, /\b(?:go|just|please)\s+(?:and\s+)?die\b/i, /\bhope\s+(?:you|u)\s+die\b/i, /\bi(?:'ll| will|'m gonna| am going to)\s+(?:kill|find|beat|hurt)\s+(?:you|u)\b/i, /\bnobody\s+(?:likes|loves|wants)\s+(?:you|u)\b/i, /\b(?:mar|marr)\s+(?:ja|jaa|jao)\b/i];
export const harass = (t: string) => HARM.some(r => r.test(t.normalize("NFKC")));
const EMOJI = /\p{Extended_Pictographic}|:[a-z0-9_\-]{2,40}:/giu, NAMES = /(?<![\p{L}\p{N}.])@[\p{L}\p{N}_.\-]{2,}/gu;

/** How often: the same text from this person in a minute, and messages from them in ten seconds. */
export interface Often { same: number; fast: number }
/** The strictest rule a message breaks, or null. `pass`: a moderator allowed this person one link. */
export function judge(m: ChatMessage, s: Settings["mod"], n: Often, pass = false): Verdict | null {
  if (!s.on || RANK[m.role] >= RANK.moderator || (s.exempt !== "everyone" && RANK[m.role] >= RANK[s.exempt])) return null;
  const letters = m.text.replace(/[^\p{L}]/gu, ""), up = letters.replace(/[^\p{Lu}]/gu, "").length;
  const hits: [string, Act, boolean][] = [
    ["blocked word", s.wordsDo, s.words.length > 0 && hasWord(m.text, s.words)],
    ["scam", s.scamDo, scam(m.text)],
    ["harassment", s.harassDo, harass(m.text)],
    ["link", pass ? "off" : s.linksDo, badLink(m.text, s.allow)],
    ["too many @names", s.mentionsDo, new Set(m.text.toLowerCase().match(NAMES) ?? []).size > s.mentionsMax],
    ["too fast", s.floodDo, n.fast > s.floodMax],
    ["capital letters", s.capsDo, letters.length >= 10 && up / letters.length * 100 >= s.capsPct],
    ["repeating", s.repeatDo, n.same >= s.repeatMax],
    ["too many emoji", s.emojiDo, (m.text.match(EMOJI) ?? []).length > s.emojiMax],
    ["too long", s.longDo, [...m.text].length > s.longMax],
  ];
  let best: Verdict | null = null;
  for (const [rule, act, hit] of hits) if (hit && act !== "off" && HARD[act] > HARD[best?.act ?? "off"]) best = { rule, act };
  return best;
}
