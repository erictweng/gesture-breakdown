// Gestures with no recorded clip yet (Eric asked for them after M3): zooming OUT with a pinch, and the two-hand turn.
// The hands are real recorded hands (a pinch from clip 09, a point from clip 01), moved and reshaped frame by frame.
import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { createProcessor, features, palmCentre, rawShape } from "../src/processor";
import type { Command, FrameIn, HandIn, Pt } from "../src/processor/types";

const clip = (n: string) => JSON.parse(readFileSync(new URL(`./clips/${n}.json`, import.meta.url), "utf8"));
const handAt = (n: string, from: number, to: number) => clip(n).frames.find((f: any) => f.t >= from && f.t <= to && f.hands.length).hands[0] as HandIn;
const PINCH = handAt("09-zoom", 600, 1500), POINT = handAt("01-point-select", 1200, 2000);
const size = (l: Pt[]) => Math.hypot(l[0].x - l[9].x, l[0].y - l[9].y);

/** The pinch hand with the thumb tip moved so the thumb–index gap is `gap` hand sizes. */
function pinchWithGap(gap: number, id: 0 | 1 = 0): HandIn {
  const l = PINCH.landmarks.map((p) => ({ ...p })), tip = l[8], th = l[4];
  const d = Math.hypot(th.x - tip.x, th.y - tip.y) || 1e-6, want = gap * size(l);
  l[4] = { x: tip.x + ((th.x - tip.x) / d) * want, y: tip.y + ((th.y - tip.y) / d) * want, z: th.z };
  return { ...PINCH, id, landmarks: l };
}
/** The point hand moved so its fingertip sits at (x, y). Hand 1 is mirrored (the other hand: palm on the other
 *  side of its fingertip), like two real hands pointing at one spot. */
function pointAt(x: number, y: number, id: 0 | 1): HandIn {
  const tip = POINT.landmarks[8], m = id === 1 ? -1 : 1;
  return { ...POINT, id, landmarks: POINT.landmarks.map((p) => ({ x: x + (p.x - tip.x) * m, y: p.y + y - tip.y, z: p.z })) };
}

type Step = { ms: number; hands: (k: number) => HandIn[]; over?: string | null };
function run(steps: Step[], start = { zoom: 1 }) {
  const p = createProcessor(), out: Command[] = [], at: number[] = [];
  let t = 0, first = true, turning = false;
  for (const s of steps) {
    for (let e = 0; e < s.ms; e += 16, t += 16) {
      const hands = s.hands(e / s.ms), over: FrameIn["over"] = {};
      for (const h of hands) over[h.id] = s.over === undefined ? "object" : s.over;
      const r = p.step({ t, hands, over, ...(first ? { zoom: start.zoom } : {}) });
      first = false; out.push(...r.commands); for (const _ of r.commands) at.push(t); turning ||= !!r.turning;
    }
  }
  const zooms = out.map((c, i) => ({ ...c, t: at[i] })).filter((c): c is Extract<Command, { type: "zoom" }> & { t: number } => c.type === "zoom");
  const turned = out.filter((c): c is Extract<Command, { type: "rotate" }> => c.type === "rotate").reduce((s, c) => s + c.delta, 0);
  return { out, lastZoom: zooms.at(-1)?.factor, zooms, turned, turning };
}
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

describe("one-hand pinch no longer zooms (retired, Eric 2026-12-16)", () => {
  it("pinch on the object and spread: no zoom", () => {
    expect(features(pinchWithGap(0.13).landmarks).gap).toBeCloseTo(0.13, 5);
    const r = run([{ ms: 300, hands: () => [pinchWithGap(0.13)] }, { ms: 800, hands: (k) => [pinchWithGap(lerp(0.13, 0.4, k))] }]);
    expect(r.zooms).toEqual([]);
  });
});

