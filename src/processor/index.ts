// ┌──────────────────────────────────────────────────────────────────────────────────────────────┐
// │  The gesture processor (M2). Written by the agent at Eric's request ("just run it");         │
// │  walkthrough in docs/M2.md. `npm test` replays every recorded clip through it.               │
// └──────────────────────────────────────────────────────────────────────────────────────────────┘
//
// Three layers, each a small step:
//   1. SHAPE   per frame: 21 points → point / fist / open_palm / pinch / none (ratios to hand size, so distance
//              from the camera doesn't matter), then debounced so a 1–3 frame flicker never counts.
//   2. HAND    one state machine per hand: dwell-to-select, hold-then-change (fist ⇄ palm), palm-reset.
//   2b. GRAB   two hands: both index fingertips on the object → spread/squeeze = zoom (Eric 2026-12-16; replaced the
//              one-hand thumb–index pinch zoom, which was "a little buggy"; its twist-to-turn was retired the same day).
//   2c. HOLD   one hand on the object: ✌️ (index + middle) held 0.3 s → drag it around the screen; pinky alone held
//              0.3 s → fine turn on any axis (left/right, up/down, wrist twist). Eric 2026-12-16.
//   2d. WAVE   a quick open-palm swipe anywhere → spin (right-to-left = clockwise from above), slowing to a stop.
//   3. ARBITER which hand is in control, ghost-hand filtering, the cooldown and the spent-shape rule.

import type { Command, FrameIn, Gesture, GestureProcessor, HandIn, HandOut, Pt, StepOut } from "./types";
import { LANDMARK as L, TIMING, ZOOM } from "./types";

// ---------------------------------------------------------------- 1. SHAPE ----------------------------------------

/** Tuned on Eric's clips (docs/M2.md → "Shape numbers"). All are ratios to hand size (wrist → middle_mcp). */
export const SHAPE = {
  extended: 1.25,     // a fingertip this far from the wrist (× hand size) is straight out   (palm ≈ 1.45–2.1)
  curled: 1.05,       // ...this close is curled                                              (fist ≈ 0.8–0.9)
  indexOut: 1.0,      // a pinch keeps the index at least this far out                       (pinch ≈ 1.2–1.7)
  pinchClosed: 0.35,  // thumb tip ↔ index tip closer than this starts a pinch                (pinch ≈ 0.13)
  pointGap: 0.45,     // ...and a point keeps them at least this far apart                    (point ≈ 0.83)
  stableMs: 60,       // a shape must last this long before it counts
  graceMs: 150,       // continuous commands are shown this late; a release drops what's still waiting (see GRACE)
  releaseLead: 80,    // the exit starts about this long before the release is seen (fingers curl before the label flips)
  exitSpeed: 0.9,     // a hand pulling away faster than this (frame widths/s over 0.1 s) has let go [agent]; placing or
                      // zooming is slower (the tests' drags run 0.17–0.3 widths/s), pulling a hand away is faster
  maxMove: 2.5,       // ✌️ drag: never faster than this (frame widths/s), so a tracking glitch can't fling it
  maxZoomRate: 4,     // two-finger zoom: never faster than this (× per second, either way)
  releaseMs: 250,     // letting go of a grab (a finger curling, or a hand dropping out of view) moves that fingertip in
                      // its last ~0.1–0.2 s: on release the zoom goes back to what it was this long before (clip 09,
                      // when it was a one-hand pinch,
                      // through the real app ended at 1× after reaching 3×)
  gapSmooth: 0.5,     // low-pass on the distance between the two fingertips while grabbed
  zoomDead: 0.1,      // two-finger zoom: the distance must change by 10% before any zoom (Eric: "less sensitive") [agent]
  zoomGain: 0.6,      // ...zoom = start zoom × (distance ratio)^0.6: doubling the distance gives ≈ 1.5× [agent]
  vZoomDead: 0.15,    // ✌️ drag-zoom: the V's gap must change 15% before any zoom (a V wobbles more than two hands) [agent]
  vZoomGain: 0.6,     // ...zoom = start × (gap ratio)^0.6, like the two-finger zoom
  focusZoom: 1.5,     // ✌️ grab on one part of the taken-apart object: select it and zoom to this (others turn to dust)
  aspect: 16 / 9,     // camera frame width ÷ height: angles between fingertips are measured in real proportions
  turnSmooth: 0.5,    // two-hand turn: low-pass on the steering-wheel angle
  turnStep: 0.01,     // ...send a turn once it adds up to this (radians, ≈ 0.6°)
  turnGain: 1.5,      // (retired with the twist turn)
  pinkyOut: 1.2,      // the pinky is short: straight out at this (× hand size)                (palm pinky ≈ 1.45)
  holdSmooth: 0.5,    // ✌️ drag / pinky turn: low-pass on the palm centre and the hand's angle
  tiltGain: 0.9,      // pinky turn: radians per frame-HEIGHT of hand movement (a 10%-of-width move ≈ 9°) [agent]
  rollGain: 0.6,      // ...roll = this × the wrist's twist [agent]
  tiltStep: 0.004,    // ...send a fine turn once it adds up to this (radians)
  moveStep: 0.001,    // ✌️ drag: send a move once it adds up to this (frame fraction)
  holdRelease: 100,   // on letting go (a finger curling, the hand dropping) undo the last this-many ms of movement
  // wave thresholds, loosened after Eric's first try ("doesn't work at all"): his deliberate sweep in clip 02 peaks at
  // only ~1.05 frame widths/s, and at swipe speed the tracker blurs the fingers or drops the hand for a few frames
  waveWindowMs: 250,  // wave: palm movement measured over (a little more than) this window
  waveGapMs: 400,     // ...a hand that vanished mid-swipe and came back counts across the gap, up to this long
  brushGain: 4,       // brush: radians of turn per frame-height of hand movement (a sweep of 1/4 the height ≈ 57°) [agent]
  brushStart: 0.5,    // ...an open hand on the object moving at least this fast (frame widths/s) starts brushing: above
                      // the 0.2–0.4 widths/s a palm drifts in the recorded clips while just being held there
  brushDist: 0.04,    // ...and at least this far (frame widths) in the last 0.16 s
  brushStill: 0.15,   // ...slower than this for 0.25 s: stopped on it (lets go without a fling). A held palm jitters at
                      // ~0.05–0.1 widths/s in the real clips, so 0.05 never let go (clip 10 in the app: no reset)
  flingMin: 0.3,      // ...leaving the object faster than this keeps it spinning
  waveOpen: 1.3,      // ...with the hand at least this open (a blurred palm often isn't labelled open_palm)
  waveMax: 8,         // ...spin speed cap (rad/s)
  stopHoldMs: 300,    // a palm held this long (still) while it spins stops the spin (long enough that raising a hand
                      // to wave again doesn't brake first)
  waveQuietMs: 600,   // after a wave the palm can't start a hold (fist⇄palm) or a reset for this long
  // the change (fist ⇄ palm) is timed from when the hand STARTS to move to when it is FULLY in the end shape, using
  // openness = average fingertip distance (× hand size). Shape labels alone flip in ~0.25 s even on a slow open.
  band: 0.15,         // still "at the start shape" while openness stays within this of where it was held
  fullOpen: 1.45,     // fully open                                                            (palm ≈ 1.55–1.9)
  fullClosed: 0.95,   // fully closed                                                          (fist ≈ 0.7–0.87)
  stillSpeed: 0.3,    // a pointing cursor faster than this (screen fraction per second) isn't dwelling
  stillWindowMs: 120, // ...measured over this much recent movement
};
export const openness = (f: Features) => (f.index + f.middle + f.ring + f.pinky) / 4;

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
export const palmCentre = (l: Pt[]) => {
  const ps = [L.wrist, L.index_mcp, L.middle_mcp, L.ring_mcp, L.pinky_mcp].map((i) => l[i]);
  return { x: ps.reduce((s, p) => s + p.x, 0) / 5, y: ps.reduce((s, p) => s + p.y, 0) / 5 };
};

