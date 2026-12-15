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
  /** What Eric does, in order. Shown on screen while recording. */
  steps: string[];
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
    steps: ["Right hand: point your index finger at the box and hold still for a full second.",
      "Move the pointing finger off the box into empty space and hold for a second.", "Drop your hand out of view."],
    seconds: 6, hands: 1, scene: whole, expect: { commands: ["select", "clear"] },
  },
  {
    name: "02-point-pass", title: "Point sweeps past", proves: "a cursor passing over the object without stopping selects nothing",
    steps: ["Point and sweep your finger quickly across the box, side to side, without stopping.", "Do it twice, then drop your hand."],
    seconds: 6, hands: 1, scene: whole, expect: { commands: [] },
  },
  {
    name: "03-left-select", title: "Left hand selects", proves: "either hand can point and select",
    steps: ["LEFT hand: point at the box and hold still for a full second.",
      "Move it off into empty space and hold for a second.", "Drop your hand."],
    seconds: 6, hands: 1, scene: whole, expect: { commands: ["select", "clear"] },
  },
  {
    name: "04-disassemble", title: "Fist → palm", proves: "fist held on the whole object, then a quick open, takes it apart",
    steps: ["Make a fist over the box and hold it for 1 second.", "Snap your hand open, palm facing the camera.", "Drop your hand out of view."],
    seconds: 6, hands: 1, scene: whole, expect: { commands: ["disassemble"] },
  },
  {
    name: "05-slow-open", title: "Fist opens slowly", proves: "a change slower than 0.6 s fires nothing",
    steps: ["Make a fist over the box and hold it for 1 second.", "Open your hand VERY slowly, over 2–3 seconds.", "Drop your hand."],
    seconds: 8, hands: 1, scene: whole, expect: { commands: [] },
  },
  {
    name: "06-reassemble", title: "Palm → fist", proves: "open palm held on the apart object, then a quick close, puts it back together",
    steps: ["Hold an open palm over the box for 1 second.", "Close it into a fist.", "Drop your hand out of view."],
    seconds: 6, hands: 1, scene: apart, expect: { commands: ["reassemble"] },
  },
  {
    name: "07-reassemble-relax", title: "Reassemble, then relax", proves: "CONFLICT: opening your hand right after reassembling does not explode it again",
    steps: ["Hold an open palm over the box for 1 second.", "Close it into a fist.",
      "Straight away, relax and open your hand again (like you naturally would) and keep it on the box for 2 seconds."],
    seconds: 7, hands: 1, scene: apart, expect: { commands: ["reassemble"] },
  },
  {
    name: "08-explode-rest", title: "Explode, then rest", proves: "CONFLICT: a palm left on the object after exploding does not reset the zoom",
    steps: ["Make a fist over the box and hold it for 1 second.", "Open it to a palm.", "Leave the open palm on the box for 3 seconds."],
    seconds: 7, hands: 1, scene: whole, expect: { commands: ["disassemble"] },
  },
  {
    name: "09-zoom", title: "Pinch to zoom", proves: "pinch on the object, spread → zoom in past 1.5×",
    steps: ["Pinch thumb and index together over the box.", "Slowly spread them wide apart.",
      "Bring them back together about halfway.", "Drop your hand."],
    seconds: 8, hands: 1, scene: whole, expect: { commands: ["zoom"], zoomAtLeast: 1.5 },
  },
  {
    name: "10-zoom-reset", title: "Palm off the object", proves: "an open palm held 1 s off the object resets the zoom",
    steps: ["Hold an open palm in empty space BESIDE the box (not on it) for 2 seconds.", "Drop your hand."],
    seconds: 6, hands: 1, scene: whole, expect: { commands: ["zoomReset"] },
  },
  {
    name: "11-two-hands", title: "Two hands at once", proves: "ARBITRATION: the hand that started first stays in control",
    steps: ["Right hand: pinch over the box and slowly spread, then keep holding the pinch.",
      "While the right hand holds, LEFT hand: make a fist over the box, hold 1 s, then open it.", "Drop both hands."],
    seconds: 9, hands: 2, scene: whole, expect: { commands: ["zoom"] },
  },
  {
    name: "12-hand-lost", title: "Hand leaves mid-gesture", proves: "a hand gone over 0.5 s cancels its half-done gesture",
    steps: ["Make a fist over the box for half a second.", "Pull your hand out of view for a full second.",
      "Come back with an OPEN palm over the box.", "Drop your hand."],
    seconds: 7, hands: 1, scene: whole, expect: { commands: [] },
  },
];

export const clipByName = (name: string) => CLIPS.find((c) => c.name === name);