describe("two-hand zoom: both index fingertips on the object, spread = in, together = out, from the zoom on screen", () => {
  // two pointing hands, fingertips `sep` apart (in real proportions) around the middle, the line at `deg`
  const two = (sep: number, deg = 0) => {
    const a = (deg * Math.PI) / 180, r = sep / 2, cx = 0.5, cy = 0.35, dx = (Math.cos(a) * r) / (16 / 9), dy = Math.sin(a) * r;
    return [pointAt(cx - dx, cy - dy, 0), pointAt(cx + dx, cy + dy, 1)];
  };
  // less sensitive (Eric): a 10% dead zone, then zoom = (distance ratio)^0.6 — so twice the distance ≈ 1.43× from the
  // dead zone's edge (0.165 → 0.3: (0.3 / 0.165)^0.6)
  it("spread to twice the distance → ≈ 1.43× (was 2×), then back together → 1×", () => {
    const r = run([{ ms: 500, hands: () => two(0.15) }, { ms: 800, hands: (k) => two(lerp(0.15, 0.3, k)) }, { ms: 300, hands: () => two(0.3) },
      { ms: 800, hands: (k) => two(lerp(0.3, 0.15, k)) }, { ms: 300, hands: () => two(0.15) }]);
    expect(Math.max(...r.zooms.map((z) => z.factor))).toBeCloseTo(Math.pow(0.3 / 0.165, 0.6), 1);
    expect(r.lastZoom).toBeCloseTo(1, 1);
    expect(r.zooms.every((z) => z.anchor === "object")).toBe(true);      // nothing selected: the whole object
  });
  it("Eric's case: at 3×, grab, spread (stays 3×), then bring together → zooms out at once", () => {
    const r = run([{ ms: 500, hands: () => two(0.15) }, { ms: 600, hands: (k) => two(lerp(0.15, 0.4, k)) }, { ms: 600, hands: (k) => two(lerp(0.4, 0.2, k)) }, { ms: 300, hands: () => two(0.2) }], { zoom: 3 });
    expect(Math.max(...r.zooms.map((z) => z.factor))).toBeLessThanOrEqual(3);
    expect(r.lastZoom).toBeCloseTo(3 * Math.pow(0.5, 0.6), 1);          // half the distance: 3 × 0.5^0.6 ≈ 1.98
  });
  it("a second grab carries on from the first one's zoom", () => {
    const r = run([{ ms: 500, hands: () => two(0.15) }, { ms: 600, hands: (k) => two(lerp(0.15, 0.3, k)) }, { ms: 400, hands: () => two(0.3) },
      { ms: 700, hands: () => [] }, { ms: 500, hands: () => two(0.2) }, { ms: 600, hands: (k) => two(lerp(0.2, 0.25, k)) }, { ms: 300, hands: () => two(0.25) }]);
    const first = Math.pow(0.3 / 0.165, 0.6);
    expect(Math.min(...r.zooms.filter((z) => z.t > 2400).map((z) => z.factor))).toBeGreaterThan(first - 0.05);
    expect(r.lastZoom).toBeCloseTo(first * Math.pow(0.25 / 0.22, 0.6), 1);
  });
  it("the zoom anchors on the part selected first (by pointing), not on whatever the fingers land on", () => {
    const p = createProcessor(); let t = 0; const zooms: Command[] = [];
    const step = (hands: HandIn[], ms: number, sel: string | null, over: string) => {
      for (let e = 0; e < ms; e += 16, t += 16) zooms.push(...p.step({ t, hands, over: Object.fromEntries(hands.map((h) => [h.id, over])), inside: Object.fromEntries(hands.map((h) => [h.id, true])), selected: sel }).commands);
    };
    step(two(0.15), 500, "speaker", "screen");
    for (let k = 1; k <= 40; k++) step(two(0.15 + 0.15 * (k / 40)), 16, "speaker", "screen");
    const z = zooms.filter((c): c is Extract<Command, { type: "zoom" }> => c.type === "zoom");
    expect(z.length).toBeGreaterThan(0);
    expect(new Set(z.map((c) => c.anchor))).toEqual(new Set(["speaker"]));
    expect(zooms.some((c) => c.type === "select")).toBe(false);          // two fingers on it is a grab, not a select
  });
  it("small wobbles while grabbed (±8% of the distance) don't zoom at all", () => {
    const r = run([{ ms: 500, hands: () => two(0.2) }, { ms: 2000, hands: (k) => two(0.2 * (1 + 0.08 * Math.sin(k * 20))) }]);
    expect(r.zooms).toEqual([]);
  });
  it("one finger off the object: no grab, no zoom", () => {
    const p = createProcessor(); let t = 0; const out: Command[] = [];
    for (let e = 0; e < 1500; e += 16, t += 16) {
      const hands = two(0.15 + 0.15 * (e / 1500));
      out.push(...p.step({ t, hands, over: { 0: "object", 1: null }, inside: { 0: true, 1: false } }).commands);
    }
    expect(out.filter((c) => c.type === "zoom")).toEqual([]);
  });
});

