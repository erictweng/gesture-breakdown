// The app (M1): webcam (or a recorded clip) → hand tracking → processor (M1 stand-in) → smoothed cursor → renderer.
import { CAMERA_MESSAGE, type CameraError } from "../vision/landmarker";
import { drawFrame, HAND_COLOURS } from "../vision/draw";
import { TIMING, type Command, type FrameIn } from "../processor/types";
import { createStandIn } from "./standin";
import { createProcessor } from "../processor";
import { OneEuro2 } from "./oneEuro";
import { cameraToStage, cursorVisible } from "./mapping";
import { RendererBridge, type Detail } from "./renderer";
import { cameraSource, clipSource, type Source } from "./source";

const $ = (id: string) => document.getElementById(id)!;
const params = new URLSearchParams(location.search);
type Ev = { t: number; type: string; target?: string };
const gb = ((window as any).__gb = { together: 1 as 0 | 1, state: "loading", frames: 0, fps: 0, object: "", events: [] as Ev[], hover: null as { part: string | null; title: string | null } | null, cursors: {} as Record<number, { x: number; y: number }>, hold: null as { gesture: string; target: string; p: number } | null, clipDone: false, error: "" });

// ---- stage: the renderer page (1440×960) scaled to fit, with the cursor layer on top ----
const stage = $("stage"), bridge = new RendererBridge($("frame-host"));
const cursorCanvas = $("cursors") as HTMLCanvasElement, cctx = cursorCanvas.getContext("2d")!;
const fit = () => {
  const w = stage.clientWidth, h = stage.clientHeight;
  bridge.frame.style.transform = `scale(${w / 1440})`;
  cursorCanvas.width = w * devicePixelRatio; cursorCanvas.height = h * devicePixelRatio;
};
new ResizeObserver(fit).observe(stage);

// ---- name card: whatever the renderer says is highlighted ----
bridge.onHover = (part: string | null, d: Detail) => {
  gb.hover = { part, title: d?.title ?? null };
  $("card").hidden = !part;
  $("card-title").textContent = d?.title ?? ""; $("card-text").textContent = d?.text ?? "";
};

// ---- object picker (mouse / keyboard ← →) ----
const picker = $("object") as HTMLSelectElement;
let objects: { id: string; name: string }[] = [];
const choose = (id: string) => { gb.object = id; picker.value = id; bridge.load(id, params.get("apart") !== "1"); selected = null; bridge.onHover(null, null);
  const u = new URL(location.href); u.searchParams.set("object", id); history.replaceState(null, "", u); };
picker.onchange = () => choose(picker.value);
addEventListener("keydown", (e) => {
  if (e.target instanceof HTMLSelectElement || !objects.length) return;
  const k = objects.findIndex((o) => o.id === gb.object);
  if (e.key === "ArrowRight") choose(objects[(k + 1) % objects.length].id);
  if (e.key === "ArrowLeft") choose(objects[(k - 1 + objects.length) % objects.length].id);
});

// ---- command router: processor commands → renderer messages ----
let selected: string | null = null;
function route(cmd: Command, t: number) {
  gb.events.push({ t: Math.round(t), type: cmd.type, ...("target" in cmd ? { target: cmd.target } : {}) });
  if (cmd.type === "select") { selected = cmd.target; bridge.highlight(cmd.target); }
  else if (cmd.type === "clear") { selected = null; bridge.highlight(null); }
  else if (cmd.type === "disassemble") { selected = null; bridge.highlight(null); bridge.setTogether(0); }
  else if (cmd.type === "reassemble") { selected = null; bridge.highlight(null); bridge.setTogether(1); }
  // zoom / zoomReset: M3
}

