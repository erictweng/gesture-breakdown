// The clips Eric records in M0 (record.html) and the harness replays in M2 (npm test).
// Expectations live HERE, not in the clip files, so a wrong expectation can be fixed without re-recording.

export type Box = { id: string; x0: number; y0: number; x1: number; y1: number };
export type SceneState = "whole" | "apart";

export type Expect = {
  /** Command types after the scene filter, in order. Consecutive zooms count as one "zoom". */
  commands: string[];
  /** If set, the largest zoom factor reached must be at least this. */
  zoomAtLeast?: number;
};

export type ClipSpec = {
  name: string;
  title: string;
  /** What the clip proves, in one line (shown in test names). */
  proves: string;
  /** What Eric does, in order, and when (seconds into the recording). The current step is shown big while recording. */
  steps: { at: number; text: string }[];
  seconds: number;
  hands: 1 | 2;
  scene: { state: SceneState; boxes: Box[] };
  expect: Expect;
};

/** The on-screen stand-in for the 3D object while recording: the middle of the frame (mirrored 0..1 coords). */
export const OBJECT_BOX: Box = { id: "object", x0: 0.3, y0: 0.22, x1: 0.7, y1: 0.78 };
const whole = { state: "whole" as const, boxes: [OBJECT_BOX] };
const apart = { state: "apart" as const, boxes: [OBJECT_BOX] };

