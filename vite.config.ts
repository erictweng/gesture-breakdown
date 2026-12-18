/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from "vite";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { CLIPS } from "./src/clips/script.ts";
import { validateClip } from "./src/harness/replay.ts";

// Dev-only API the recorder page uses to save clips straight into the repo (test/clips/<name>.json).
// Only names from src/clips/script.ts are accepted, and only well-formed clip files.
const CLIPS_DIR = resolve(process.env.CLIPS_DIR ?? "test/clips");
const MAX_BYTES = 8 * 1024 * 1024;

function clipStore(): Plugin {
  return {
    name: "clip-store",
    configureServer(server) {
      server.middlewares.use("/api/clips", (req, res) => {
        const send = (code: number, body: unknown) => { res.statusCode = code; res.setHeader("content-type", "application/json"); res.end(JSON.stringify(body)); };
        const name = decodeURIComponent((req.url ?? "/").replace(/^\/+/, "").split("?")[0]);
        if (req.method === "GET" && !name) {
          mkdirSync(CLIPS_DIR, { recursive: true });
          return send(200, { names: readdirSync(CLIPS_DIR).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)) });
        }
        if (req.method !== "POST") return send(405, { error: "method" });
        if (!CLIPS.some((c) => c.name === name)) return send(400, { error: `unknown clip "${name}"` });
        let size = 0; const chunks: Buffer[] = [];
        req.on("data", (c: Buffer) => { size += c.length; if (size <= MAX_BYTES) chunks.push(c); });
        req.on("end", () => {
          if (size > MAX_BYTES) return send(413, { error: "clip too large" });
          let clip: unknown;
          try { clip = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return send(400, { error: "not JSON" }); }
          if (!validateClip(clip) || clip.name !== name) return send(400, { error: "malformed clip" });
          mkdirSync(CLIPS_DIR, { recursive: true });
          writeFileSync(resolve(CLIPS_DIR, `${name}.json`), JSON.stringify(clip) + "\n");
          send(200, { ok: true, frames: clip.frames.length });
        });
      });
    },
  };
}

export default defineConfig({
  // only this repo's tests (not the renderer checkout in .renderer/, which has its own runner)
  test: { include: ["test/**/*.test.ts"] },
  plugins: [clipStore()],
  server: {
    // Eric opens it from his MacBook through Tailscale HTTPS (the camera needs a secure origin).
    allowedHosts: ["aiberts-mac-mini.tail276d06.ts.net"],
    hmr: false,
  },
  build: { rollupOptions: { input: { main: "index.html", preview: "preview.html", record: "record.html" } } },
});
