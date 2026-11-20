import type { IncomingMessage, ServerResponse } from "node:http";
import { handleSpeak } from "../src/server/handler.js";

export const config = { maxDuration: 30 };

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const ip = String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim() || req.socket.remoteAddress || "";
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req as AsyncIterable<Buffer>) {
    size += c.length;
    if (size > 8192) {
      res.writeHead(413, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: "Sorğu çox böyükdür." }));
      return;
    }
    chunks.push(c);
  }
  const out = await handleSpeak(req.method ?? "GET", ip, Buffer.concat(chunks).toString("utf8"), process.env);
  res.writeHead(out.status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(out.body));
}