describe("twist no longer turns (retired, Eric 2026-12-16)", () => {
  const pair = (deg: number) => {
    const a = (deg * Math.PI) / 180, r = 0.12, cx = 0.5, cy = 0.35, dx = (Math.cos(a) * r) / (16 / 9), dy = Math.sin(a) * r;
    return [pointAt(cx - dx, cy - dy, 0), pointAt(cx + dx, cy + dy, 1)];
  };
  it("both fingertips on it and a 30° twist: grabbed (for zoom), but nothing turns", () => {
    const r = run([{ ms: 500, hands: () => pair(0) }, { ms: 1000, hands: (k) => pair(30 * k) }, { ms: 300, hands: () => pair(30) }]);
    expect(r.turning).toBe(true);
    expect(r.out.filter((c) => c.type === "rotate" || c.type === "tilt" || c.type === "spin")).toEqual([]);
  });
});

// ---- new one-hand shapes, made from the real point hand -------------------------------------------------------
const chain = { index: [5, 6, 7, 8], middle: [9, 10, 11, 12], ring: [13, 14, 15, 16], pinky: [17, 18, 19, 20] } as const;
/** copy finger `from`'s shape (relative to its knuckle) onto finger `to`, scaled */
const copyFinger = (l: Pt[], from: readonly number[], to: readonly number[], k = 1) =>
  to.forEach((j, n) => { if (n) l[j] = { x: l[to[0]].x + (l[from[n]].x - l[from[0]].x) * k, y: l[to[0]].y + (l[from[n]].y - l[from[0]].y) * k, z: l[j].z }; });
const VICTORY = (() => { const l = POINT.landmarks.map((p) => ({ ...p })); copyFinger(l, chain.index, chain.middle); return l; })();
const PINKY = (() => { const l = POINT.landmarks.map((p) => ({ ...p })), straight = l.map((p) => ({ ...p }));
  copyFinger(l, chain.middle, chain.index); copyFinger(straight, chain.index, chain.pinky, 0.85); chain.pinky.forEach((j) => (l[j] = straight[j])); return l; })();
const PALM = (() => { for (const n of ["04-disassemble", "10-reset"]) for (const f of clip(n).frames) for (const h of f.hands)
  if (rawShape(features(h.landmarks)) === "open_palm") return h as HandIn; throw new Error("no palm frame"); })();
/** a hand shape (landmarks) moved so its palm centre sits at (x, y), turned by `deg` on screen about the palm */
function shapeAt(l: Pt[], x: number, y: number, deg = 0, id: 0 | 1 = 0): HandIn {
  const c = palmCentre(l), a = (deg * Math.PI) / 180, A = 16 / 9;
  return { ...POINT, id, landmarks: l.map((p) => { const dx = (p.x - c.x) * A, dy = p.y - c.y;
    return { x: x + (dx * Math.cos(a) - dy * Math.sin(a)) / A, y: y + dx * Math.sin(a) + dy * Math.cos(a), z: p.z }; }) };
}
const sum = (out: Command[], type: "move" | "tilt") => out.filter((c) => c.type === type).reduce((s: any, c: any) => {
  for (const k of Object.keys(c)) if (k !== "type") s[k] = (s[k] ?? 0) + c[k]; return s; }, {} as Record<string, number>);

describe("the new shapes are told apart", () => {
  it("✌️ reads as victory, the pinky alone as pinky, and they don't break point / palm", () => {
    expect(rawShape(features(VICTORY))).toBe("victory");
    expect(rawShape(features(PINKY))).toBe("pinky");
    expect(rawShape(features(POINT.landmarks))).toBe("point");
    expect(rawShape(features(PALM.landmarks))).toBe("open_palm");
  });
});

