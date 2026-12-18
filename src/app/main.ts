// The app: webcam (or a recorded clip) → hand tracking → gesture processor → smoothed cursor → renderer.
// No camera (denied, missing, busy, model failed, or ?mouse=1) → mouse fallback: click selects, buttons do the rest.
import { CAMERA_MESSAGE, type CameraError } from "../vision/landmarker";
import { drawFrame, HAND_COLOURS } from "../vision/draw";
import { TIMING, type Command, type FrameIn } from "../processor/types";
import { createStandIn } from "./standin";
import { createProcessor } from "../processor";
import { OneEuro2 } from "./oneEuro";
import { cameraToScreen, coverRect, cursorVisible, footprintShape, inside01, screenToFraction, stageRect, type Rect } from "./mapping";
import { RendererBridge, type Detail } from "./renderer";
import { cameraSource, clipSource, type Source } from "./source";
import { LowLight, NoHand } from "./quality";

const $ = (id: string) => document.getElementById(id)!;
const params = new URLSearchParams(location.search);
type Ev = { t: number; type: string; target?: string; factor?: number; refused?: string; by?: "hand" | "mouse" };
const gb = ((window as any).__gb = {
  state: "loading", frames: 0, fps: 0, object: "", events: [] as Ev[], clipDone: false, error: "", mouse: false,
  together: 1 as 0 | 1, zoom: 1, turning: false, mode: null as string | null, offset: { x: 0, y: 0 }, spins: 0, selected: null as string | null, cheat: false, lowLight: false,
  hover: null as { part: string | null; title: string | null } | null,
  cursors: {} as Record<number, { x: number; y: number }>, hold: null as { gesture: string; target: string; p: number } | null,
});

// ---- the AR view: camera full-window (cover), the renderer page centred on top, the cursor layer over both ----
const stage = $("stage"), bridge = new RendererBridge($("frame-host"));
const cursorCanvas = $("cursors") as HTMLCanvasElement, cctx = cursorCanvas.getContext("2d")!;
const view = { W: 1, H: 1, video: { x: 0, y: 0, w: 1, h: 1 } as Rect, stage: { x: 0, y: 0, w: 1, h: 1 } as Rect, vw: 1280, vh: 720 };
// ✌️ drag: where the object has been moved to, as a fraction of the window (kept so its middle stays on screen)
const offset = gb.offset;
const placeStage = () => {
  offset.x = Math.max(-0.5, Math.min(0.5, offset.x)); offset.y = Math.max(-0.5, Math.min(0.5, offset.y));
  const r = stageRect(view.W, view.H); view.stage = { ...r, x: r.x + offset.x * view.W, y: r.y + offset.y * view.H };
  bridge.frame.style.transform = `translate(${view.stage.x}px, ${view.stage.y}px) scale(${view.stage.h / 960})`;
};
const fit = () => {
  view.W = stage.clientWidth; view.H = stage.clientHeight;
  view.video = coverRect(view.vw, view.vh, view.W, view.H); placeStage();
  cursorCanvas.width = view.W * devicePixelRatio; cursorCanvas.height = view.H * devicePixelRatio;
};
new ResizeObserver(fit).observe(stage);
// test hooks: what's at a stage spot, and where that spot is in camera coordinates
Object.assign(gb, {
  probe: (x: number, y: number) => bridge.pickOnce({ x, y }),
  stageToCamera: (x: number, y: number) => ({ x: (view.stage.x + x * view.stage.w - view.video.x) / view.video.w, y: (view.stage.y + y * view.stage.h - view.video.y) / view.video.h }),
});
/** camera point → { screen fraction (for drawing), stage fraction or null when off the renderer page (for picking) } */
const place = (p: { x: number; y: number }) => {
  const s = cameraToScreen(p, view.video), f = screenToFraction(s, view.stage);
  return { screen: { x: s.x / view.W, y: s.y / view.H }, stage: inside01(f) ? f : null };
};

