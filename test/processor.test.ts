// Robustness of the processor beyond the 12 recorded clips: the same clips distorted the ways real use distorts them.
// The thresholds were tuned on these clips, so these tests guard against "only works on exactly those recordings".
import { existsSync, readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { CLIPS, clipByName, type ClipSpec } from "../src/clips/script";
import { check, replay, type ClipFile } from "../src/harness/replay";
import { createProcessor, features, palmCentre, rawShape } from "../src/processor";
import type { Pt } from "../src/processor/types";

const load = (name: string) => JSON.parse(readFileSync(new URL(`./clips/${name}.json`, import.meta.url), "utf8")) as ClipFile;
const mapHands = (c: ClipFile, fn: (l: Pt[]) => Pt[]): ClipFile => ({ ...c, frames: c.frames.map((f) => ({ ...f, hands: f.hands.map((h) => ({ ...h, landmarks: fn(h.landmarks) })) })) });
const run = (spec: ClipSpec, c: ClipFile) => check(spec, replay(createProcessor(), spec, c));
const rand = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296 - 0.5; };

describe("all 12 clips survive real-world distortions", () => {
  for (const spec of CLIPS) {
    if (!existsSync(new URL(`./clips/${spec.name}.json`, import.meta.url))) { it.todo(`${spec.name}: not recorded yet`); continue; }
    const clip = load(spec.name);
    it(`${spec.name}: hand 25% smaller and 25% bigger (further / closer to the camera)`, () => {
      for (const k of [0.75, 1.25]) {
        // scale each hand about the point it aims with (index tip when pointing/pinching, palm centre otherwise), so
        // it aims at the same spot on screen, just bigger or smaller, like moving towards or away from the camera
        const scaled = mapHands(clip, (l) => {
          const sh = rawShape(features(l)), c = sh === "point" || sh === "pinch" ? l[8] : palmCentre(l);
          return l.map((p) => ({ x: c.x + (p.x - c.x) * k, y: c.y + (p.y - c.y) * k, z: p.z }));
        });
        expect(run(spec, scaled), `×${k}`).toEqual([]);
      }
    });
    it(`${spec.name}: landmark jitter (σ ≈ 0.3% of the frame)`, () => {
      const r = rand(42);
      expect(run(spec, mapHands(clip, (l) => l.map((p) => ({ x: p.x + r() * 0.006, y: p.y + r() * 0.006, z: p.z }))))).toEqual([]);
    });
    it(`${spec.name}: a slower camera (every other frame dropped, about 35–50 fps)`, () => {
      expect(run(spec, { ...clip, frames: clip.frames.filter((_, i) => i % 2 === 0) })).toEqual([]);
    });
  }
  it("11-two-hands: hand ids swapped (control follows who started first, not the id)", () => {
    const c = load("11-two-hands");
    const swapped = { ...c, frames: c.frames.map((f) => ({ ...f, hands: f.hands.map((h) => ({ ...h, id: (1 - h.id) as 0 | 1 })) })) };
    expect(run(clipByName("11-two-hands")!, swapped)).toEqual([]);
  });
});

describe("the rules are about time, not luck (deliberately changed clips must change the result)", () => {
  const warp = (c: ClipFile, k: number): ClipFile => ({ ...c, frames: c.frames.map((f) => ({ ...f, t: f.t * k })) });
  it("05 slow-open played 3× faster becomes a real disassemble", () => {
    const r = replay(createProcessor(), clipByName("05-slow-open")!, warp(load("05-slow-open"), 1 / 3));
    expect(r.sequence).toEqual(["disassemble"]);
  });
  it("02 point-pass swept 4× slower dwells long enough to select", () => {
    const r = replay(createProcessor(), clipByName("02-point-pass")!, warp(load("02-point-pass"), 4));
    expect(r.sequence).toContain("select");
  });
  it("07 reassemble-relax without the spent-shape rule would explode again (the trap is real)", () => {
    // cut the clip right after the reassemble, so the relax starts as a FRESH fist: then it must disassemble
    const c = load("07-reassemble-relax");
    const fresh = { ...c, frames: c.frames.filter((f) => f.t >= 2300).map((f) => ({ ...f, t: f.t - 2300 })) };
    const r = replay(createProcessor(), { ...clipByName("07-reassemble-relax")!, scene: { ...clipByName("07-reassemble-relax")!.scene, state: "whole" } }, fresh);
    expect(r.sequence).toEqual(["disassemble"]);
  });
});

describe("shape classifier on the measured numbers (docs/M2.md)", () => {
  const f = (index: number, middle: number, ring: number, pinky: number, gap: number) => ({ index, middle, ring, pinky, gap });
  it("names the five shapes from their typical ratios", () => {
    expect(rawShape(f(1.58, 0.55, 0.47, 0.46, 0.83))).toBe("point");
    expect(rawShape(f(0.81, 0.84, 0.83, 0.84, 0.26))).toBe("fist");
    expect(rawShape(f(1.53, 1.65, 1.65, 1.45, 0.88))).toBe("open_palm");
    expect(rawShape(f(1.18, 0.72, 0.66, 0.68, 0.13))).toBe("pinch");
    expect(rawShape(f(1.69, 0.70, 0.65, 0.65, 1.0))).toBe("point");          // a spread pinch looks like a point...
    expect(rawShape(f(1.69, 0.70, 0.65, 0.65, 1.0), true)).toBe("pinch");    // ...unless the hand is already pinching
    expect(rawShape(f(1.1, 1.1, 1.1, 1.1, 0.6))).toBe("none");               // half-open: in between
  });
  it("features are ratios: the same hand at twice the size gives the same numbers", () => {
    const l = load("04-disassemble").frames.find((x) => x.hands.length)!.hands[0].landmarks;
    const big = l.map((p) => ({ x: p.x * 2, y: p.y * 2, z: p.z }));
    const a = features(l), b = features(big);
    for (const k of Object.keys(a) as (keyof typeof a)[]) expect(b[k]).toBeCloseTo(a[k], 9);
  });
});