describe("✌️ drag: index + middle on the object for 0.3 s, then the object follows the hand", () => {
  it("moves by what the hand moved after the grab", () => {
    const r = run([{ ms: 500, hands: () => [shapeAt(VICTORY, 0.5, 0.5)] }, { ms: 800, hands: (k) => [shapeAt(VICTORY, 0.5 - 0.2 * k, 0.5 + 0.1 * k)] }, { ms: 300, hands: () => [shapeAt(VICTORY, 0.3, 0.6)] }]);
    const m = sum(r.out, "move");
    expect(m.dx).toBeCloseTo(-0.2, 1); expect(m.dy).toBeCloseTo(0.1, 1);
    expect(r.out.some((c) => c.type === "select" || c.type === "tilt" || c.type === "zoom")).toBe(false);
  });
  it("not before 0.3 s on the object, and never off it", () => {
    expect(sum(run([{ ms: 200, hands: (k) => [shapeAt(VICTORY, 0.5 - 0.2 * k, 0.5)] }]).out, "move").dx).toBeUndefined();
    expect(sum(run([{ ms: 1200, hands: (k) => [shapeAt(VICTORY, 0.5 - 0.2 * k, 0.5)], over: null }]).out, "move").dx).toBeUndefined();
  });
  it("letting go (the hand drops out of view fast) keeps where it was a moment before", () => {
    const r = run([{ ms: 500, hands: () => [shapeAt(VICTORY, 0.5, 0.5)] }, { ms: 500, hands: (k) => [shapeAt(VICTORY, 0.5 + 0.1 * k, 0.5)] }, { ms: 300, hands: () => [shapeAt(VICTORY, 0.6, 0.5)] },
      { ms: 96, hands: (k) => [shapeAt(VICTORY, 0.6, 0.5 + 0.3 * k)] }, { ms: 600, hands: () => [] }]);
    const m = sum(r.out, "move");
    expect(m.dx).toBeCloseTo(0.1, 1); expect(Math.abs(m.dy)).toBeLessThan(0.03);
  });
});

describe("✌️ on one part of the taken-apart object: select it, zoom to 1.5× (the others turn to dust), then drag", () => {
  const go = (zoom0: number) => {
    const p = createProcessor(), out: Command[] = []; let t = 0;
    for (let e = 0; e < 1200; e += 16, t += 16) {
      const x = e < 500 ? 0.5 : 0.5 - 0.1 * Math.min(1, (e - 500) / 500), hands = [shapeAt(VICTORY, x, 0.5)];
      out.push(...p.step({ t, hands, over: { 0: "object" }, inside: { 0: true }, part: { 0: "speaker" }, zoom: t === 0 ? zoom0 : undefined }).commands);
    }
    return out;
  };
  it("selects the part, zooms to 1.5× on it, and still drags", () => {
    const out = go(1);
    expect(out.filter((c) => c.type === "select")).toEqual([{ type: "select", target: "speaker" }]);
    expect(out.filter((c) => c.type === "zoom")).toEqual([{ type: "zoom", factor: 1.5, anchor: "speaker" }]);
    expect(sum(out, "move").dx).toBeCloseTo(-0.1, 1);
  });
  it("already zoomed past 1.5×: keeps that zoom", () => {
    expect(go(2).filter((c) => c.type === "zoom")).toEqual([]);
  });
  it("on the whole object (no part under it): just drags", () => {
    const p = createProcessor(), out: Command[] = []; let t = 0;
    for (let e = 0; e < 1200; e += 16, t += 16) out.push(...p.step({ t, hands: [shapeAt(VICTORY, 0.5 - 0.1 * Math.max(0, (e - 500) / 700), 0.5)], over: { 0: "object" }, inside: { 0: true }, part: { 0: "object" } }).commands);
    expect(out.some((c) => c.type === "zoom" || c.type === "select")).toBe(false);
  });
});

