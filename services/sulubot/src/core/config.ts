import { readFileSync } from "node:fs";

const get = (k: string, d = "") => {
  const f = process.env[k + "_FILE"];
  if (f) return readFileSync(f, "utf8").trim();
  return (process.env[k] ?? d).trim();
};
const num = (k: string, d: number) => { const n = Number(get(k)); return Number.isFinite(n) && n > 0 ? n : d; };

export const env = {
  databaseUrl: get("SULUBOT_DATABASE_URL", "postgresql://sulubot@127.0.0.1:5432/sulubot"),
  redisUrl: get("SULUBOT_REDIS_URL", "redis://127.0.0.1:6379"),
  /** shared with SuluClip: signs every request between the two */
  secret: get("SULUBOT_SECRET"),
  /** only SuluBot has this one: locks the platform keys in the database */
  key: get("SULUBOT_KEY"),
  suluclipUrl: get("SULUCLIP_INTERNAL_URL", "http://127.0.0.1:8787").replace(/\/+$/, ""),
  host: get("SULUBOT_HOST", "127.0.0.1"),
  port: num("SULUBOT_PORT", 8788),
  aiAtOnce: num("SULUBOT_AI_AT_ONCE", 1),
  youtubeUnits: num("SULUBOT_YOUTUBE_UNITS", 9000),
  prefix: get("SULUBOT_REDIS_PREFIX", "sb"),
  /** a pretend Google on this same computer, for tests only: anything else is ignored, so keys can't be sent elsewhere */
  practice: (/^http:\/\/127\.0\.0\.1:\d+$/.exec(get("SULUBOT_PRACTICE_GOOGLE")) ?? [""])[0],
};

export function needSecrets() {
  const bad = [["SULUBOT_SECRET", env.secret], ["SULUBOT_KEY", env.key]].filter(([, v]) => (v ?? "").length < 32).map(([k]) => k);
  if (bad.length) throw new Error(`${bad.join(" and ")} must be set, at least 32 characters each. SETUP-SULUBOT makes them for you.`);
  if (env.secret === env.key) throw new Error("SULUBOT_SECRET and SULUBOT_KEY must be different.");
}