export type Features = { index: number; middle: number; ring: number; pinky: number; gap: number };
export function features(l: Pt[]): Features {
  const size = Math.max(1e-6, dist(l[L.wrist], l[L.middle_mcp]));
  const out = (tip: number) => dist(l[tip], l[L.wrist]) / size;
  return { index: out(L.index_tip), middle: out(L.middle_tip), ring: out(L.ring_tip), pinky: out(L.pinky_tip),
    gap: dist(l[L.thumb_tip], l[L.index_tip]) / size };
}

/** One frame, no memory. `inPinch` = this hand is already pinching (a spread pinch looks just like a point). */
export function rawShape(f: Features, inPinch = false): Gesture {
  const others = [f.middle, f.ring, f.pinky];
  if ([f.index, ...others].every((v) => v >= SHAPE.extended)) return "open_palm";
  if ([f.index, ...others].every((v) => v <= SHAPE.curled)) return "fist";
  if (f.index >= SHAPE.extended && f.middle >= SHAPE.extended && f.ring <= SHAPE.curled && f.pinky <= SHAPE.curled) return "victory";
  if (f.pinky >= SHAPE.pinkyOut && [f.index, f.middle, f.ring].every((v) => v <= SHAPE.curled)) return "pinky";
  const indexOnly = f.index >= SHAPE.indexOut && others.every((v) => v <= SHAPE.curled);
  if (indexOnly && (inPinch || f.gap <= SHAPE.pinchClosed)) return "pinch";
  if (indexOnly && f.index >= SHAPE.extended && f.gap >= SHAPE.pointGap) return "point";
  return "none";
}

// ---------------------------------------------------------------- 2. HAND -----------------------------------------

type Shape2 = "fist" | "open_palm";
type Phase =
  | { kind: "idle" }
  | { kind: "holding"; shape: Shape2; target: string; since: number }   // start shape on a target, timer running
  | { kind: "ready"; shape: Shape2; target: string; base: number; atBase: number }  // held ≥ 0.3 s: armed
  | { kind: "changing"; shape: Shape2; target: string; since: number }  // left the start shape; 0.6 s to finish
  | { kind: "pointing"; target: string | null; since: number; done: boolean }
  | { kind: "resetting"; since: number; done: boolean };                // palm held off the object