describe("pinky fine turn: pinky on the object for 0.3 s; left/right = turn, up/down = tip, wrist twist = roll", () => {
  it("hand left → turns left (yaw > 0), small: a 10%-of-width move is about 9°", () => {
    const r = run([{ ms: 500, hands: () => [shapeAt(PINKY, 0.5, 0.5)] }, { ms: 600, hands: (k) => [shapeAt(PINKY, 0.5 - 0.1 * k, 0.5)] }, { ms: 300, hands: () => [shapeAt(PINKY, 0.4, 0.5)] }]);
    const s = sum(r.out, "tilt");
    expect((s.yaw * 180) / Math.PI).toBeGreaterThan(7); expect((s.yaw * 180) / Math.PI).toBeLessThan(11);
    expect(Math.abs(s.pitch)).toBeLessThan(0.01); expect(Math.abs(s.roll)).toBeLessThan(0.01);
    expect(r.out.some((c) => c.type === "move")).toBe(false);
  });
  it("hand down → tips down (pitch > 0); hand up → pitch < 0", () => {
    expect(sum(run([{ ms: 500, hands: () => [shapeAt(PINKY, 0.5, 0.4)] }, { ms: 600, hands: (k) => [shapeAt(PINKY, 0.5, 0.4 + 0.15 * k)] }, { ms: 300, hands: () => [shapeAt(PINKY, 0.5, 0.55)] }]).out, "tilt").pitch).toBeGreaterThan(0.1);
    expect(sum(run([{ ms: 500, hands: () => [shapeAt(PINKY, 0.5, 0.5)] }, { ms: 600, hands: (k) => [shapeAt(PINKY, 0.5, 0.5 - 0.15 * k)] }, { ms: 300, hands: () => [shapeAt(PINKY, 0.5, 0.35)] }]).out, "tilt").pitch).toBeLessThan(-0.1);
  });
  it("a 30° clockwise wrist twist rolls it 0.6 × 30° = 18° clockwise", () => {
    const s = sum(run([{ ms: 500, hands: () => [shapeAt(PINKY, 0.5, 0.5)] }, { ms: 800, hands: (k) => [shapeAt(PINKY, 0.5, 0.5, 30 * k)] }, { ms: 300, hands: () => [shapeAt(PINKY, 0.5, 0.5, 30)] }]).out, "tilt");
    expect((s.roll * 180) / Math.PI).toBeGreaterThan(15); expect((s.roll * 180) / Math.PI).toBeLessThan(19);
  });
  it("holding still doesn't drift", () => {
    expect(sum(run([{ ms: 2500, hands: () => [shapeAt(PINKY, 0.5, 0.5)] }]).out, "tilt").yaw ?? 0).toBe(0);
  });
});

