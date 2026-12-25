import { defineConfig } from "vitest/config";
// one file at a time: the database tests share one test database
export default defineConfig({ test: { include: ["test/**/*.test.ts"], fileParallelism: false, testTimeout: 20000 } });
