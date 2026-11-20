/// <reference types="vitest" />
import { defineConfig, loadEnv, type Plugin } from "vite";
import { handleExplain, handleSpeak } from "./src/server/handler.js";

type Handler = (method: string, ip: string, body: string, env: Record<string, string>) => Promise<{ status: number; body: unknown }>;

// In development the same handlers as the Vercel functions answer /api/*, with the key from .env.
function devApi(env: Record<string, string>): Plugin {
  const routes: Record<string, Handler> = { "/api/explain": handleExplain, "/api/speak": handleSpeak };
  return {
    name: "kitab-dostu-dev-api",
    configureServer(server) {
      for (const [path, handle] of Object.entries(routes)) {
        server.middlewares.use(path, (req, res) => {
          const chunks: Buffer[] = [];
          req.on("data", (c: Buffer) => chunks.push(c));
          req.on("end", async () => {
            const out = await handle(req.method ?? "GET", "dev", Buffer.concat(chunks).toString("utf8"), env);
            res.statusCode = out.status;
            res.setHeader("content-type", "application/json; charset=utf-8");
            res.end(JSON.stringify(out.body));
          });
        });
      }
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [devApi(loadEnv(mode, process.cwd(), ""))],
  test: { include: ["tests/**/*.test.ts"] },
}));
