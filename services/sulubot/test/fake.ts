import { createServer, type IncomingMessage, type Server } from "node:http";
export interface Seen { method: string; path: string; body: any; headers: IncomingMessage["headers"] }
/** A stand-in web service. `answer` gets each request and says what comes back. */
export async function fake(port: number, answer: (r: Seen) => { status?: number; body?: unknown } | undefined): Promise<{ seen: Seen[]; server: Server; close(): Promise<void> }> {
  const seen: Seen[] = [], server = createServer((q, r) => { let b = ""; q.on("data", d => b += d); q.on("end", () => { let body: any = b; try { body = JSON.parse(b); } catch { /* a form */ } const x = { method: q.method!, path: q.url!, body, headers: q.headers }; seen.push(x); const a = answer(x) ?? { status: 404, body: {} }; r.writeHead(a.status ?? 200, { "content-type": "application/json" }); r.end((a.status ?? 200) === 204 ? "" : JSON.stringify(a.body ?? {})); }); });
  await new Promise<void>(r => server.listen(port, "127.0.0.1", r));
  return { seen, server, close: () => new Promise(r => { server.closeAllConnections(); server.close(() => r()); }) };
}
export const until = async (f: () => unknown, ms = 8000) => { const t = Date.now(); for (;;) { const v = await f(); if (v) return v; if (Date.now() - t > ms) throw new Error("It never happened."); await new Promise(r => setTimeout(r, 40)); } };