describe("brush to spin: an open hand sweeping across the object turns it with the hand, then keeps turning", () => {
  // the palm moving from (x0, y0) to (x1, y1); `on` = over the object
  const sweep = (x0: number, y0: number, x1: number, y1: number, ms: number, on: boolean | ((k: number) => boolean) = true): Step & { onFn: (k: number) => boolean } => ({
    ms, hands: (k) => [shapeAt(PALM.landmarks, lerp(x0, x1, k), lerp(y0, y1, k))], onFn: typeof on === "function" ? on : () => on });
  function go(steps: ReturnType<typeof sweep>[], spinning = false) {
    const p = createProcessor(), out: Command[] = []; let t = 0;
    for (const s of steps) for (let e = 0; e < s.ms; e += 16, t += 16) {
      const hands = s.hands(e / s.ms), on = s.onFn(e / s.ms);
      out.push(...p.step({ t, hands, over: Object.fromEntries(hands.map((h) => [h.id, on ? "object" : null])), inside: Object.fromEntries(hands.map((h) => [h.id, on])), spinning }).commands);
    }
    return out;
  }
  const turned = (out: Command[]) => out.filter((c): c is Extract<Command, { type: "brush" }> => c.type === "brush").reduce((s, c) => ({ yaw: s.yaw + c.yaw, pitch: s.pitch + c.pitch }), { yaw: 0, pitch: 0 });
  const flings = (out: Command[]) => out.filter((c): c is Extract<Command, { type: "fling" }> => c.type === "fling");
  it("sweep right across it: it turns right with the hand (about 4 rad per frame height), and stopping on it doesn't fling", () => {
    const out = go([sweep(0.4, 0.5, 0.4, 0.5, 300), sweep(0.4, 0.5, 0.65, 0.5, 300), sweep(0.65, 0.5, 0.65, 0.5, 600)]);
    const r = turned(out);
    expect(r.yaw).toBeGreaterThan(0.25 * (16 / 9) * 4 * 0.6); expect(Math.abs(r.pitch)).toBeLessThan(0.1);
    expect(flings(out)).toEqual([]);
  });
  it("sweep down: it tips forward (pitch > 0); sweep up: the other way", () => {
    expect(turned(go([sweep(0.5, 0.3, 0.5, 0.3, 300), sweep(0.5, 0.3, 0.5, 0.65, 250), sweep(0.5, 0.65, 0.5, 0.65, 600)])).pitch).toBeGreaterThan(0.6);
    expect(turned(go([sweep(0.5, 0.65, 0.5, 0.65, 300), sweep(0.5, 0.65, 0.5, 0.3, 250), sweep(0.5, 0.3, 0.5, 0.3, 600)])).pitch).toBeLessThan(-0.6);
  });
  it("sweep off the edge while moving: it keeps spinning that way (fling), both axes", () => {
    const out = go([sweep(0.4, 0.5, 0.4, 0.5, 300), sweep(0.4, 0.5, 0.7, 0.6, 300, (k) => k < 0.7), sweep(0.7, 0.6, 0.7, 0.6, 400, false)]);
    const f = flings(out);
    expect(f.length).toBe(1); expect(f[0].yaw).toBeGreaterThan(1); expect(f[0].pitch).toBeGreaterThan(0.2);
  });
  it("right to left = clockwise from above (the front moves left: yaw < 0)", () => {
    const out = go([sweep(0.6, 0.5, 0.6, 0.5, 300), sweep(0.6, 0.5, 0.3, 0.5, 300, (k) => k < 0.7), sweep(0.3, 0.5, 0.3, 0.5, 300, false)]);
    expect(flings(out)[0].yaw).toBeLessThan(-1);
  });
  it("the fling is sent after the last brush turn (a turn arriving later would cancel it in the scene)", () => {
    const out = go([sweep(0.4, 0.5, 0.4, 0.5, 300), sweep(0.4, 0.5, 0.7, 0.5, 300, (k) => k < 0.7), sweep(0.7, 0.5, 0.7, 0.5, 400, false)]);
    const kinds = out.map((c) => c.type).filter((k) => k === "brush" || k === "fling");
    expect(kinds.at(-1)).toBe("fling"); expect(kinds.filter((k) => k === "fling").length).toBe(1);
  });
  it("waving OFF the object does nothing now", () => {
    expect(go([sweep(0.8, 0.5, 0.8, 0.5, 200, false), sweep(0.8, 0.5, 0.3, 0.5, 250, false), sweep(0.3, 0.5, 0.3, 0.5, 300, false)]).filter((c) => c.type === "brush" || c.type === "fling")).toEqual([]);
  });
  it("a palm held on it and drifting slowly doesn't brush (so palm → fist still works)", () => {
    expect(go([sweep(0.5, 0.5, 0.53, 0.52, 1500)]).filter((c) => c.type === "brush")).toEqual([]);
  });
  it("lowering the hand through it and out of view turns nothing", () => {
    const out = go([sweep(0.5, 0.4, 0.5, 0.4, 300), sweep(0.5, 0.4, 0.5, 0.75, 120), { ...sweep(0, 0, 0, 0, 500), hands: () => [] }]);
    expect(out.filter((c) => c.type === "brush" || c.type === "fling")).toEqual([]);
  });
  it("while it spins, a palm held still stops it; the hand that flung it can't stop it just by staying open", () => {
    const fist = clip("04-disassemble").frames.find((f: any) => f.t > 1000 && f.hands.length).hands[0] as HandIn;
    const flung = [sweep(0.4, 0.5, 0.4, 0.5, 300), sweep(0.4, 0.5, 0.7, 0.5, 300, (k) => k < 0.7)];
    const a = go([...flung, sweep(0.7, 0.5, 0.7, 0.5, 1500, false)], true);
    expect(flings(a).length).toBe(1); expect(a.filter((c) => c.type === "stopSpin")).toEqual([]);
    const b = go([...flung, sweep(0.7, 0.5, 0.7, 0.5, 400, false), { ms: 300, hands: () => [{ ...fist, id: 0 }], onFn: () => false }, sweep(0.7, 0.5, 0.7, 0.5, 600, false)], true);
    expect(b.filter((c) => c.type === "stopSpin").length).toBe(1);
  });
  it("another hand held up still stops a spin", () => {
    expect(go([{ ms: 300, hands: () => [], onFn: () => false }, sweep(0.5, 0.5, 0.5, 0.5, 800, false)], true).filter((c) => c.type === "stopSpin").length).toBe(1);
  });
});

