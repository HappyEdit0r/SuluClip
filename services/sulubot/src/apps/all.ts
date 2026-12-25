/** All three parts in one program, for a home computer. On a server they run apart (docker-compose.sulubot.yml), so a
 *  busy one can't hold up the others. */
import { api, bot, jobs } from "./parts.js";
import { run } from "./run.js";

void (async () => { await run("api", api); await run("bot", bot); await run("jobs", jobs); })();
