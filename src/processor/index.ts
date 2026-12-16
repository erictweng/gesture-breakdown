// ┌──────────────────────────────────────────────────────────────────────────────────────────────┐
// │  The gesture processor (M2). Written by the agent at Eric's request ("just run it");         │
// │  walkthrough in docs/M2.md. `npm test` replays every recorded clip through it.               │
// └──────────────────────────────────────────────────────────────────────────────────────────────┘
//
// Three layers, each a small step:
//   1. SHAPE   per frame: 21 points → point / fist / open_palm / pinch / none (ratios to hand size, so distance
//              from the camera doesn't matter), then debounced so a 1–3 frame flicker never counts.
//   2. HAND    one state machine per hand: dwell-to-select, hold-then-change (fist ⇄ palm), palm-reset.
//   2b. GRAB   two hands: both index fingertips on the object → spread/squeeze = zoom, twist = turn (Eric 2026-12-16;
//              replaced the one-hand thumb–index pinch zoom, which was "a little buggy").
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
  releaseMs: 250,     // letting go of a grab (a finger curling, or a hand dropping out of view) moves that fingertip in
                      // its last ~0.1–0.2 s: on release the zoom goes back to what it was this long before (clip 09,
                      // when it was a one-hand pinch,
                      // through the real app ended at 1× after reaching 3×)
  gapSmooth: 0.5,     // low-pass on the distance between the two fingertips while grabbed
  aspect: 16 / 9,     // camera frame width ÷ height: angles between fingertips are measured in real proportions
  turnSmooth: 0.5,    // two-hand turn: low-pass on the steering-wheel angle
  turnStep: 0.01,     // ...send a turn once it adds up to this (radians, ≈ 0.6°)
  turnGain: 1.5,      // ...object turns this many times the wheel's turn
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
};

const opposite = (s: Shape2): Shape2 => (s === "fist" ? "open_palm" : "fist");
/** Busy = mid-gesture, which is what "in control" means. Pointing at empty space isn't a gesture yet. */
const busy = (p: Phase) => p.kind !== "idle" && !(p.kind === "pointing" && p.target === null);

// ---------------------------------------------------------------- 3. ARBITER --------------------------------------

/** Two hands closer than this (palm centres, screen fraction) are one real hand reported twice. Keep the older. */
export const GHOST_DIST = 0.1;

// the two-hand grab. Zoom follows the fingertips' DISTANCE from a reference: spread → in, squeeze → out, from whatever
// zoom is on screen. At 1× or 3× the reference moves with the fingers, so the very next squeeze (or spread) acts at once.
type Grab = { a: 0 | 1; b: 0 | 1; angle: number; acc: number; anchor: string; dist: number; ref: number; zoomAtRef: number; factor: number; hist: { t: number; factor: number }[] };
const indexOut = (g: Gesture) => g === "point" || g === "pinch";   // thumb near or not: the index is what touches