export const CLIPS: ClipSpec[] = [
  {
    name: "01-point-select", title: "Point to select", proves: "a 0.3 s point on the object selects it; on empty space clears it",
    steps: [{ at: 0, text: "RIGHT hand: point at the box and hold still" }, { at: 2.5, text: "Move your finger OFF the box into empty space and hold" }, { at: 4.5, text: "Drop your hand out of view" }],
    seconds: 6, hands: 1, scene: whole, expect: { commands: ["select", "clear"] },
  },
  {
    name: "02-point-pass", title: "Point sweeps past", proves: "a cursor passing over the object without stopping selects nothing",
    steps: [{ at: 0, text: "Point and sweep quickly across the box, side to side, never stopping" }, { at: 5, text: "Drop your hand" }],
    seconds: 6, hands: 1, scene: whole, expect: { commands: [] },
  },
  {
    name: "03-left-select", title: "Left hand selects", proves: "either hand can point and select (clearing is covered by 01)",
    steps: [{ at: 0, text: "LEFT hand: point at the box and hold still" }, { at: 3.5, text: "Drop your hand out of view" }],
    seconds: 6, hands: 1, scene: whole, expect: { commands: ["select"] },
  },
  {
    name: "04-disassemble", title: "Fist → palm", proves: "fist held on the whole object, then a quick open, takes it apart",
    steps: [{ at: 0, text: "Make a fist over the box and hold" }, { at: 2, text: "Snap your hand OPEN, palm to the camera" }, { at: 4, text: "Drop your hand out of view" }],
    seconds: 6, hands: 1, scene: whole, expect: { commands: ["disassemble"] },
  },
  {
    name: "05-slow-open", title: "Fist opens slowly", proves: "a change slower than 0.6 s fires nothing",
    steps: [{ at: 0, text: "Make a fist over the box and hold" }, { at: 1.5, text: "Open VERY slowly… keep going… (about 3 seconds)" }, { at: 6.5, text: "Drop your hand" }],
    seconds: 8, hands: 1, scene: whole, expect: { commands: [] },
  },
  {
    name: "06-reassemble", title: "Palm → fist", proves: "open palm held on the apart object, then a quick close, puts it back together",
    steps: [{ at: 0, text: "Open palm over the box, hold" }, { at: 2, text: "Close it into a FIST, quickly" }, { at: 4, text: "Drop your hand out of view" }],
    seconds: 6, hands: 1, scene: apart, expect: { commands: ["reassemble"] },
  },
  {
    name: "07-reassemble-relax", title: "Reassemble, then relax", proves: "CONFLICT: opening your hand right after reassembling does not explode it again",
    steps: [{ at: 0, text: "Open palm over the box, hold" }, { at: 1.5, text: "Close it into a FIST, quickly" }, { at: 2.2, text: "Now just relax: open your hand and LEAVE it open on the box (don't close it again)" }],
    seconds: 7, hands: 1, scene: apart, expect: { commands: ["reassemble"] },
  },
  {
    name: "08-explode-rest", title: "Explode, then rest", proves: "CONFLICT: a palm left on the object after exploding does not reset the zoom",
    steps: [{ at: 0, text: "Make a fist over the box and hold" }, { at: 1.5, text: "Open it to a palm" }, { at: 2.2, text: "Leave the open palm on the box, keep still" }],
    seconds: 7, hands: 1, scene: whole, expect: { commands: ["disassemble"] },
  },
  {
    name: "09-zoom", title: "Pinch to zoom", proves: "RETIRED GESTURE: a one-hand pinch no longer zooms (two-hand grab replaced it, Eric 2026-12-16); the spread pinch reads as a point and selects",
    steps: [{ at: 0, text: "ONE hand only (other hand out of view): pinch thumb + index over the box" }, { at: 1.5, text: "Slowly spread thumb and index wide apart" }, { at: 4.5, text: "Bring them back together about halfway" }, { at: 6.5, text: "Drop your hand" }],
    seconds: 8, hands: 1, scene: whole, expect: { commands: ["select"] },
  },
  {
    name: "10-zoom-reset", title: "Palm off the object", proves: "an open palm held 1 s off the object resets the zoom",
    steps: [{ at: 0, text: "Open palm BESIDE the box (not on it), hold still" }, { at: 4.5, text: "Drop your hand" }],
    seconds: 6, hands: 1, scene: whole, expect: { commands: ["zoomReset"] },
  },
  {
    name: "11-two-hands", title: "Two hands at once", proves: "ARBITRATION: the hand that started first stays in control (its spread pinch selects; the second hand's fist → palm is ignored)",
    steps: [{ at: 0, text: "RIGHT hand: pinch over the box" }, { at: 1, text: "RIGHT hand: spread slowly, then keep holding it there" }, { at: 3, text: "LEFT hand too: make a FIST over the box, hold" }, { at: 4.5, text: "LEFT hand: snap it OPEN, flat palm (right hand still holding)" }, { at: 7, text: "Drop both hands" }],
    seconds: 9, hands: 2, scene: whole, expect: { commands: ["select"] },   // was ["zoom"] before the one-hand pinch was retired
  },
  {
    name: "12-hand-lost", title: "Hand leaves mid-gesture", proves: "a hand gone over 0.5 s cancels its half-done gesture",
    steps: [{ at: 0, text: "Make a fist over the box" }, { at: 0.8, text: "Pull your hand OUT of view" }, { at: 2.5, text: "Come back with a flat OPEN palm (no fist) over the box" }, { at: 5.5, text: "Drop your hand" }],
    seconds: 7, hands: 1, scene: whole, expect: { commands: [] },
  },
  {
    name: "13-two-hand-zoom", title: "Two-finger zoom", proves: "both index fingertips on the object, spread → zoom in past 1.5×, together → back out",
    steps: [{ at: 0, text: "BOTH hands: point both index fingers at the box, close together, hold still" }, { at: 1.5, text: "Slowly spread your two fingertips apart" }, { at: 4, text: "Bring them back together" }, { at: 6, text: "Drop both hands" }],
    seconds: 7, hands: 2, scene: whole, expect: { commands: ["zoom"], zoomAtLeast: 1.5 },
  },  {
    name: "14-wave", title: "Wave to spin", proves: "an open-palm swipe right → left spins it clockwise, left → right the other way",
    steps: [{ at: 0, text: "Open hand up, on the RIGHT side of the screen" }, { at: 1, text: "Swipe it quickly to the LEFT" }, { at: 3, text: "Now from the left, swipe quickly to the RIGHT" }, { at: 5, text: "Drop your hand" }],
    seconds: 6, hands: 1, scene: whole, expect: { commands: ["spin", "spin"] },
  },


];

export const clipByName = (name: string) => CLIPS.find((c) => c.name === name);
