import { describe, it, expect } from "vitest";
import { cameraToScreen, coverRect, inside01, screenToFraction, stageRect } from "../src/app/mapping";

describe("AR overlay mapping (M3.5): the fingertip is the cursor, 1:1 with the video", () => {
  it("cover: a 16:9 video in a 3:2 window fills the height and is cropped equally left and right", () => {
    const r = coverRect(1280, 720, 1440, 960);
    expect(r.h).toBeCloseTo(960); expect(r.w).toBeCloseTo(1706.67, 1); expect(r.x).toBeCloseTo(-133.33, 1); expect(r.y).toBe(0);
  });
  it("cover: in a wide window it fills the width and crops top and bottom", () => {
    const r = coverRect(1280, 720, 2000, 900);
    expect(r.w).toBeCloseTo(2000); expect(r.y).toBeLessThan(0); expect(r.y * 2 + r.h).toBeCloseTo(900);
  });
  it("the centre of the camera is the centre of the screen and of the stage, whatever the window", () => {
    for (const [W, H] of [[1440, 900], [1280, 860], [1920, 1080], [900, 900]]) {
      const v = coverRect(1280, 720, W, H), s = stageRect(W, H), c = cameraToScreen({ x: 0.5, y: 0.5 }, v);
      expect(c.x).toBeCloseTo(W / 2); expect(c.y).toBeCloseTo(H / 2);
      const f = screenToFraction(c, s); expect(f.x).toBeCloseTo(0.5); expect(f.y).toBeCloseTo(0.5);
    }
  });
  it("a fingertip seen at a spot in the video maps to that exact spot on screen (no stretching)", () => {
    const v = coverRect(1280, 720, 1440, 900);
    const a = cameraToScreen({ x: 0.4, y: 0.3 }, v), b = cameraToScreen({ x: 0.6, y: 0.3 }, v);
    // moving 0.2 of the video's width moves 0.2 of the DISPLAYED video's width
    expect(b.x - a.x).toBeCloseTo(0.2 * v.w);
  });
  it("the stage is 3:2, the window's height, centred; spots outside it are outside", () => {
    const s = stageRect(1600, 900);
    expect(s.h).toBe(900); expect(s.w).toBe(1350); expect(s.x).toBe(125);
    expect(inside01(screenToFraction({ x: 100, y: 450 }, s))).toBe(false);
    expect(inside01(screenToFraction({ x: 800, y: 450 }, s))).toBe(true);
  });
});