describe("grace: the exit from a gesture is never shown (no follow-then-snap, no zoom bounce)", () => {
  const FIST = clip("04-disassemble").frames.find((f: any) => f.t > 1000 && f.hands.length).hands[0] as HandIn;
  const fistAt = (x: number, y: number) => shapeAt(FIST.landmarks, x, y);
  // the running total of what was SHOWN (commands in order), to catch any overshoot
  const path = (out: Command[]) => { let x = 0; const xs: number[] = []; for (const c of out) if (c.type === "move") { x += c.dx; xs.push(x); } return xs; };
  it("✌️ drag, stop, then pull the hand away (still ✌️ for 0.2 s, then gone): it stays where you stopped", () => {
    const r = run([{ ms: 500, hands: () => [shapeAt(VICTORY, 0.5, 0.5)] }, { ms: 600, hands: (k) => [shapeAt(VICTORY, 0.5 - 0.1 * k, 0.5)] }, { ms: 300, hands: () => [shapeAt(VICTORY, 0.4, 0.5)] },
      { ms: 200, hands: (k) => [shapeAt(VICTORY, 0.4 + 0.25 * k, 0.5 + 0.2 * k)] }, { ms: 600, hands: () => [] }]);
    const xs = path(r.out);
    expect(xs.at(-1)).toBeCloseTo(-0.1, 1);
    expect(Math.max(...xs)).toBeLessThan(0.005);              // never followed the hand back to the right
  });
  it("✌️ drag, stop, then the fingers curl to a fist while the hand drifts: no extra movement shown", () => {
    const r = run([{ ms: 500, hands: () => [shapeAt(VICTORY, 0.5, 0.5)] }, { ms: 600, hands: (k) => [shapeAt(VICTORY, 0.5 - 0.1 * k, 0.5)] }, { ms: 300, hands: () => [shapeAt(VICTORY, 0.4, 0.5)] },
      { ms: 100, hands: (k) => [shapeAt(VICTORY, 0.4 + 0.04 * k, 0.5)] }, { ms: 500, hands: (k) => [fistAt(0.44 + 0.05 * k, 0.5)] }]);
    const xs = path(r.out);
    expect(Math.abs(xs.at(-1)! + 0.1)).toBeLessThan(0.012);
    expect(Math.max(...xs)).toBeLessThan(0.005);
  });
  const two = (sep: number, dy = 0) => { const r = sep / 2, dx = r / (16 / 9); return [pointAt(0.5 - dx, 0.35 + dy, 0), pointAt(0.5 + dx, 0.35 + dy, 1)]; };
  const twoFists = (sep: number) => { const r = sep / 2, dx = r / (16 / 9); return [{ ...fistAt(0.5 - dx, 0.45), id: 0 as const }, { ...fistAt(0.5 + dx, 0.45), id: 1 as const }]; };
  it("zoom in, hold, then let go (fingers drift together as they curl): the zoom holds, no in-then-out", () => {
    const r = run([{ ms: 500, hands: () => two(0.15) }, { ms: 800, hands: (k) => two(lerp(0.15, 0.3, k)) }, { ms: 400, hands: () => two(0.3) },
      { ms: 110, hands: (k) => two(lerp(0.3, 0.22, k)) }, { ms: 500, hands: () => twoFists(0.2) }]);
    const z = r.zooms.map((c) => c.factor), peak = Math.max(...z);
    expect(peak).toBeGreaterThan(1.35);
    expect(r.lastZoom).toBeCloseTo(peak, 1);                         // ended at the zoom you held
    const afterPeak = z.slice(z.indexOf(peak));
    expect(Math.min(...afterPeak)).toBeGreaterThan(peak - 0.03);     // never dipped on the way out
  });
  it("zoom, hold, then yank both hands away fast: stops at once, the zoom holds, and no new grab until another shape", () => {
    const r = run([{ ms: 500, hands: () => two(0.15) }, { ms: 800, hands: (k) => two(lerp(0.15, 0.3, k)) }, { ms: 400, hands: () => two(0.3) },
      { ms: 200, hands: (k) => two(lerp(0.3, 0.24, k), 0.4 * k) }, { ms: 800, hands: () => two(0.24, 0.4) }]);
    const z = r.zooms.map((c) => c.factor), peak = Math.max(...z);
    expect(r.lastZoom).toBeCloseTo(peak, 1);
  });
  it("still continuous while you move: a slow spread shows up just 0.15 s behind", () => {
    const p = createProcessor(); let t = 0, first = -1; const startMove = 500;
    for (let e = 0; e < 2000; e += 16, t += 16) {
      const k = Math.max(0, (e - 500) / 1200), hands = two(0.15 * (1 + Math.min(1, k)));
      const r = p.step({ t, hands, over: { 0: "object", 1: "object" } });
      if (first < 0 && r.commands.some((c) => c.type === "zoom")) first = t;
    }
    // the 10% dead zone is crossed ~0.15 s into the spread (with smoothing); the first zoom shows 0.15 s after that
    expect(first - startMove).toBeGreaterThan(250); expect(first - startMove).toBeLessThan(380);
  });
});