// ---- name card: whatever the renderer says is highlighted ----
bridge.onHover = (part: string | null, d: Detail) => {
  gb.hover = { part, title: d?.title ?? null };
  $("card").hidden = !part;
  $("card-title").textContent = d?.title ?? ""; $("card-text").textContent = d?.text ?? "";
};
// ---- scene state shown in the chips and the mouse tools ----
bridge.onChange = () => {
  gb.together = bridge.together; gb.zoom = Math.round(bridge.zoom * 100) / 100;
  $("zoom").hidden = bridge.zoom <= 1.001; $("zoom").textContent = `${bridge.zoom.toFixed(1)}×`;
  $("t-together").textContent = bridge.together ? "Take it apart" : "Put it together";
};

// ---- object picker (mouse / keyboard ← →) ----
const picker = $("object") as HTMLSelectElement;
let objects: { id: string; name: string }[] = [];
const choose = (id: string) => {
  gb.object = id; picker.value = id; bridge.load(id, params.get("apart") !== "1"); select(null); bridge.onHover(null, null);
  const u = new URL(location.href); u.searchParams.set("object", id); history.replaceState(null, "", u);
};
picker.onchange = () => choose(picker.value);
addEventListener("keydown", (e) => {
  if (e.target instanceof HTMLSelectElement || !objects.length) return;
  const k = objects.findIndex((o) => o.id === gb.object);
  if (e.key === "ArrowRight") choose(objects[(k + 1) % objects.length].id);
  if (e.key === "ArrowLeft") choose(objects[(k - 1 + objects.length) % objects.length].id);
});

// ---- command router: processor (or mouse) commands → renderer messages, through the scene filter ----
// SPEC: disassemble only when whole, reassemble only when apart, and shape commands during the 900 ms together
// animation are ignored. A refused command is still logged (with why), so a test can tell "refused" from "never sent".
const select = (target: string | null) => { gb.selected = target; bridge.highlight(target); };
function route(cmd: Command, t: number, by: "hand" | "mouse" = "hand") {
  const ev: Ev = { t: Math.round(t), type: cmd.type, by, ...("target" in cmd ? { target: cmd.target } : {}), ...(cmd.type === "zoom" ? { factor: Math.round(cmd.factor * 100) / 100 } : {}) };
  gb.events.push(ev);
  if (cmd.type === "select") select(cmd.target);
  else if (cmd.type === "clear") select(null);
  else if (cmd.type === "disassemble" || cmd.type === "reassemble") {
    const want = cmd.type === "disassemble" ? 0 : 1;
    if (bridge.moving) { ev.refused = "moving"; return; }
    if (bridge.together === want) { ev.refused = want ? "already whole" : "already apart"; return; }
    select(null); bridge.setTogether(want);
  }
  else if (cmd.type === "zoom") bridge.setZoom(cmd.factor, cmd.anchor);
  else if (cmd.type === "rotate") bridge.rotate(cmd.delta);
  else if (cmd.type === "brush") bridge.brush(cmd.yaw, cmd.pitch);
  else if (cmd.type === "fling" || cmd.type === "spin") {
    gb.spins++;
    if (cmd.type === "fling") bridge.fling(cmd.yaw, cmd.pitch); else bridge.spin(cmd.speed);
    const chip = $("spin"); chip.textContent = "spinning"; chip.hidden = false;   // so a fling is visibly "seen"
    clearTimeout((chip as any)._t); (chip as any)._t = setTimeout(() => (chip.hidden = true), 900);
  }
  else if (cmd.type === "stopSpin") bridge.stopSpin();
  else if (cmd.type === "tilt") bridge.tilt(cmd.yaw, cmd.pitch, cmd.roll);
  else if (cmd.type === "move") {
    // camera fractions → window fractions (the video is drawn larger than the window: cover)
    offset.x += (cmd.dx * view.video.w) / view.W; offset.y += (cmd.dy * view.video.h) / view.H; placeStage();
  }
  // the palm-hold reset (and the mouse Reset button) puts everything back: 1×, the middle, the starting angle
  else if (cmd.type === "zoomReset") { bridge.setZoom(1, null); bridge.resetPose(); offset.x = offset.y = 0; placeStage(); }
}

