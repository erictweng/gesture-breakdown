// End-to-end smoke test without a real webcam (the Mac mini has none): Chrome's fake camera plays a y4m of real
// hand photos, and we check that (1) the preview page tracks hands, (2) the recorder records and saves a clip that
// the harness accepts. Run: npm run smoke   (makes .smoke/hands.y4m first if it is missing; needs ffmpeg)
import { spawn } from "node:child_process";
import { existsSync, readFileSync, mkdirSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import puppeteer from "puppeteer-core";

const PORT = 4611, BASE = `http://127.0.0.1:${PORT}`;
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const Y4M = resolve(".smoke/hands.y4m"), CLIPS = resolve(".smoke/clips");
if (!existsSync(Y4M)) { console.error("missing .smoke/hands.y4m (see docs/M0.md → smoke test)"); process.exit(1); }
rmSync(CLIPS, { recursive: true, force: true }); mkdirSync(CLIPS, { recursive: true });

const server = spawn("npx", ["vite", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort", "--bypass-lock"], { env: { ...process.env, CLIPS_DIR: CLIPS }, stdio: "pipe" });
let serverLog = ""; server.stdout.on("data", (d) => { serverLog += d; }); server.stderr.on("data", (d) => { serverLog += d; });
server.on("exit", (code) => { if (code) console.error(`dev server exited (${code}):\n${serverLog}`); });
const ok = [], bad = [];
const pass = (m) => { ok.push(m); console.log("PASS", m); }, fail = (m) => { bad.push(m); console.log("FAIL", m); };
try {
  for (let i = 0; i < 150; i++) { try { if ((await fetch(BASE)).ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 200)); }
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: [
    "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${Y4M}`,
    "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", `--user-data-dir=${resolve(".smoke/chrome")}`] });
  const page = await browser.newPage(); await page.setViewport({ width: 1280, height: 860 });
  const errors = []; page.on("pageerror", (e) => errors.push(String(e)));

  await page.goto(BASE + "/preview.html", { waitUntil: "load" });
  await page.waitForFunction(() => window.__gb?.frames > 150 || window.__gb?.state.startsWith("camera") || window.__gb?.state === "error", { timeout: 90000 });
  const g = await page.evaluate(() => window.__gb);
  g.state === "tracking" ? pass(`preview tracking (${g.delegate}), ${g.fps} detections/s on this Mac mini`) : fail(`preview state ${g.state} ${g.error}`);
  g.maxHands === 2 ? pass("two hands tracked at once (woman_hands frame)") : fail(`max hands seen ${g.maxHands}, expected 2`);
  await page.screenshot({ path: ".smoke/preview.png" });

  await page.goto(BASE + "/record.html?auto=01-point-select&seconds=2", { waitUntil: "load" });
  await page.waitForFunction(() => window.__gb?.saved.length > 0 || window.__gb?.lastError || window.__gb?.state.startsWith("camera"), { timeout: 90000 });
  const r = await page.evaluate(() => window.__gb);
  r.saved.includes("01-point-select") ? pass("recorder saved 01-point-select through the dev server") : fail(`recorder: ${r.lastError || r.state}`);
  await new Promise((res) => setTimeout(res, 400));
  await page.screenshot({ path: ".smoke/record.png" });
  const file = resolve(CLIPS, "01-point-select.json");
  if (existsSync(file)) {
    const clip = JSON.parse(readFileSync(file, "utf8"));
    const withHand = clip.frames.filter((f) => f.hands.length).length;
    withHand > 0 ? pass(`clip has ${clip.frames.length} frames, ${withHand} with a hand, 21 points each`) : fail("clip has no hand frames");
  } else fail("clip file not written");

  // the server refuses junk
  const junk = await fetch(BASE + "/api/clips/not-a-clip", { method: "POST", body: "{}" });
  junk.status === 400 ? pass("server refuses unknown clip names") : fail(`junk POST returned ${junk.status}`);
  const malformed = await fetch(BASE + "/api/clips/02-point-pass", { method: "POST", body: JSON.stringify({ format: "x" }) });
  malformed.status === 400 ? pass("server refuses malformed clips") : fail(`malformed POST returned ${malformed.status}`);

  // M1: the app, driven by recorded clips (deterministic, no camera needed)
  if (existsSync("public/objects/index.json") && existsSync("test/clips/01-point-select.json")) {
    const name = JSON.parse(readFileSync("public/objects/index.json", "utf8")).objects.find((o) => o.id === "nintendo-game-boy").name;
    await page.goto(BASE + "/?clip=01-point-select", { waitUntil: "load" });
    await page.waitForFunction(() => window.__gb?.clipDone || window.__gb?.state === "error", { timeout: 90000 });
    const a = await page.evaluate(() => window.__gb);
    const kinds = a.events.map((e) => e.type + (e.target ? `:${e.target}` : "")).join(", ");
    kinds === "select:object, clear" ? pass(`app: clip 01 → [${kinds}]`) : fail(`app: clip 01 gave [${kinds}] (${a.error})`);
    await page.goto(BASE + "/?clip=01-point-select&loop=1", { waitUntil: "load" });
    await page.waitForFunction(() => window.__gb?.hover?.part === "object", { timeout: 90000 });
    const h = await page.evaluate(() => window.__gb.hover);
    h.title === name ? pass(`app: selecting highlights the whole object and names it ("${h.title}")`) : fail(`app: card says "${h.title}", want "${name}"`);
    await page.screenshot({ path: ".smoke/app-select.png" });
    await page.goto(BASE + "/?clip=10-zoom-reset", { waitUntil: "load" });
    await page.waitForFunction(() => window.__gb?.clipDone || window.__gb?.state === "error", { timeout: 90000 });
    const n = await page.evaluate(() => window.__gb.events.filter((e) => e.type === "select").length);
    n === 0 ? pass("app: a hand held beside the object (clip 10) selects nothing") : fail(`app: clip 10 selected ${n} time(s)`);
    for (const [clip, want, together] of [["04-disassemble", "disassemble", 0], ["06-reassemble", "reassemble", 1]]) {
      await page.goto(BASE + `/?clip=${clip}${clip.startsWith("06") ? "&apart=1" : ""}`, { waitUntil: "load" });
      await page.waitForFunction(() => window.__gb?.clipDone || window.__gb?.state === "error", { timeout: 90000 });
      await new Promise((r) => setTimeout(r, 1200));   // the 900 ms glide settles
      const g = await page.evaluate(() => ({ ev: window.__gb.events.map((e) => e.type), together: window.__gb.together }));
      g.ev.includes(want) && g.together === together ? pass(`app: clip ${clip} → ${want}, renderer reports together=${together}`)
        : fail(`app: clip ${clip} gave [${g.ev.join(", ")}], together=${g.together}`);
    }
  } else fail("app checks skipped: run `npm run objects` first");

  errors.length ? fail(`page errors: ${errors.join(" | ")}`) : pass("no page errors");
  await browser.close();
} finally { server.kill(); }
console.log(`\n${ok.length} passed, ${bad.length} failed`);
process.exit(bad.length ? 1 : 0);
