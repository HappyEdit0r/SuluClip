process.env.SULUBOT_SECRET ??= "test-secret-test-secret-test-secret-1";
process.env.SULUBOT_KEY ??= "test-key-test-key-test-key-test-key-2";
process.env.SULUBOT_DATABASE_URL ??= "postgresql://postgres@127.0.0.1:55432/sulubot_test";
process.env.SULUBOT_REDIS_URL ??= "redis://127.0.0.1:56379/5";
process.env.SULUBOT_REDIS_PREFIX ??= "sbtest";
process.env.SULUCLIP_INTERNAL_URL ??= "http://127.0.0.1:18787";
process.env.SULUBOT_PRACTICE_GOOGLE = "http://127.0.0.1:18801";                 // a pretend Google: nothing here ever talks to the real one
// These tests empty the database and the Redis they are given, so they only accept ones that are plainly for testing.
const dbName = new URL(process.env.SULUBOT_DATABASE_URL).pathname.slice(1);
if (!dbName.endsWith("_test") || process.env.SULUBOT_REDIS_PREFIX !== "sbtest") throw new Error(`Refusing to run: the tests would empty the database "${dbName}". Use one whose name ends in _test.`);
if (!["127.0.0.1", "localhost", "[::1]"].includes(new URL(process.env.SULUBOT_REDIS_URL).hostname)) throw new Error("Refusing to run: the tests would empty a Redis that isn't on this computer.");