// ---- Eric 2026-12-16: "when the user uses two fingers to drag, they should be able to expand their two fingers to
// expand the item from there, keeping the motion seamless" ----------------------------------------------------------
describe("✌️ drag + spread the V = zoom, in one motion", () => {
  /** the ✌️ hand with the middle finger turned `deg` away from the index (about its knuckle, real proportions) */
  const vWith = (deg: number) => { const l = VICTORY.map((p) => ({ ...p })), A = 16 / 9, c = l[9], a = (deg * Math.PI) / 180;
    for (const j of [10, 11, 12]) { const dx = (l[j].x - c.x) * A, dy = l[j].y - c.y;
      l[j] = { x: c.x + (dx * Math.cos(a) - dy * Math.sin(a)) / A, y: c.y + dx * Math.sin(a) + dy * Math.cos(a), z: l[j].z }; }
    return l; };
  const gap = (l: Pt[]) => features(l) && Math.hypot(l[8].x - l[12].x, l[8].y - l[12].y) / Math.hypot(l[0].x - l[9].x, l[0].y - l[9].y);
  it("a spread V still reads as ✌️, and its gap grows with the spread", () => {
    for (const d of [-5, 10, 25]) expect(rawShape(features(vWith(d)))).toBe("victory");
    expect(gap(vWith(25))).toBeGreaterThan(2 * gap(vWith(-5)));
  });
  it("spread while dragging: it moves AND zooms in; close the V again: zooms back out", () => {
    const r = run([{ ms: 500, hands: () => [shapeAt(vWith(0), 0.5, 0.5)] },
      { ms: 800, hands: (k) => [shapeAt(vWith(25 * k), 0.5 - 0.1 * k, 0.5)] }, { ms: 300, hands: () => [shapeAt(vWith(25), 0.4, 0.5)] }]);
    const peak = Math.max(...r.zooms.map((z) => z.factor));
    expect(peak).toBeGreaterThan(1.3);
    expect(sum(r.out, "move").dx).toBeCloseTo(-0.1, 1);
    const back = run([{ ms: 500, hands: () => [shapeAt(vWith(0), 0.5, 0.5)] }, { ms: 700, hands: (k) => [shapeAt(vWith(25 * k), 0.5, 0.5)] },
      { ms: 300, hands: () => [shapeAt(vWith(25), 0.5, 0.5)] }, { ms: 700, hands: (k) => [shapeAt(vWith(25 * (1 - k)), 0.5, 0.5)] }, { ms: 300, hands: () => [shapeAt(vWith(0), 0.5, 0.5)] }]);
    expect(back.lastZoom).toBeLessThan(1.1);
  });
  it("just dragging (the V wobbling a few degrees) doesn't zoom", () => {
    const r = run([{ ms: 500, hands: () => [shapeAt(vWith(5), 0.5, 0.5)] }, { ms: 1500, hands: (k) => [shapeAt(vWith(5 + 3 * Math.sin(k * 25)), 0.5 - 0.15 * k, 0.5)] }]);
    expect(r.zooms).toEqual([]);
  });
  it("letting go after a spread (the fingers curl, which also closes the V): the zoom holds, no bounce", () => {
    const FIST = clip("04-disassemble").frames.find((f: any) => f.t > 1000 && f.hands.length).hands[0] as HandIn;
    const open = shapeAt(vWith(25), 0.5, 0.5).landmarks, shut = shapeAt(FIST.landmarks, 0.5, 0.5).landmarks;
    const curl = (k: number): HandIn => ({ ...POINT, id: 0, landmarks: open.map((p, i) => ({ x: lerp(p.x, shut[i].x, k), y: lerp(p.y, shut[i].y, k), z: p.z })) });
    const r = run([{ ms: 500, hands: () => [shapeAt(vWith(0), 0.5, 0.5)] }, { ms: 700, hands: (k) => [shapeAt(vWith(25 * k), 0.5, 0.5)] },
      { ms: 400, hands: () => [shapeAt(vWith(25), 0.5, 0.5)] }, { ms: 250, hands: (k) => [curl(k)] }, { ms: 500, hands: () => [{ ...FIST, id: 0 as const, landmarks: shut }] }]);
    const z = r.zooms.map((c) => c.factor), peak = Math.max(...z);
    expect(peak).toBeGreaterThan(1.3);
    expect(Math.min(...z.slice(z.indexOf(peak)))).toBeGreaterThan(peak - 0.03);
  });
});
