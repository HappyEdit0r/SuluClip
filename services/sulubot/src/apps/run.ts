import { closeBus, redis } from "../core/bus.js";
import { env, needSecrets } from "../core/config.js";
import { redact } from "../security/log.js";
import { db } from "../database/client.js";

/** Starts a part of SuluBot, says "still here" every 15 seconds, and stops it tidily. */
export async function run(name: string, start: () => Promise<() => unknown>) {
  try { needSecrets(); } catch (e) { console.error((e as Error).message); process.exit(2); }
  process.on("unhandledRejection", e => console.error("unhandled:", redact(e)));
  const stop = await start().catch(e => { console.error(`${name} could not start:`, redact(e)); process.exit(1); });
  const beat = () => redis.set(`${env.prefix}:beat:${name}`, Date.now()).catch(() => {}), t = setInterval(beat, 15000); void beat();
  console.log(`SuluBot ${name} is running.`);
  let going = false;
  const bye = async () => { if (going) return; going = true; clearInterval(t); setTimeout(() => process.exit(0), 10000).unref(); await Promise.resolve(stop()).catch(() => {}); await closeBus(); await db.$disconnect(); process.exit(0); };
  process.on("SIGTERM", bye); process.on("SIGINT", bye);
}
