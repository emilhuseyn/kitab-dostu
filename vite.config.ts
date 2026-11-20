/// <reference types="vitest" />
import { defineConfig, loadEnv, type Plugin } from "vite";
import { handleExplain } from "./src/server/handler.js";

// In development the same handler as the Vercel function answers /api/explain, with the key from .env.
function devApi(env: Record<string, string>): Plugin {
  return {
    name: "kitab-dostu-dev-api",
    configureServer(server) {
      server.middlewares.use("/api/explain", (req, res) => {
        const chunks: Buffer[] = [];
        req.on("data", (c: Buffer) => chunks.push(c));
        req.on("end", async () => {
          const out = await handleExplain(req.method ?? "GET", "dev", Buffer.concat(chunks).toString("utf8"), env);
          res.statusCode = out.status;
          res.setHeader("content-type", "application/json; charset=utf-8");
          res.end(JSON.stringify(out.body));
        });
      });
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [devApi(loadEnv(mode, process.cwd(), ""))],
  test: { include: ["tests/**/*.test.ts"] },
}));
