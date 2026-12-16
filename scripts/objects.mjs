// Builds one live breakdown page per library object from the Artifact Renderer, pinned to the commit in
// renderer.lock.json, into public/objects/<id>/ (gitignored, like the MediaPipe assets).
//
//   npm run objects                       clones the renderer into .renderer/ at the pinned commit (first run), builds
//   RENDERER_DIR=../artifact-renderer-x   use a local checkout instead (must be AT the pinned commit, or pass --any)
//
// Why not an npm git dependency: the renderer is a private repo with heavy dev tooling (Playwright, HyperFrames);
// we only need its build functions, run once, at a commit we choose. The pin makes the build reproducible.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const lock = JSON.parse(readFileSync("renderer.lock.json", "utf8"));
const any = process.argv.includes("--any");
const git = (dir, ...args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" }).trim();

let dir = process.env.RENDERER_DIR ? resolve(process.env.RENDERER_DIR) : resolve(".renderer");
if (!process.env.RENDERER_DIR) {
  if (!existsSync(join(dir, ".git"))) execFileSync("git", ["clone", "--quiet", lock.repo, dir], { stdio: "inherit" });
  if (git(dir, "rev-parse", "HEAD") !== lock.commit) {
    try { git(dir, "cat-file", "-e", `${lock.commit}^{commit}`); } catch { git(dir, "fetch", "--quiet", "origin"); }
    git(dir, "checkout", "--quiet", "--detach", lock.commit);
  }
  if (!existsSync(join(dir, "node_modules"))) execFileSync("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd: dir, stdio: "inherit" });
}
const head = git(dir, "rev-parse", "HEAD");
if (head !== lock.commit && !any) {
  console.error(`renderer at ${head.slice(0, 7)} but renderer.lock.json pins ${lock.commit.slice(0, 7)} (pass --any to build anyway)`);
  process.exit(1);
}

const mod = (p) => import(pathToFileURL(join(dir, p)).href);
const { loadFormats } = await mod("src/formats.mjs");
const { validate } = await mod("src/validate.mjs");
const { buildArtifact } = await mod("src/live.mjs");
const formats = loadFormats();
const out = resolve("public/objects");
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });

const ids = readdirSync(join(dir, "objects")).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort();
const list = [];
for (const id of ids) {
  const o = JSON.parse(readFileSync(join(dir, "objects", `${id}.json`), "utf8"));
  const sb = { format: "breakdown", slots: { object: { value: id }, title: { value: String(o.name || id).slice(0, 40) } } };
  const v = validate(sb, formats);
  if (!v.ok) { console.error(`✗ ${id}: ${v.errors.map((e) => e.code).join(", ")}`); process.exit(1); }
  await buildArtifact(sb, v.values, formats.breakdown, join(out, id), id, { video: false });
  list.push({ id, name: o.name || id, parts: (o.parts || []).length });
  console.log(`✓ ${id}`);
}
writeFileSync(join(out, "index.json"), JSON.stringify({ renderer: head, objects: list }, null, 2) + "\n");
console.log(`${list.length} objects → public/objects (renderer ${head.slice(0, 7)})`);