type Hand = {
  id: 0 | 1; firstSeen: number; lastSeen: number;
  raw: Gesture; rawSince: number; shape: Gesture; shapeSince: number;   // shape = debounced raw
  cursor: { x: number; y: number };
  trail: { x: number; y: number; t: number }[];     // recent cursor positions (stillness for dwell)
  phase: Phase;
  spent: Gesture | null;                            // the shape that finished the last command can't start the next
  palms: { x: number; y: number; t: number }[];     // recent palm centres (wave)
  brush: { x: number; y: number; ay: number; ap: number; stillSince: number | null } | null;   // sweeping across it
  wave: { t: number } | null;                       // the last fling
  stopFor: number | null;                           // the palm (its shapeSince) that already stopped a spin
  waved: boolean;                                   // waved and hasn't shown another shape since: can't stop its own spin
  armSince: number | null;                          // ✌️ / pinky on the object since (hold-grab dwell)
  spentHold: boolean;                               // left a grab by pulling away fast: no new grab until it shows another shape
};

// a one-hand hold-grab: ✌️ = drag, pinky = fine turn. `cum` = everything sent so far (to undo the last moment).
type Hold = { id: 0 | 1; kind: "move" | "tilt"; palm: { x: number; y: number }; angle: number; at: number;
  shown: { x: number; y: number; yaw: number; pitch: number; roll: number };   // what has actually been sent out
  // ✌️ only: spreading / closing the V zooms while dragging (Eric 2026-12-16), same rules as the two-finger zoom
  vz: { ext?: number; anchor: string; live: boolean; gap: number; ref: number; zoomAtRef: number; factor: number; shown: number; hist: { t: number; factor: number }[] } | null;
  acc: { x: number; y: number; yaw: number; pitch: number; roll: number };
  sent: { x: number; y: number; yaw: number; pitch: number; roll: number };
  hist: { t: number; x: number; y: number; yaw: number; pitch: number; roll: number }[] };
const handAngle = (l: Pt[]) => Math.atan2(l[L.middle_mcp].y - l[L.wrist].y, (l[L.middle_mcp].x - l[L.wrist].x) * SHAPE.aspect);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** the gap between the ✌️ fingertips, in hand sizes */
const vGap = (l: Pt[]) => Math.hypot(l[L.index_tip].x - l[L.middle_tip].x, l[L.index_tip].y - l[L.middle_tip].y) / Math.max(1e-6, Math.hypot(l[L.wrist].x - l[L.middle_mcp].x, l[L.wrist].y - l[L.middle_mcp].y));
/** how fast the palm moved over the last ~0.1 s, in frame widths per second (real proportions) */
const speedOf = (h: { palms: { x: number; y: number; t: number }[] }, t: number) => {
  const now = h.palms[h.palms.length - 1], from = h.palms.find((p) => t - p.t <= 100);
  if (!now || !from || now.t - from.t < 50) return 0;
  return Math.hypot(now.x - from.x, (now.y - from.y) / SHAPE.aspect) / ((now.t - from.t) / 1000);
};

const opposite = (s: Shape2): Shape2 => (s === "fist" ? "open_palm" : "fist");
/** Busy = mid-gesture, which is what "in control" means. Pointing at empty space isn't a gesture yet. */
const busy = (p: Phase) => p.kind !== "idle" && !(p.kind === "pointing" && p.target === null);

// ---------------------------------------------------------------- 3. ARBITER --------------------------------------

/** Two hands closer than this (palm centres, screen fraction) are one real hand reported twice. Keep the older. */
export const GHOST_DIST = 0.1;

// the two-hand grab. Zoom follows the fingertips' DISTANCE from a reference: spread → in, squeeze → out, from whatever
// zoom is on screen. At 1× or 3× the reference moves with the fingers, so the very next squeeze (or spread) acts at once.
type Grab = { a: 0 | 1; b: 0 | 1; anchor: string; live: boolean; shown: number; dist: number; ref: number; zoomAtRef: number; factor: number; hist: { t: number; factor: number }[] };
const indexOut = (g: Gesture) => g === "point" || g === "pinch";   // thumb near or not: the index is what touches

/** On release, keep the zoom from `releaseMs` before the grab let go (at `end`), if the last moment changed it. */
// GRACE (Eric, 2026-12-16: "the item briefly follows my fingers … zooms in and then zooms out just briefly"): the
// camera can't see a finger lift, only its after-effects (the hand pulling away, fingers curling), so the last
// moment of every hold gesture is the user LEAVING it. Continuous commands (zoom, move, tilt) are therefore shown
// `graceMs` late; when a gesture ends, what's still waiting is dropped — the exit motion is never shown, so there is
// nothing to undo (the old undo-after-the-fact was itself the in-then-out bounce).
type Pending = { t: number; src: "zoom" | "hold" | "brush"; cmd: Command };
/** On release: the zoom to keep = the one shown for `end` (only differs if the release was seen later than the grace). */
function release(p: Grab, end: number, out: Command[]) {
  const keep = [...p.hist].reverse().find((e) => e.t <= end)?.factor ?? p.hist[0].factor;
  if (Math.abs(keep - p.shown) >= 0.02) { p.shown = keep; out.push({ type: "zoom", factor: keep, anchor: p.anchor }); }
  p.factor = p.shown;
}

