// Tests of the harness itself, with fake processors that fire scripted commands. If these fail, the scoreboard
// (clips.test.ts) can't be trusted, whatever the processor does.
import { describe, it, expect } from "vitest";
import type { Command, GestureProcessor, HandIn } from "../src/processor/types";
import { OBJECT_BOX, type ClipSpec } from "../src/clips/script";
import { CLIP_FORMAT, check, replay, validateClip, type ClipFile } from "../src/harness/replay";

const hand = (x: number, y: number, id: 0 | 1 = 0): HandIn => ({
  id, handedness: "Right", score: 0.9, landmarks: Array.from({ length: 21 }, () => ({ x, y, z: 0 })),
});
const clipOf = (frames: ClipFile["frames"]): ClipFile => ({ format: CLIP_FORMAT, name: "synthetic", recordedAt: "now", frames });
const spec = (commands: string[], state: "whole" | "apart" = "whole", zoomAtLeast?: number): ClipSpec => ({
  name: "synthetic", title: "", proves: "", steps: [], seconds: 1, hands: 1,
  scene: { state, boxes: [OBJECT_BOX] }, expect: { commands, zoomAtLeast },
});
// fires the given command on the given frame index; cursor = the hand's first landmark
const scripted = (at: Record<number, Command[]>): GestureProcessor & { seen: (string | null)[] } => {
  let i = 0; const seen: (string | null)[] = [];
  return { seen, step(f) {
    seen.push(f.hands.length ? f.over[f.hands[0].id] ?? null : null);
    const cmds = at[i++] ?? [];
    return { active: null, commands: cmds, hands: f.hands.map((h) => ({ id: h.id, gesture: "none", cursor: h.landmarks[0] })) };
  } };
};
const frames = (n: number, x = 0.5, y = 0.5, dt = 33) => Array.from({ length: n }, (_, k) => ({ t: k * dt, hands: [hand(x, y)] }));

describe("harness", () => {
  it("feeds `over` from the previous frame's cursor (first frame is always null)", () => {
    const p = scripted({});
    replay(p, spec([]), clipOf([{ t: 0, hands: [hand(0.5, 0.5)] }, { t: 33, hands: [hand(0.05, 0.5)] }, { t: 66, hands: [hand(0.5, 0.5)] }]));
    expect(p.seen).toEqual([null, "object", null]);
  });

  it("drops a second disassemble (already apart) and a reassemble during the 900 ms animation", () => {
    const r = replay(scripted({ 1: [{ type: "disassemble" }], 5: [{ type: "disassemble" }], 10: [{ type: "reassemble" }], 40: [{ type: "reassemble" }] }),
      spec(["disassemble", "reassemble"]), clipOf(frames(60)));
    expect(r.sequence).toEqual(["disassemble", "reassemble"]);
    expect(r.dropped.map((d) => d.why)).toEqual(["object still animating", "object still animating"]);
  });

  it("refuses reassemble on a whole object", () => {
    const r = replay(scripted({ 2: [{ type: "reassemble" }] }), spec([]), clipOf(frames(5)));
    expect(r.sequence).toEqual([]);
    expect(r.dropped[0].why).toBe("already whole");
  });

  it("merges consecutive zooms and tracks the largest factor", () => {
    const z = (factor: number): Command[] => [{ type: "zoom", factor, anchor: "object" }];
    const r = replay(scripted({ 1: z(1.2), 2: z(1.9), 3: z(1.4), 5: [{ type: "zoomReset" }], 6: z(1.1) }), spec([]), clipOf(frames(8)));
    expect(r.sequence).toEqual(["zoom", "zoomReset", "zoom"]);
    expect(r.zoomMax).toBe(1.9);
  });

  it("a matching run passes and a wrong one fails with a readable reason (deliberately broken case)", () => {
    const good = replay(scripted({ 3: [{ type: "disassemble" }] }), spec(["disassemble"]), clipOf(frames(5)));
    expect(check(spec(["disassemble"]), good)).toEqual([]);
    const bad = replay(scripted({ 3: [{ type: "disassemble" }], 4: [{ type: "zoomReset" }] }), spec(["disassemble"]), clipOf(frames(5)));
    expect(check(spec(["disassemble"]), bad)).toEqual(["expected [disassemble] but the scene got [disassemble, zoomReset]"]);
  });

  it("fails a zoom that never got big enough, or left 1..3", () => {
    const small = replay(scripted({ 1: [{ type: "zoom", factor: 1.2, anchor: "object" }] }), spec(["zoom"], "whole", 1.5), clipOf(frames(3)));
    expect(check(spec(["zoom"], "whole", 1.5), small)).toEqual(["zoom only reached 1.20×, needs ≥ 1.5×"]);
    const wild = replay(scripted({ 1: [{ type: "zoom", factor: 4, anchor: "object" }] }), spec(["zoom"]), clipOf(frames(3)));
    expect(check(spec(["zoom"]), wild)).toEqual(["zoom factor 4.00 is outside 1..3"]);
  });

  it("rejects malformed clip files", () => {
    expect(validateClip(clipOf(frames(2)))).toBe(true);
    const short = clipOf([{ t: 0, hands: [{ ...hand(0.5, 0.5), landmarks: hand(0.5, 0.5).landmarks.slice(0, 20) }] }]);
    expect(validateClip(short)).toBe(false);
    expect(validateClip({ ...clipOf([]), format: "other" })).toBe(false);
  });
});