async function main() {
  const res = await fetch("/objects/index.json");
  if (!res.ok) throw new Error("no objects built yet: run `npm run objects`");
  objects = (await res.json()).objects;
  for (const o of objects) picker.append(new Option(o.name, o.id));
  choose(objects.some((o) => o.id === params.get("object")) ? params.get("object")! : "nintendo-game-boy");

  let source: Source;
  const clip = params.get("clip");
  try { source = clip ? await clipSource(clip, params.get("loop") === "1") : await cameraSource($("video") as HTMLVideoElement); }
  catch (e) {
    const kind = (e as { kind?: CameraError }).kind;
    gb.state = kind ? "camera-" + kind : "error"; gb.error = String(e);
    $("status").textContent = kind ? CAMERA_MESSAGE[kind] : String((e as Error).message ?? e); $("status").hidden = false; return;
  }
  const preview = $("preview") as HTMLCanvasElement, pctx = preview.getContext("2d")!;
  preview.width = source.width; preview.height = source.height;
  $("mode").textContent = `${source.kind === "clip" ? `replaying ${clip}` : "camera"}${params.get("proc") === "standin" ? " · M1 stand-in" : ""}`;

  // the real processor (src/processor, M2); ?proc=standin brings back the M1 stand-in for comparison
  const standin = params.get("proc") === "standin";
  const proc = standin ? createStandIn() : createProcessor(), t0 = performance.now();
  const filters = new Map<number, OneEuro2>();
  const dwell = new Map<number, { target: string | null; since: number }>();
  let lastSeen = -Infinity, sawHand = false;
  gb.state = "tracking";

  source.start(({ now, hands, fps }) => {
    const t = now - t0;
    // `over` = what the renderer found under each hand's cursor last frame (the contract's one-frame delay)
    const over: FrameIn["over"] = {};
    for (const h of hands) over[h.id] = bridge.ready ? bridge.picked.get(`h${h.id}`) ?? null : null;
    const out = proc.step({ t, hands, over });
    for (const c of out.commands) route(c, t);

    // smooth each cursor, map it to the stage, ask the renderer what is under it
    const seen = new Set(out.hands.map((h) => h.id));
    for (const id of [...filters.keys()]) if (!seen.has(id as 0 | 1)) { filters.delete(id); dwell.delete(id); bridge.pick(`h${id}`, null); delete gb.cursors[id]; }
    const cursors = new Map<number, { x: number; y: number; ring: number }>();
    let hold: { gesture: string; target: string; p: number } | null = null;
    for (const h of out.hands) {
      if (!filters.has(h.id)) filters.set(h.id, new OneEuro2());
      const s = cameraToStage(filters.get(h.id)!.filter(h.cursor, now));
      bridge.pick(`h${h.id}`, s);
      const target = over[h.id] ?? null, d = dwell.get(h.id);
      if (!d || d.target !== target) dwell.set(h.id, { target, since: t });
      const held = t - dwell.get(h.id)!.since;
      // SPEC (Eric, 1a): the cursor shows only while pointing or pinching. Fist/palm hide it (their contact point is
      // the palm centre, which would look like a jump) and show hold progress on the object instead.
      if (cursorVisible(h.gesture)) {
        const ring = target && target !== selected ? Math.min(1, held / TIMING.dwell) : 0;
        cursors.set(h.id, { ...s, ring }); gb.cursors[h.id] = s;
      } else {
        delete gb.cursors[h.id];
        if (target && (h.gesture === "fist" || h.gesture === "open_palm") && (out.active === null || out.active === h.id))
          hold = { gesture: h.gesture, target, p: Math.min(1, held / TIMING.shapeHold) };
      }
    }
    drawCursors(cursors, out.active);
    showHold(hold);
    drawFrame(pctx, source.video, hands, { labels: new Map(out.hands.map((h) => [h.id, h.gesture])) });

    if (hands.length) { lastSeen = now; sawHand = true; }
    $("lost").hidden = !(sawHand && now - lastSeen > TIMING.lostFreeze);
    $("fps").textContent = `${fps} fps`;
    gb.frames++; gb.fps = fps; gb.together = bridge.together;
  });
}

function showHold(h: { gesture: string; target: string; p: number } | null) {
  $("hold").hidden = !h; gb.hold = h;
  if (!h) return;
  $("hold-label").textContent = `${h.gesture === "fist" ? "Fist" : "Open palm"} on ${h.target === "object" ? gb.hover?.title || "the object" : h.target}`;
  ($("hold-bar") as HTMLElement).style.width = `${Math.round(h.p * 100)}%`;
}

function drawCursors(cursors: Map<number, { x: number; y: number; ring: number }>, active: number | null) {
  const W = cursorCanvas.width, H = cursorCanvas.height, r = 16 * devicePixelRatio;
  cctx.clearRect(0, 0, W, H);
  for (const [id, c] of cursors) {
    const x = c.x * W, y = c.y * H, col = HAND_COLOURS[id as 0 | 1];
    cctx.lineWidth = 3 * devicePixelRatio; cctx.strokeStyle = "rgba(0,0,0,.35)";
    cctx.beginPath(); cctx.arc(x, y, r + 2, 0, Math.PI * 2); cctx.stroke();
    cctx.strokeStyle = col; cctx.globalAlpha = active === null || active === id ? 1 : 0.45;
    cctx.beginPath(); cctx.arc(x, y, r, 0, Math.PI * 2); cctx.stroke();
    if (c.ring > 0) { cctx.lineWidth = 5 * devicePixelRatio; cctx.beginPath(); cctx.arc(x, y, r + 7 * devicePixelRatio, -Math.PI / 2, -Math.PI / 2 + c.ring * Math.PI * 2); cctx.stroke(); }
    cctx.fillStyle = col; cctx.beginPath(); cctx.arc(x, y, 3 * devicePixelRatio, 0, Math.PI * 2); cctx.fill();
    cctx.globalAlpha = 1;
  }
}

main().catch((e) => { gb.state = "error"; gb.error = String(e); $("status").textContent = String((e as Error).message ?? e); $("status").hidden = false; });