/** On release, keep the zoom from `releaseMs` before the grab let go (at `end`), if the last moment changed it. */
function release(p: Grab, end: number, out: Command[]) {
  const before = [...p.hist].reverse().find((e) => e.t <= end - SHAPE.releaseMs)?.factor ?? p.hist[0].factor;
  if (Math.abs(before - p.factor) >= 0.05) { p.factor = before; out.push({ type: "zoom", factor: before, anchor: p.anchor }); }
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

  return {
    step(f: FrameIn): StepOut {
      const t = f.t, commands: Command[] = [];
      if (f.selected !== undefined) selected = f.selected;                                         // the app's selection
      if (f.zoom != null && !twist) zoom = Math.min(ZOOM.max, Math.max(ZOOM.min, f.zoom));   // mouse, object switch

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
          h = { id: hi.id, firstSeen: t, lastSeen: t, raw: "none", rawSince: t, shape: "none", shapeSince: t, cursor: { x: 0, y: 0 }, trail: [], phase: { kind: "idle" }, spent: null };
          hands.set(hi.id, h);
        }
        h.lastSeen = t;

        // 1. shape, debounced
        const feat = features(hi.landmarks);
        const raw = rawShape(feat);
        if (raw !== h.raw) { h.raw = raw; h.rawSince = t; }
        if (t - h.rawSince >= SHAPE.stableMs && h.shape !== h.raw) { h.shape = h.raw; h.shapeSince = t; }
        if (h.spent && h.shape !== h.spent && h.shape !== "none") h.spent = null;   // a different shape re-arms
        h.cursor = h.shape === "point" || h.shape === "pinch"
          ? { x: hi.landmarks[L.index_tip].x, y: hi.landmarks[L.index_tip].y } : palmCentre(hi.landmarks);
        h.trail.push({ ...h.cursor, t }); while (h.trail.length > 1 && t - h.trail[0].t > SHAPE.stillWindowMs) h.trail.shift();
        const span = t - h.trail[0].t;
        const moving = span > 0 && dist(h.trail[0], h.cursor) / (span / 1000) > SHAPE.stillSpeed;
        const open = openness(feat);

        // 2. this hand's state machine
        const over = f.over[hi.id] ?? null;
        const p = h.phase;
        if (p.kind === "holding") {
          if (h.shape !== p.shape || over !== p.target) h.phase = { kind: "idle" };      // stepped away: start over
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
          if (h.shape !== "open_palm" || over !== null) h.phase = { kind: "idle" };
          else if (!q.done && t - q.since >= TIMING.zoomResetHold) { q.done = true; zoom = 1; commands.push({ type: "zoomReset" }); }
        }

        // start something new: only from idle, only if no other hand is in control, and not while turning
        if (twist && (hi.id === twist.a || hi.id === twist.b)) { h.phase = { kind: "idle" }; continue; }
        if (h.phase.kind === "idle" && (active === null || active === hi.id)) {
          if ((h.shape === "fist" || h.shape === "open_palm") && over && h.shape !== h.spent) h.phase = { kind: "holding", shape: h.shape, target: over, since: t };
          else if (h.shape === "point") h.phase = { kind: "pointing", target: over, since: t, done: false };
          else if (h.shape === "open_palm" && !over) h.phase = { kind: "resetting", since: t, done: false };
        }
      }

      // 3a. two-hand grab: zoom + turn
      const pointing = live.map((hi) => hands.get(hi.id)!).filter((h) => indexOut(h.shape));
      const on = (h: Hand) => f.inside?.[h.id] ?? (f.over[h.id] ?? null) !== null;
      const angleOf = (a: Hand, b: Hand) => Math.atan2(b.cursor.y - a.cursor.y, (b.cursor.x - a.cursor.x) * SHAPE.aspect);
      if (twist) {
        const a = hands.get(twist.a), b = hands.get(twist.b);
        const seen = (h: Hand | undefined) => !!h && live.some((k) => k.id === h.id);
        if (!a || !b || !indexOut(a.shape) || !indexOut(b.shape) || !seen(a) || !seen(b)) {
          const end = !seen(a) || !seen(b) ? Math.min(a?.lastSeen ?? t, b?.lastSeen ?? t) : t - SHAPE.stableMs;
          release(twist, end, commands); zoom = twist.factor; twist = null;
        } else {
          // zoom from the distance between the fingertips (real proportions, like the angle)
          const sep = Math.hypot((b.cursor.x - a.cursor.x) * SHAPE.aspect, b.cursor.y - a.cursor.y);
          twist.dist += (Math.max(0.02, sep) - twist.dist) * SHAPE.gapSmooth;
          const want = twist.zoomAtRef * (twist.dist / twist.ref), factor = Math.min(ZOOM.max, Math.max(ZOOM.min, want));
          if (factor !== want) { twist.ref = twist.dist; twist.zoomAtRef = factor; }                   // at a limit: re-anchor
          if (Math.abs(factor - twist.factor) >= 0.01) {
            twist.factor = zoom = factor; twist.hist.push({ t, factor });
            while (twist.hist.length > 2 && t - twist.hist[1].t > 2 * SHAPE.releaseMs) twist.hist.shift();
            commands.push({ type: "zoom", factor, anchor: twist.anchor });
          }
          let da = angleOf(a, b) - twist.angle; da = Math.atan2(Math.sin(da), Math.cos(da));   // shortest way round
          twist.angle += da * SHAPE.turnSmooth; twist.acc += da * SHAPE.turnSmooth;
          if (Math.abs(twist.acc) >= SHAPE.turnStep) { commands.push({ type: "rotate", delta: twist.acc * SHAPE.turnGain }); twist.acc = 0; }
        }
      }
      if (!twist) {
        if (pointing.length === 2 && pointing.every(on)) {
          if (twistArm === null) twistArm = t;
          if (t - twistArm >= TIMING.dwell) {
            const [a, b] = pointing.sort((x, y) => x.cursor.x - y.cursor.x);   // a = the left fingertip
            const d0 = Math.max(0.02, Math.hypot((b.cursor.x - a.cursor.x) * SHAPE.aspect, b.cursor.y - a.cursor.y));
            // the zoom anchors on what you selected by pointing first; nothing selected = the whole object
            twist = { a: a.id, b: b.id, angle: angleOf(a, b), acc: 0, anchor: selected ?? "object", dist: d0, ref: d0, zoomAtRef: zoom, factor: zoom, hist: [{ t, factor: zoom }] };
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
      return { hands: out, active: twist ? twist.a : active, commands, turning: !!twist };
    },
  };
}
