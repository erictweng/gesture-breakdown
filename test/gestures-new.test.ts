// Gestures with no recorded clip yet (Eric asked for them after M3): zooming OUT with a pinch, and the two-hand turn.
// The hands are real recorded hands (a pinch from clip 09, a point from clip 01), moved and reshaped frame by frame.
import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { createProcessor, features } from "../src/processor";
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
  it("spread to twice the distance → 2×, then back together → 1×", () => {
    const r = run([{ ms: 500, hands: () => two(0.15) }, { ms: 800, hands: (k) => two(lerp(0.15, 0.3, k)) }, { ms: 300, hands: () => two(0.3) },
      { ms: 800, hands: (k) => two(lerp(0.3, 0.15, k)) }, { ms: 300, hands: () => two(0.15) }]);
    expect(Math.max(...r.zooms.map((z) => z.factor))).toBeCloseTo(2, 1);
    expect(r.lastZoom).toBeCloseTo(1, 1);
    expect(r.zooms.every((z) => z.anchor === "object")).toBe(true);      // nothing selected: the whole object
  });
  it("Eric's case: at 3×, grab, spread (stays 3×), then bring together → zooms out at once", () => {
    const r = run([{ ms: 500, hands: () => two(0.15) }, { ms: 600, hands: (k) => two(lerp(0.15, 0.4, k)) }, { ms: 600, hands: (k) => two(lerp(0.4, 0.2, k)) }, { ms: 300, hands: () => two(0.2) }], { zoom: 3 });
    expect(Math.max(...r.zooms.map((z) => z.factor))).toBeLessThanOrEqual(3);
    expect(r.lastZoom).toBeCloseTo(1.5, 1);
  });
  it("a second grab carries on from the first one's zoom", () => {
    const r = run([{ ms: 500, hands: () => two(0.15) }, { ms: 600, hands: (k) => two(lerp(0.15, 0.3, k)) }, { ms: 400, hands: () => two(0.3) },
      { ms: 700, hands: () => [] }, { ms: 500, hands: () => two(0.2) }, { ms: 600, hands: (k) => two(lerp(0.2, 0.25, k)) }, { ms: 300, hands: () => two(0.25) }]);
    expect(Math.min(...r.zooms.filter((z) => z.t > 2400).map((z) => z.factor))).toBeGreaterThan(1.8);
    expect(r.lastZoom).toBeCloseTo(2 * 0.25 / 0.2, 1);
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
  it("one finger off the object: no grab, no zoom", () => {
    const p = createProcessor(); let t = 0; const out: Command[] = [];
    for (let e = 0; e < 1500; e += 16, t += 16) {
      const hands = two(0.15 + 0.15 * (e / 1500));
      out.push(...p.step({ t, hands, over: { 0: "object", 1: null }, inside: { 0: true, 1: false } }).commands);
    }
    expect(out.filter((c) => c.type === "zoom")).toEqual([]);
  });
});

describe("two-hand turn: both fingertips on the object for 0.3 s, then twist the line between them", () => {
  const pair = (deg: number) => {
    const a = (deg * Math.PI) / 180, r = 0.12, cx = 0.5, cy = 0.35;
    // positions in real proportions (x is 16:9 wide), so a 30° twist on screen is a 30° twist here
    const dx = (Math.cos(a) * r) / (16 / 9), dy = Math.sin(a) * r;
    return [pointAt(cx - dx, cy - dy, 0), pointAt(cx + dx, cy + dy, 1)];
  };
  it("a 30° clockwise twist turns the object 1.5 × 30° = 45°", () => {
    const r = run([{ ms: 500, hands: () => pair(0) }, { ms: 1000, hands: (k) => pair(30 * k) }, { ms: 300, hands: () => pair(30) }]);
    expect(r.turning).toBe(true);
    expect((r.turned * 180) / Math.PI).toBeGreaterThan(40);
    expect((r.turned * 180) / Math.PI).toBeLessThan(46);
  });
  it("anticlockwise turns the other way", () => {
    const r = run([{ ms: 500, hands: () => pair(0) }, { ms: 1000, hands: (k) => pair(-20 * k) }, { ms: 300, hands: () => pair(-20) }]);
    expect((r.turned * 180) / Math.PI).toBeLessThan(-25);
  });
  it("holding still while grabbed doesn't drift", () => {
    const r = run([{ ms: 500, hands: () => pair(0) }, { ms: 2000, hands: () => pair(0) }]);
    expect(r.turning).toBe(true);
    expect(Math.abs((r.turned * 180) / Math.PI)).toBeLessThan(1);
  });
  it("twisting before the 0.3 s grab, or off the object, turns nothing", () => {
    expect(run([{ ms: 200, hands: () => pair(0) }, { ms: 50, hands: () => [] }, { ms: 200, hands: () => pair(10) }]).turned).toBe(0);
    expect(run([{ ms: 500, hands: () => pair(0), over: null }, { ms: 1000, hands: (k) => pair(30 * k), over: null }]).turned).toBe(0);
  });
  it("one hand pointing and the other doing something else is not a turn", () => {
    const fist = clip("04-disassemble").frames.find((f: any) => f.t > 1000 && f.hands.length).hands[0] as HandIn;
    const r = run([{ ms: 1500, hands: (k) => [pair(30 * k)[0], { ...fist, id: 1, landmarks: fist.landmarks.map((p) => ({ ...p, x: p.x + 0.3 })) }] }]);
    expect(r.turned).toBe(0);
  });
  it("letting go with one hand ends the turn", () => {
    const r = run([{ ms: 500, hands: () => pair(0) }, { ms: 500, hands: (k) => pair(20 * k) }, { ms: 500, hands: (k) => [pair(20 + 20 * k)[0]] }]);
    expect((r.turned * 180) / Math.PI).toBeLessThan(31);   // only the first 20° (× 1.5) counted
  });
});