// ---- mouse fallback ----
const now0 = performance.now();
function mouseMode(message: string) {
  gb.mouse = true;
  $("fallback-msg").textContent = message; $("fallback").hidden = false; $("tools").hidden = false; $("clicker").hidden = false;
  $("preview").hidden = true; $("status").hidden = true; $("cheat").hidden = true; $("use-mouse").hidden = true;
  $("mode").textContent = "mouse"; $("fps").hidden = true;
}
$("retry").onclick = () => { const u = new URL(location.href); u.searchParams.delete("mouse"); location.href = u.toString(); };
// drag sideways on the stage to turn the object (mouse mode); a drag isn't a click
let drag: { x: number; moved: boolean } | null = null, dragged = false;
$("clicker").addEventListener("pointerdown", (e) => { drag = { x: e.clientX, moved: false }; dragged = false; });
$("clicker").addEventListener("pointermove", (e) => {
  if (!drag || !(e.buttons & 1)) return;
  const dx = e.clientX - drag.x;
  if (Math.abs(dx) >= 2) { drag.moved = dragged = true; drag.x = e.clientX; route({ type: "rotate", delta: dx * 0.01 }, performance.now() - now0, "mouse"); }
});
addEventListener("pointerup", () => { drag = null; });
$("clicker").addEventListener("click", async (e) => {
  if (dragged) { dragged = false; return; }
  const r = stage.getBoundingClientRect(), f = screenToFraction({ x: e.clientX - r.left, y: e.clientY - r.top }, view.stage);
  const part = inside01(f) ? await bridge.pickOnce(f) : null;
  const t = performance.now() - now0;
  if (part && part !== gb.selected) route({ type: "select", target: part }, t, "mouse");
  else if (gb.selected) route({ type: "clear" }, t, "mouse");
});
$("clicker").addEventListener("wheel", (e) => {
  e.preventDefault();
  route({ type: "zoom", factor: bridge.zoom * Math.exp(-e.deltaY * 0.002), anchor: gb.selected ?? "object" }, performance.now() - now0, "mouse");
}, { passive: false });
$("t-together").onclick = () => route({ type: bridge.together ? "disassemble" : "reassemble" }, performance.now() - now0, "mouse");
$("t-zoomin").onclick = () => route({ type: "zoom", factor: bridge.zoom + 0.5, anchor: gb.selected ?? "object" }, performance.now() - now0, "mouse");
$("t-zoomout").onclick = () => route({ type: "zoom", factor: bridge.zoom - 0.5, anchor: gb.selected ?? "object" }, performance.now() - now0, "mouse");
$("t-reset").onclick = () => route({ type: "zoomReset" }, performance.now() - now0, "mouse");

const showStatus = (text: string | null) => { $("status").hidden = !text; $("status").textContent = text ?? ""; };
const MODEL_MESSAGE = "The hand model didn't load (offline?). You can use the mouse, or try again.";

