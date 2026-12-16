import { describe, it, expect } from "vitest";
import { OneEuro, OneEuro2 } from "../src/app/oneEuro";
import { cameraToStage, cursorVisible, REACH } from "../src/app/mapping";

// deterministic noise
const rand = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296 - 0.5; };
const sd = (xs: number[]) => { const m = xs.reduce((a, b) => a + b, 0) / xs.length; return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length); };

describe("One Euro cursor filter", () => {
  it("cuts jitter on a still hand by more than half", () => {
    const f = new OneEuro(), r = rand(7), raw: number[] = [], out: number[] = [];
    for (let i = 0; i < 300; i++) { const v = 0.5 + r() * 0.01; raw.push(v); out.push(f.filter(v, i * 16.7)); }
    expect(sd(out.slice(50))).toBeLessThan(sd(raw.slice(50)) * 0.5);
  });
  it("keeps up with a quick move: 90% of a 0.4-screen jump within 150 ms at 60 fps", () => {
    const f = new OneEuro(); let t = 0, v = 0;
    for (let i = 0; i < 60; i++) v = f.filter(0.3, (t += 16.7));
    const start = t; while (v < 0.3 + 0.9 * 0.4 && t - start < 1000) v = f.filter(0.7, (t += 16.7));
    expect(t - start).toBeLessThanOrEqual(150);
  });
  it("a filter with no speed term lags badly (deliberately broken: proves the speed test can fail)", () => {
    const f = new OneEuro(1.2, 0); let t = 0, v = 0;
    for (let i = 0; i < 60; i++) v = f.filter(0.3, (t += 16.7));
    const start = t; while (v < 0.66 && t - start < 1000) v = f.filter(0.7, (t += 16.7));
    expect(t - start).toBeGreaterThan(150);
  });
  it("the first sample passes straight through; reset forgets the past", () => {
    const f = new OneEuro2();
    expect(f.filter({ x: 0.2, y: 0.8 }, 0)).toEqual({ x: 0.2, y: 0.8 });
    f.reset(); expect(f.filter({ x: 0.9, y: 0.1 }, 50)).toEqual({ x: 0.9, y: 0.1 });
  });
});

describe("camera → stage mapping", () => {
  it("maps the reachable box onto the whole stage and clamps outside it", () => {
    expect(cameraToStage({ x: REACH.x0, y: REACH.y0 })).toEqual({ x: 0, y: 0 });
    expect(cameraToStage({ x: REACH.x1, y: REACH.y1 })).toEqual({ x: 1, y: 1 });
    const mid = cameraToStage({ x: 0.5, y: (REACH.y0 + REACH.y1) / 2 });
    expect(mid.x).toBeCloseTo(0.5, 9); expect(mid.y).toBeCloseTo(0.5, 9);
    expect(cameraToStage({ x: -1, y: 2 })).toEqual({ x: 0, y: 1 });
  });
});

describe("cursor visibility (SPEC 1a)", () => {
  it("shows a cursor for point and pinch only", () => {
    expect(["point", "pinch", "fist", "open_palm", "none"].filter(cursorVisible)).toEqual(["point", "pinch"]);
  });
});