/** palm velocity (frame widths / heights per second) over its last ~0.1 s of sightings, measured from the last one */
function velOf(h: { palms: { x: number; y: number; t: number }[] }) {
  const now = h.palms[h.palms.length - 1], from = [...h.palms].reverse().find((p) => now.t - p.t >= 80) ?? h.palms[0];
  const dt = (now.t - from.t) / 1000; return dt > 0.03 ? { vx: (now.x - from.x) / dt, vy: (now.y - from.y) / dt } : { vx: 0, vy: 0 };
}

export function createProcessor(): GestureProcessor {
  const hands = new Map<number, Hand>();
  let active: 0 | 1 | null = null;
  let lastShapeCommand = -Infinity;     // cooldown clock (shape-change commands)
  let selected: string | null = null;   // what point-select last chose
  let zoom = 1;                          // the zoom on screen (what this processor last asked for)
  // two-hand turn: both hands pointing on the object for 0.3 s grabs it; then the line between the fingertips is a
  // steering wheel, and its turn turns the object
  let twistArm: number | null = null;
  let twist: Grab | null = null;
  let hold: Hold | null = null;
  let pending: Pending[] = [];
  let commands: Command[] = [];
  // the hand left the object while brushing: keep its speed as a spin (both axes), slowing to a stop
  const fling = (h: Hand, t: number) => {
    const { vx, vy } = velOf(h), sp = Math.hypot(vx, vy / SHAPE.aspect);
    if (sp < SHAPE.flingMin) return;
    const cap = (v: number) => Math.max(-SHAPE.waveMax, Math.min(SHAPE.waveMax, v));
    // queued behind the brush turns still waiting (a turn arriving after it would cancel it)
    later("brush", { type: "fling", yaw: cap(vx * SHAPE.aspect * SHAPE.brushGain), pitch: cap(vy * SHAPE.brushGain) }, t);
    h.wave = { t }; h.waved = true;
  };
  const later = (src: Pending["src"], cmd: Command, t: number) => pending.push({ t, src, cmd });
  const drop = (src: Pending["src"]) => { pending = pending.filter((p) => p.src !== src); };

  return {
    step(f: FrameIn): StepOut {
      const t = f.t; commands = [];
      if (f.selected !== undefined) selected = f.selected;                                         // the app's selection
      if (f.zoom != null && !twist && !hold) zoom = Math.min(ZOOM.max, Math.max(ZOOM.min, f.zoom));   // mouse, object switch

      // ghosts: a second hand on top of an older one is the same hand seen twice
      const live: HandIn[] = [];
      const age = (h: HandIn) => hands.get(h.id)?.firstSeen ?? t;
      for (const h of [...f.hands].sort((a, b) => age(a) - age(b))) {
        const c = palmCentre(h.landmarks);
        if (!live.some((k) => dist(palmCentre(k.landmarks), c) < GHOST_DIST)) live.push(h);
      }

      // a hand gone longer than 0.5 s is forgotten (its half-done gesture is cancelled); shorter gaps freeze it
      for (const [id, h] of hands) if (t - h.lastSeen > TIMING.lostFreeze) hands.delete(id);
      if (active !== null && !hands.has(active)) active = null;

      for (const hi of live) {
        let h = hands.get(hi.id);
        if (!h) {
          h = { id: hi.id, firstSeen: t, lastSeen: t, raw: "none", rawSince: t, shape: "none", shapeSince: t, cursor: { x: 0, y: 0 }, trail: [], phase: { kind: "idle" }, spent: null,
            palms: [], brush: null, wave: null, armSince: null, stopFor: null, waved: false, spentHold: false };
          hands.set(hi.id, h);
        }
        h.lastSeen = t;

        // 1. shape, debounced
        const feat = features(hi.landmarks);
        const raw = rawShape(feat);
        if (raw !== h.raw) { h.raw = raw; h.rawSince = t; }
        if (t - h.rawSince >= SHAPE.stableMs && h.shape !== h.raw) { h.shape = h.raw; h.shapeSince = t; }
        if (h.spent && h.shape !== h.spent && h.shape !== "none") h.spent = null;   // a different shape re-arms
        const lm = hi.landmarks;
        h.cursor = h.shape === "point" || h.shape === "pinch" ? { x: lm[L.index_tip].x, y: lm[L.index_tip].y }
          : h.shape === "victory" ? { x: (lm[L.index_tip].x + lm[L.middle_tip].x) / 2, y: (lm[L.index_tip].y + lm[L.middle_tip].y) / 2 }
          : h.shape === "pinky" ? { x: lm[L.pinky_tip].x, y: lm[L.pinky_tip].y } : palmCentre(lm);
        h.trail.push({ ...h.cursor, t }); while (h.trail.length > 1 && t - h.trail[0].t > SHAPE.stillWindowMs) h.trail.shift();
        const span = t - h.trail[0].t;
        const moving = span > 0 && dist(h.trail[0], h.cursor) / (span / 1000) > SHAPE.stillSpeed;
        const open = openness(feat);

        // 2d. BRUSH TO SPIN (Eric, 2026-12-16; replaced the off-object wave): an open hand sweeping ACROSS the object
        // turns it with the hand, like spinning a globe — sideways turns it left/right, up/down tips it over, about its
        // middle and all the way round. When the hand leaves the object still moving, it keeps that speed (fling) and
        // slows to a stop.
        const pc = palmCentre(lm);
        // keep ONE point older than the window, so a gap (hand dropped for a few frames) still measures
        h.palms.push({ ...pc, t }); while (h.palms.length > 2 && t - h.palms[1].t > SHAPE.waveWindowMs) h.palms.shift();
        if (t - h.palms[0].t > SHAPE.waveWindowMs + SHAPE.waveGapMs) h.palms.shift();
        {
          const handFree = !(twist && (hi.id === twist.a || hi.id === twist.b)) && !(hold && hold.id === hi.id);
          const palmish = h.shape === "open_palm" || (open >= SHAPE.waveOpen && h.shape !== "point" && h.shape !== "pinch" && h.shape !== "victory" && h.shape !== "fist");
          const onObj = f.inside?.[hi.id] ?? (f.over[hi.id] ?? null) !== null, sp = speedOf(h, t);
          if (h.brush) {
            const b = h.brush;
            if (!handFree || !palmish || !onObj) {
              // left the object while moving: keep turning (a curl into another shape just lets go)
              if (palmish && handFree) fling(h, t); else drop("brush");
              h.brush = null;
            } else {
              const dx = pc.x - b.x, dy = pc.y - b.y; b.x = pc.x; b.y = pc.y;
              b.ay += dx * SHAPE.aspect * SHAPE.brushGain; b.ap += dy * SHAPE.brushGain;
              // shown 0.15 s late like every hold gesture: a hand dropped out of view (lowering it) never turns it
              if (Math.max(Math.abs(b.ay), Math.abs(b.ap)) >= 0.003) { later("brush", { type: "brush", yaw: b.ay, pitch: b.ap }, t); b.ay = b.ap = 0; }
              if (sp < SHAPE.brushStill) { b.stillSince ??= t; if (t - b.stillSince > 250) h.brush = null; }   // stopped on it: let go, no fling
              else b.stillSince = null;
            }
          } else if (handFree && palmish && onObj && sp >= SHAPE.brushStart && h.palms.length >= 3 && (active === null || active === hi.id)
              && h.phase.kind !== "changing" && t - h.shapeSince >= 100   // (a palm held on it, then moved, brushes)
              && t - lastShapeCommand >= TIMING.cooldown        // the palm that just took it apart is pulling away, not brushing
              && (() => { const q = h.palms.find((p) => t - p.t <= 160) ?? h.palms[0]; return Math.hypot(pc.x - q.x, (pc.y - q.y) / SHAPE.aspect) >= SHAPE.brushDist; })()) {
            h.brush = { x: pc.x, y: pc.y, ay: 0, ap: 0, stillSince: null }; h.phase = { kind: "idle" };
          }
        }
        const waveQuiet = !!h.brush || (!!h.wave && t - h.wave.t < SHAPE.waveQuietMs);

        // stop: while it spins, an open palm put up and held still (≥ 0.3 s) brakes it (Eric, 2026-12-16). The hand
        // that waved can't stop its own spin until it has shown some other shape (or left view) [agent]
        if (h.waved && h.shape !== "open_palm" && h.shape !== "none") h.waved = false;
        if (h.spentHold && !indexOut(h.shape) && h.shape !== "victory" && h.shape !== "pinky" && h.shape !== "none") h.spentHold = false;
        if (f.spinning && h.shape === "open_palm" && !h.brush && !moving && !h.waved && t - h.shapeSince >= SHAPE.stopHoldMs
            && h.stopFor !== h.shapeSince && !(h.wave && t - h.wave.t < SHAPE.waveQuietMs + 100)) {
          commands.push({ type: "stopSpin" }); h.stopFor = h.shapeSince;
        }

        // 2. this hand's state machine
        const over = f.over[hi.id] ?? null;
        const p = h.phase;
        if (p.kind === "holding") {
          if (h.shape !== p.shape || over !== p.target) h.phase = { kind: "idle" };      // stepped away: start over
          else if (p.shape === "open_palm" && moving) p.since = t;                       // a moving palm brushes; a still one can close
          else if (t - p.since >= TIMING.shapeHold) h.phase = { kind: "ready", shape: p.shape, target: p.target, base: open, atBase: t };
        } else if (p.kind === "ready") {
          // the change clock starts the last moment the hand was still where it was held
          if (h.shape === p.shape && Math.abs(open - p.base) <= SHAPE.band) p.atBase = t;
          if (h.shape !== p.shape) h.phase = { kind: "changing", shape: p.shape, target: p.target, since: p.atBase };
          else if (over !== p.target) h.phase = { kind: "idle" };
        }
        const q = h.phase;
        if (q.kind === "changing") {
          const full = q.shape === "fist" ? open >= SHAPE.fullOpen : open <= SHAPE.fullClosed;
          if (t - q.since > TIMING.shapeChange) h.phase = { kind: "idle" };                    // too slow
          else if (h.shape === opposite(q.shape) && full) {
            if (t - lastShapeCommand >= TIMING.cooldown) {
              commands.push({ type: q.shape === "fist" ? "disassemble" : "reassemble" });
              lastShapeCommand = t; h.spent = h.shape; selected = null;
            }
            h.phase = { kind: "idle" };
          } else if (h.shape === q.shape) h.phase = { kind: "idle" };                           // went back
        } else if (q.kind === "pointing") {
          if (h.shape !== "point") h.phase = { kind: "idle" };
          else {
            if (over !== q.target) { q.target = over; q.since = t; q.done = false; }
            else if (moving && !q.done) q.since = t;                                            // sweeping, not dwelling
            // two fingertips on the object = a grab starting, not a select (the selection is the zoom's anchor)
            const other = [...hands.values()].find((o) => o.id !== h.id && indexOut(o.shape) && o.lastSeen === t);
            if (other && over && (f.inside?.[other.id] ?? f.over[other.id] != null)) q.since = t;
            if (!q.done && t - q.since >= TIMING.dwell) {
              q.done = true;
              if (over !== selected) {
                if (over) commands.push({ type: "select", target: over }); else commands.push({ type: "clear" });
                selected = over;
              }
            }
          }
        } else if (q.kind === "resetting") {
          if (h.shape !== "open_palm" || over !== null || !!h.brush) h.phase = { kind: "idle" };
          else if (moving) q.since = t;                                                         // held STILL for 1 s
          else if (!q.done && t - q.since >= TIMING.zoomResetHold) { q.done = true; zoom = 1; commands.push({ type: "zoomReset" }); }
        }

        // start something new: only from idle, only if no other hand is in control, and not while turning
        if (twist && (hi.id === twist.a || hi.id === twist.b)) { h.phase = { kind: "idle" }; continue; }
        if (hold && hold.id === hi.id) { h.phase = { kind: "idle" }; continue; }
        if (h.phase.kind === "idle" && (active === null || active === hi.id) && !hold && !h.brush) {
          if ((h.shape === "fist" || h.shape === "open_palm") && over && h.shape !== h.spent && !waveQuiet) h.phase = { kind: "holding", shape: h.shape, target: over, since: t };
          else if (h.shape === "point") h.phase = { kind: "pointing", target: over, since: t, done: false };
          else if (h.shape === "open_palm" && !over && !waveQuiet) h.phase = { kind: "resetting", since: t, done: false };
        }
      }

      // a brushing hand that dropped out of view (swept off the frame) flings what it was doing
      // a brushing hand that dropped out of view was being lowered, not brushing: none of the last 0.15 s shows, no fling
      for (const h of hands.values()) if (h.brush && h.lastSeen !== t) { drop("brush"); h.brush = null; }

      // 2c. one-hand hold-grab: ✌️ drag / pinky fine turn
      if (hold) {
        const h = hands.get(hold.id), seen = !!h && live.some((k) => k.id === hold!.id);
        const want = hold.kind === "move" ? "victory" : "pinky";
        // let go early: pulled away fast, or (✌️) the fingers clearly curling — 85% of their length at the grab
        const fe0 = h && seen ? features(live.find((k) => k.id === h.id)!.landmarks) : null;
        const curled = !!fe0 && hold.kind === "move" && hold.vz?.ext != null && Math.min(fe0.index, fe0.middle) < 0.85 * hold.vz.ext;
        const exiting = (!!h && seen && speedOf(h, t) > SHAPE.exitSpeed) || curled;
        if (!h || !seen || h.shape !== want || exiting) {
          // let go: drop what's still waiting (the exit, never shown); if the release was seen later than the grace,
          // put back the little that was shown after the exit began
          drop("hold");
          const end = (exiting ? t - 100 : seen ? h!.rawSince : h?.lastSeen ?? t) - SHAPE.releaseLead;
          if (hold.vz) {   // the V's zoom: keep what was shown for `end`, like the two-finger zoom
            drop("zoom"); const v = hold.vz, keep = [...v.hist].reverse().find((e) => e.t <= end)?.factor ?? v.hist[0].factor;
            if (Math.abs(keep - v.shown) >= 0.02) { v.shown = keep; commands.push({ type: "zoom", factor: keep, anchor: v.anchor }); }
            zoom = v.shown;
          }
          const back = [...hold.hist].reverse().find((e) => e.t <= end) ?? hold.hist[0];
          if (hold.kind === "move") { const dx = back.x - hold.shown.x, dy = back.y - hold.shown.y; if (Math.hypot(dx, dy) > 0.002) commands.push({ type: "move", dx, dy }); }
          else { const y = back.yaw - hold.shown.yaw, p = back.pitch - hold.shown.pitch, r = back.roll - hold.shown.roll; if (Math.max(Math.abs(y), Math.abs(p), Math.abs(r)) > 0.004) commands.push({ type: "tilt", yaw: y, pitch: p, roll: r }); }
          if (h) { h.armSince = null; if (exiting) h.spentHold = true; }
          hold = null;
        } else {
          const hi = live.find((k) => k.id === h.id)!, pc = palmCentre(hi.landmarks), k = SHAPE.holdSmooth;
          const nx = hold.palm.x + (pc.x - hold.palm.x) * k, ny = hold.palm.y + (pc.y - hold.palm.y) * k;
          let dx = nx - hold.palm.x, dy = ny - hold.palm.y;
          const cap = SHAPE.maxMove * Math.max(0.016, (t - hold.at) / 1000), mag = Math.hypot(dx, dy);
          if (mag > cap) { dx *= cap / mag; dy *= cap / mag; }
          hold.palm = { x: hold.palm.x + dx, y: hold.palm.y + dy }; hold.at = t;
          const ang = hold.angle + wrap(handAngle(hi.landmarks) - hold.angle) * k, da = wrap(ang - hold.angle); hold.angle = ang;
          const a = hold.acc;
          if (hold.kind === "move") {
            a.x += dx; a.y += dy;
            if (Math.hypot(a.x, a.y) >= SHAPE.moveStep) { later("hold", { type: "move", dx: a.x, dy: a.y }, t); hold.sent.x += a.x; hold.sent.y += a.y; a.x = a.y = 0; }
            // spread the V → zoom in, close it → zoom out, from the zoom on screen
            const v = hold.vz ??= { anchor: selected ?? "object", live: false, gap: vGap(hi.landmarks), ref: vGap(hi.landmarks), zoomAtRef: zoom, factor: zoom, shown: zoom, hist: [{ t, factor: zoom }] };
            // fingers starting to curl (letting go) also close the V: while either is shorter than 92% of how it
            // started, the V doesn't zoom — so letting go never reads as a zoom out
            const fe = features(hi.landmarks); v.ext ??= Math.min(fe.index, fe.middle);
            const curling = Math.min(fe.index, fe.middle) < 0.92 * v.ext;
            if (!curling) v.gap += (Math.max(0.05, vGap(hi.landmarks)) - v.gap) * SHAPE.gapSmooth;
            if (!v.live && Math.abs(v.gap / v.ref - 1) >= SHAPE.vZoomDead) { v.live = true; v.ref = v.gap; v.zoomAtRef = v.factor; }
            if (v.live && !curling) {
              const want = v.zoomAtRef * Math.pow(v.gap / v.ref, SHAPE.vZoomGain);
              const stp = Math.pow(SHAPE.maxZoomRate, Math.max(0.016, (t - v.hist[v.hist.length - 1].t) / 1000));
              const capped = Math.min(v.factor * stp, Math.max(v.factor / stp, want)), factor = Math.min(ZOOM.max, Math.max(ZOOM.min, capped));
              if (factor !== capped) { v.ref = v.gap; v.zoomAtRef = factor; }
              else if (capped !== want) v.zoomAtRef = factor / Math.pow(v.gap / v.ref, SHAPE.vZoomGain);
              if (Math.abs(factor - v.factor) >= 0.01) { v.factor = zoom = factor; later("zoom", { type: "zoom", factor, anchor: v.anchor }, t); }
            }
            v.hist.push({ t, factor: v.factor }); while (v.hist.length > 2 && t - v.hist[1].t > 4 * SHAPE.graceMs) v.hist.shift();
          } else {
            // the front follows the hand: left → turns left (yaw > 0), down → tips down (pitch > 0), twist → rolls
            a.yaw += -dx * SHAPE.aspect * SHAPE.tiltGain; a.pitch += dy * SHAPE.tiltGain; a.roll += da * SHAPE.rollGain;
            if (Math.max(Math.abs(a.yaw), Math.abs(a.pitch), Math.abs(a.roll)) >= SHAPE.tiltStep) {
              later("hold", { type: "tilt", yaw: a.yaw, pitch: a.pitch, roll: a.roll }, t);
              hold.sent.yaw += a.yaw; hold.sent.pitch += a.pitch; hold.sent.roll += a.roll; a.yaw = a.pitch = a.roll = 0;
            }
          }
          hold.hist.push({ t, ...hold.sent }); while (hold.hist.length > 2 && t - hold.hist[1].t > 4 * SHAPE.graceMs) hold.hist.shift();
        }
      }
      if (!hold && !twist) {
        for (const hi of live) {
          const h = hands.get(hi.id)!, kind = h.shape === "victory" ? "move" : h.shape === "pinky" ? "tilt" : null;
          const onIt = f.inside?.[h.id] ?? (f.over[h.id] ?? null) !== null;
          if (h.spentHold && (kind || indexOut(h.shape))) { h.armSince = null; continue; }
          if (!kind || !onIt || (active !== null && active !== h.id)) { h.armSince = null; continue; }
          if (h.armSince === null) h.armSince = t;
          if (t - h.armSince >= TIMING.dwell) {
            const zero = { x: 0, y: 0, yaw: 0, pitch: 0, roll: 0 };
            hold = { id: h.id, kind, palm: palmCentre(hi.landmarks), angle: handAngle(hi.landmarks), at: t, acc: { ...zero }, sent: { ...zero }, shown: { ...zero }, hist: [{ t, ...zero }], vz: null };
            // ✌️ on ONE part of the taken-apart object (Eric, 2026-12-16): that part is selected and magnified to 1.5×,
            // which turns every other part to dust; they come back only when you zoom out again
            const part = f.part?.[h.id];
            if (kind === "move" && part && part !== "object") {
              if (part !== selected) { commands.push({ type: "select", target: part }); selected = part; }
              if (zoom < SHAPE.focusZoom) { zoom = SHAPE.focusZoom; commands.push({ type: "zoom", factor: zoom, anchor: part }); }
            }
            h.phase = { kind: "idle" }; h.armSince = null;
            for (const o of hands.values()) if (o.id !== h.id) o.phase = { kind: "idle" };
            break;
          }
        }
      }

      // 3a. two-hand grab: zoom
      const pointing = live.map((hi) => hands.get(hi.id)!).filter((h) => indexOut(h.shape));
      const on = (h: Hand) => f.inside?.[h.id] ?? (f.over[h.id] ?? null) !== null;
      if (twist) {
        const a = hands.get(twist.a), b = hands.get(twist.b);
        const seen = (h: Hand | undefined) => !!h && live.some((k) => k.id === h.id);
        const exiting = (!!a && seen(a) && speedOf(a, t) > SHAPE.exitSpeed) || (!!b && seen(b) && speedOf(b, t) > SHAPE.exitSpeed);
        if (!a || !b || !indexOut(a.shape) || !indexOut(b.shape) || !seen(a) || !seen(b) || exiting) {
          const end = (exiting ? t - 100 : !seen(a) || !seen(b) ? Math.min(a?.lastSeen ?? t, b?.lastSeen ?? t) : t - SHAPE.stableMs) - SHAPE.releaseLead;
          drop("zoom"); release(twist, end, commands); zoom = twist.factor;
          if (exiting) for (const h of [a, b]) if (h) h.spentHold = true;
          twist = null;
        } else {
          // zoom from the distance between the fingertips (real proportions, like the angle)
          const sep = Math.hypot((b.cursor.x - a.cursor.x) * SHAPE.aspect, b.cursor.y - a.cursor.y);
          twist.dist += (Math.max(0.02, sep) - twist.dist) * SHAPE.gapSmooth;
          // less sensitive (Eric, 2026-12-16): nothing happens until the fingers have moved ±zoomDead of their start
          // distance (so settling the grab doesn't zoom), and then the zoom follows the distance to the power zoomGain
          // (doubling the distance gives 2^0.6 ≈ 1.5×, not 2×)
          if (!twist.live && Math.abs(twist.dist / twist.ref - 1) >= SHAPE.zoomDead) { twist.live = true; twist.ref = twist.dist; }
          const want = twist.live ? twist.zoomAtRef * Math.pow(twist.dist / twist.ref, SHAPE.zoomGain) : twist.factor;
          // never faster than maxZoomRate (a jumpy fingertip can't make it leap)
          const step = Math.pow(SHAPE.maxZoomRate, Math.max(0.016, (t - twist.hist[twist.hist.length - 1].t) / 1000));
          const capped = Math.min(twist.factor * step, Math.max(twist.factor / step, want));
          const factor = Math.min(ZOOM.max, Math.max(ZOOM.min, capped));
          if (factor !== capped) { twist.ref = twist.dist; twist.zoomAtRef = factor; }                 // at a limit: re-anchor
          else if (capped !== want) { twist.zoomAtRef = factor / Math.pow(twist.dist / twist.ref, SHAPE.zoomGain); }   // capped: carry on from here
          if (Math.abs(factor - twist.factor) >= 0.01) {
            twist.factor = zoom = factor;
            later("zoom", { type: "zoom", factor, anchor: twist.anchor }, t);
          }
          twist.hist.push({ t, factor: twist.factor });
          while (twist.hist.length > 2 && t - twist.hist[1].t > 4 * SHAPE.graceMs) twist.hist.shift();
        }
      }
      if (!twist && !hold) {
        if (pointing.length === 2 && pointing.every(on) && !pointing.some((h) => h.spentHold)) {
          if (twistArm === null) twistArm = t;
          if (t - twistArm >= TIMING.dwell) {
            const [a, b] = pointing.sort((x, y) => x.cursor.x - y.cursor.x);   // a = the left fingertip
            const d0 = Math.max(0.02, Math.hypot((b.cursor.x - a.cursor.x) * SHAPE.aspect, b.cursor.y - a.cursor.y));
            // the zoom anchors on what you selected by pointing first; nothing selected = the whole object
            twist = { a: a.id, b: b.id, anchor: selected ?? "object", live: false, shown: zoom, dist: d0, ref: d0, zoomAtRef: zoom, factor: zoom, hist: [{ t, factor: zoom }] };
            twistArm = null;
            for (const h of [a, b]) h.phase = { kind: "idle" };
          }
        } else twistArm = null;
      }

      // 3. control: the first hand to get busy keeps it until it goes idle (or is lost, above)
      if (active !== null && !busy(hands.get(active)!.phase)) active = null;
      if (active === null) for (const h of [...hands.values()].sort((a, b) => a.firstSeen - b.firstSeen)) if (busy(h.phase)) { active = h.id; break; }
      for (const h of hands.values()) if (active !== null && h.id !== active && busy(h.phase)) h.phase = { kind: "idle" };

      const out: HandOut[] = live.map((hi) => { const h = hands.get(hi.id)!; return { id: h.id, gesture: h.shape, cursor: h.cursor }; });
      // the grace delay: send what has waited long enough
      while (pending.length && t - pending[0].t >= SHAPE.graceMs) {
        const p = pending.shift()!; commands.push(p.cmd);
        if (p.cmd.type === "zoom" && twist) twist.shown = p.cmd.factor;
        if (p.cmd.type === "zoom" && hold?.vz) hold.vz.shown = p.cmd.factor;
        if (hold && p.src === "hold") { const s = hold.shown, c: any = p.cmd;
          if (c.type === "move") { s.x += c.dx; s.y += c.dy; } else if (c.type === "tilt") { s.yaw += c.yaw; s.pitch += c.pitch; s.roll += c.roll; } }
      }
      return { hands: out, active: twist ? twist.a : hold ? hold.id : active, commands, turning: !!twist, mode: twist ? "zoom" : hold ? hold.kind : null };
    },
  };
}