async function main() {
  const res = await fetch("/objects/index.json");
  if (!res.ok) throw new Error("no objects built yet: run `npm run objects`");
  objects = (await res.json()).objects;
  for (const o of objects) picker.append(new Option(o.name, o.id));
  choose(objects.some((o) => o.id === params.get("object")) ? params.get("object")! : "nintendo-game-boy");
  // tests: start zoomed in (to see a zoom reset), once the renderer is up
  const z0 = Number(params.get("zoom"));
  if (z0 > 1) bridge.whenReady().then(() => bridge.setZoom(z0, "object"));

  if (params.get("mouse") === "1") { gb.state = "mouse"; mouseMode("Mouse mode."); return; }

  let source: Source;
  const clip = params.get("clip");
  try {
    source = clip ? await clipSource(clip, params.get("loop") === "1")
      : await cameraSource($("video") as HTMLVideoElement, (p) => {
        gb.state = p === "model" ? "loading-model" : "waiting-camera";
        showStatus(p === "model" ? "Loading hand model…" : "Waiting for the camera… allow it in the browser prompt.");
      });
  } catch (e) {
    const kind = (e as { kind?: CameraError | "model" }).kind;
    gb.state = kind === "model" ? "model-error" : kind ? "camera-" + kind : "error"; gb.error = String(e);
    if (!kind) { showStatus(String((e as Error).message ?? e)); return; }
    mouseMode(kind === "model" ? MODEL_MESSAGE : CAMERA_MESSAGE[kind]);
    return;
  }
  showStatus(null);
  const preview = $("preview") as HTMLCanvasElement, pctx = preview.getContext("2d")!;
  preview.width = source.width; preview.height = source.height;
  view.vw = source.width; view.vh = source.height; fit();
  $("mode").textContent = `${source.kind === "clip" ? `replaying ${clip}` : "camera"}${params.get("proc") === "standin" ? " · M1 stand-in" : ""}`;

  // the real processor (src/processor, M2); ?proc=standin brings back the M1 stand-in for comparison
  const proc = params.get("proc") === "standin" ? createStandIn() : createProcessor(), t0 = performance.now();
  const filters = new Map<number, OneEuro2>();
  const dwell = new Map<number, { target: string | null; since: number }>();
  const lowLight = new LowLight(), noHand = new NoHand(performance.now());
  let lastSeen = -Infinity, sawHand = false;
  const lastGesture = new Map<number, string>();
  const trace = params.get("trace") === "1" ? ((window as any).__trace = [] as { t: number; h: string; a: number | null }[]) : null;
  gb.state = "tracking";
  // the cheat-sheet runs on its own timer: when no hand is in view the camera loop may hand us nothing to react to
  setInterval(() => { gb.cheat = noHand.showing(performance.now()); $("cheat").hidden = !gb.cheat; }, 200);

  // a replayed clip waits for the 3D page: its timing assumes the object is there from frame one (under load the
  // page took >1 s, and clip 06's palm hold ran out before anything answered "what's under the hand")
  if (source.kind === "clip") await bridge.whenReady();
  source.start(({ now, hands, fps }) => {
    const t = now - t0;
    // `over` = what the renderer found under each hand's cursor last frame (the contract's one-frame delay)
    // A pointing or pinching fingertip names the exact part under it. A fist or palm acts on the WHOLE object, and a
    // palm is big: anywhere inside the object's footprint counts as "on the object", including the gaps between
    // pieces once it's apart (clip 08: a palm resting on the exploded object must not reset the zoom) [agent].
    const over: FrameIn["over"] = {}, inside: Record<number, boolean> = {}, part: Record<number, string | null> = {};
    for (const h of hands) {
      inside[h.id] = !!(bridge.ready && bridge.picked.get(`h${h.id}`)?.inside);
      const p = bridge.ready ? bridge.picked.get(`h${h.id}`) : undefined, shape = lastGesture.get(h.id);
      // ✌️ and pinky also touch the footprint: they move / turn the whole object
      over[h.id] = !p ? null : footprintShape(shape) ? (p.inside ? "object" : null) : p.part;
      part[h.id] = p?.part ?? null;
    }
    // zoom: the scene's zoom, so a pinch carries on from what's on screen (also after a mouse zoom or a new object)
    // selected: the zoom anchors on it (a part zoomed into turns the others to dust)
    const out = proc.step({ t, hands, over, inside, part, zoom: bridge.zoom, selected: gb.selected, spinning: bridge.spinning });
    if (trace) trace.push({ t: Math.round(t), h: out.hands.map((h) => `${h.id}:${h.gesture}@${over[h.id] ?? "-"}`).join(" "), a: out.active });
    lastGesture.clear(); for (const h of out.hands) lastGesture.set(h.id, h.gesture);
    for (const c of out.commands) route(c, t);

    // smooth each cursor, map it to the stage, ask the renderer what is under it
    const seen = new Set(out.hands.map((h) => h.id));
    for (const id of [...filters.keys()]) if (!seen.has(id as 0 | 1)) { filters.delete(id); dwell.delete(id); bridge.pick(`h${id}`, null); delete gb.cursors[id]; }
    const cursors = new Map<number, { x: number; y: number; ring: number }>();
    let hold: { gesture: string; target: string; p: number } | null = null;
    for (const h of out.hands) {
      if (!filters.has(h.id)) filters.set(h.id, new OneEuro2());
      const { screen: s, stage: st } = place(filters.get(h.id)!.filter(h.cursor, now));
      bridge.pick(`h${h.id}`, st);
      const target = over[h.id] ?? null, d = dwell.get(h.id);
      if (!d || d.target !== target) dwell.set(h.id, { target, since: t });
      const held = t - dwell.get(h.id)!.since;
      // SPEC (Eric, 1a): the cursor shows only while pointing or pinching. Fist/palm hide it (their contact point is
      // the palm centre, which would look like a jump) and show hold progress on the object instead.
      if (cursorVisible(h.gesture)) {
        // the ring fills while a dwell runs: point → select, ✌️ → drag, pinky → fine turn
        const arming = (h.gesture === "victory" || h.gesture === "pinky") && target && !out.mode;
        const ring = (h.gesture === "point" && target && target !== gb.selected) || arming ? Math.min(1, held / TIMING.dwell) : 0;
        cursors.set(h.id, { ...s, ring }); gb.cursors[h.id] = s;
      } else {
        delete gb.cursors[h.id];
        if (target && (h.gesture === "fist" || h.gesture === "open_palm") && (out.active === null || out.active === h.id))
          hold = { gesture: h.gesture, target, p: Math.min(1, held / TIMING.shapeHold) };
      }
    }
    gb.turning = !!out.turning; gb.mode = out.mode ?? null;
    $("turning").hidden = !out.mode; $("turning").textContent = out.mode === "move" ? "moving" : out.mode === "tilt" ? "fine turn" : "zoom grab";
    drawCursors(cursors, out.active, !!out.turning);
    showHold(hold);
    // the camera IS the background: a light tint and a faint skeleton (a replayed clip has no video: full skeleton)
    drawFrame(pctx, source.video, hands, source.video ? { tint: 0.06, skeleton: "faint" } : { labels: new Map(out.hands.map((h) => [h.id, h.gesture])) });

    if (hands.length) { lastSeen = now; sawHand = true; noHand.seen(now); }
    $("lost").hidden = !(sawHand && now - lastSeen > TIMING.lostFreeze);
    gb.lowLight = lowLight.update(now, hands.map((h) => h.score)); $("lowlight").hidden = !gb.lowLight;
    $("fps").textContent = `${fps} fps`;
    gb.frames++; gb.fps = fps;
  });
}

