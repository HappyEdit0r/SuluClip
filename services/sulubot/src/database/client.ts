import { PrismaPg } from "@prisma/adapter-pg";
import { env } from "../core/config.js";
import { PrismaClient } from "../gen/client.js";

export const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: env.databaseUrl, max: 10 }) });
