import { buildApi } from "../core/api.js";
import { env } from "../core/config.js";
import { Hub } from "../core/hub.js";
import { startJobs } from "../core/jobs.js";
import { migrate } from "../database/migrate.js";

export const api = async () => { await migrate(); const f = await buildApi(); await f.listen({ host: env.host, port: env.port }); return () => f.close(); };
export const bot = async () => { const h = new Hub(); await h.start(); return () => h.stop(); };
export const jobs = () => startJobs();