function showHold(h: { gesture: string; target: string; p: number } | null) {
  $("hold").hidden = !h; gb.hold = h;
  if (!h) return;
  const what = h.gesture === "fist" ? (bridge.together ? "Fist: open to take apart" : "Fist") : (bridge.together ? "Open palm" : "Open palm: close to put together");
  $("hold-label").textContent = `${what} · ${h.target === "object" ? gb.hover?.title || "the object" : h.target}`;
  ($("hold-bar") as HTMLElement).style.width = `${Math.round(h.p * 100)}%`;
}

function drawCursors(cursors: Map<number, { x: number; y: number; ring: number }>, active: number | null, turning = false) {
  const W = cursorCanvas.width, H = cursorCanvas.height, r = 16 * devicePixelRatio;
  cctx.clearRect(0, 0, W, H);
  if (turning && cursors.size === 2) {   // the "steering wheel": a line between the two fingertips
    const [a, b] = [...cursors.values()];
    cctx.setLineDash([8 * devicePixelRatio, 6 * devicePixelRatio]); cctx.lineWidth = 3 * devicePixelRatio; cctx.strokeStyle = "rgba(91,78,224,.85)";
    cctx.beginPath(); cctx.moveTo(a.x * W, a.y * H); cctx.lineTo(b.x * W, b.y * H); cctx.stroke(); cctx.setLineDash([]);
  }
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

main().catch((e) => { gb.state = "error"; gb.error = String(e); showStatus(String((e as Error).message ?? e)); });
