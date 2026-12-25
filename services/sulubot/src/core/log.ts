import { db } from "../db/client.js";
import { publish } from "./bus.js";

const HIDE: [RegExp, string][] = [
  [/\b(Bearer|OAuth|Bot)\s+[\w.\-~+/]{8,}=*/gi, "$1 [hidden]"],
  [/\b(access_token|refresh_token|client_secret|device_code|token|password|secret|key|authorization)(["']?\s*[:=]\s*["']?)[^\s"',&}]{4,}/gi, "$1$2[hidden]"],
  [/\bya29\.[\w\-]+|\b1\/\/[\w\-]{20,}|\bAIza[\w\-]{20,}|\bsk-[\w\-]{16,}|\bGOCSPX-[\w\-]{10,}/g, "[hidden]"],
  [/\b[MNO][\w\-]{22,30}\.[\w\-]{5,8}\.[\w\-]{25,}/g, "[hidden]"],                       // a Discord bot token
  [/(postgres(?:ql)?|redis):\/\/[^\s@/]*@/gi, "$1://[hidden]@"],
];
export const redact = (v: unknown) => HIDE.reduce((s, [re, to]) => s.replace(re, to), v instanceof Error ? v.message : String(v)).slice(0, 500);

export async function log(ws: string, level: "info" | "warn" | "error", source: string, text: unknown) {
  const t = redact(text);
  console.log(`${new Date().toISOString()} ${level} ${source} ${t}`);
  try {
    if (ws) { await db.botLog.create({ data: { ws, level, source, text: t } }); await publish(ws, { type: "log", level, source, text: t, at: Date.now() }); }
  } catch { /* logging never breaks the bot */ }
}
