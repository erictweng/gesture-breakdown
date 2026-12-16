// The processor contract (SPEC.md → "Processor contract"). Frozen in M0: changing it means changing the recorded
// clips and the harness too, so do it in its own PR.
//
// Coordinates: MediaPipe's normalised image space (0..1 across and down), ALREADY MIRRORED by the tracker, so x grows
// to the user's right, like a mirror. z is MediaPipe's relative depth (smaller = closer to the camera); it is noisy.

export type Pt = { x: number; y: number; z: number };

export type HandIn = {
  /** Stable per hand while it stays in view (the tracker matches hands frame to frame). 0 or 1. */
  id: 0 | 1;
  /** MediaPipe's guess, after mirroring. Not needed by any rule in v1. */
  handedness: "Left" | "Right";
  /** Hand presence score 0..1. Hands under 0.5 are dropped by the tracker before you see them. */
  score: number;
  /** The 21 MediaPipe landmarks, in the order listed in LANDMARK below. */
  landmarks: Pt[];
};

export type FrameIn = {
  /** Milliseconds since the clip (or page) started. Frames are not evenly spaced: use t, never a frame count. */
  t: number;
  /** 0, 1 or 2 hands. A hand missing from a frame is lost for that frame. */
  hands: HandIn[];
  /**
   * What sits under each hand's cursor, as of the previous frame's cursor you returned:
   * hand id → "object" (the whole thing), a part id when the object is apart, or null (empty space).
   */
  over: Record<number, string | null>;
  /** Optional: hand id → is its cursor inside the object's on-screen footprint (gaps between apart pieces count). */
  inside?: Record<number, boolean>;
  /** Optional: the zoom on screen now (1..3), when something other than this processor changed it. */
  zoom?: number;
  /** Optional: the object is spinning now (after a wave), so a palm held up can stop it. */
  spinning?: boolean;
  /** Optional: hand id → the exact part under its cursor (even for shapes that touch the footprint, like ✌️). */
  part?: Record<number, string | null>;
  /** Optional: what is selected now (a part id, "object", or null), so the zoom anchors on the app's selection. */
  selected?: string | null;
};

/** victory = index + middle out (✌️, drags the object); pinky = only the pinky out (fine turn). Added 2026-12-16. */
export type Gesture = "point" | "fist" | "open_palm" | "pinch" | "victory" | "pinky" | "none";

export type HandOut = {
  id: 0 | 1;
  gesture: Gesture;
  /** Where this hand's cursor is, same mirrored 0..1 space. Index tip for point/pinch, palm centre for fist/open_palm. */
  cursor: { x: number; y: number };
};

export type Command =
  | { type: "select"; target: string }
  | { type: "clear" }
  | { type: "disassemble" }
  | { type: "reassemble" }
  /** factor = the zoom to show, 1..3. A two-hand grab moves it from the zoom already on screen: spreading the two
   *  index fingertips zooms in, bringing them together zooms out (SPEC, Eric 2026-12-16). anchor = what was selected
   *  when the grab started (a part id), or "object". */
  | { type: "zoom"; factor: number; anchor: string }
  /** Mouse drag-to-turn only (the two-hand twist turn was retired, Eric 2026-12-16): yaw by `delta` radians. */
  | { type: "rotate"; delta: number }
  /** ✌️ drag: move the object by (dx, dy) in the same mirrored 0..1 camera space as the cursors. */
  | { type: "move"; dx: number; dy: number }
  /** A flicked open-palm wave: spin at `speed` rad/s, slowing to a stop. Positive = clockwise seen from above
   *  (its front moves left), which is what a right-to-left wave gives. */
  | { type: "spin"; speed: number }
  /** Brush to spin: a direct turn of the object about its middle, in radians, while an open hand sweeps across it.
   *  yaw > 0 = its front moves right (the hand moved right); pitch > 0 = its front moves down. */
  | { type: "brush"; yaw: number; pitch: number }
  /** The brushing hand left the object still moving: keep turning at these speeds (rad/s), slowing to a stop. */
  | { type: "fling"; yaw: number; pitch: number }
  /** An open palm held up while it spins: brake to a stop. */
  | { type: "stopSpin" }
  /** Pinky fine turn, radians added: yaw (> 0 front moves left), pitch (> 0 front tips down), roll (> 0 clockwise on screen). */
  | { type: "tilt"; yaw: number; pitch: number; roll: number }
  | { type: "zoomReset" };

export type StepOut = {
  hands: HandOut[];
  /** The hand currently in control (SPEC → two-hand arbitration), or null when nobody is mid-gesture. */
  active: 0 | 1 | null;
  /** Commands that fired on THIS frame. Usually empty. */
  commands: Command[];
  /** Both hands are holding the object (the two-finger zoom grab). */
  turning?: boolean;
  /** What a hold-grab is doing now: the two-finger zoom, a ✌️ drag, or a pinky fine turn. */
  mode?: "zoom" | "move" | "tilt" | null;
};

export interface GestureProcessor {
  step(frame: FrameIn): StepOut;
}

/** MediaPipe landmark indices (same names as ai-monitor-mount's GESTURE_VOCAB.md). */
export const LANDMARK = {
  wrist: 0,
  thumb_cmc: 1, thumb_mcp: 2, thumb_ip: 3, thumb_tip: 4,
  index_mcp: 5, index_pip: 6, index_dip: 7, index_tip: 8,
  middle_mcp: 9, middle_pip: 10, middle_dip: 11, middle_tip: 12,
  ring_mcp: 13, ring_pip: 14, ring_dip: 15, ring_tip: 16,
  pinky_mcp: 17, pinky_pip: 18, pinky_dip: 19, pinky_tip: 20,
} as const;

/** The timing rules you must honour (SPEC → "Timing & arbitration rules"). Milliseconds. */
export const TIMING = {
  dwell: 300,          // cursor over a target this long = contact
  shapeHold: 300,      // start shape (fist or palm) held over the target at least this long
  shapeChange: 600,    // ...then the change to the end shape must finish within this
  cooldown: 1000,      // after any command, no shape-change command for this long
  zoomResetHold: 1000, // open palm held this long, OFF the object
  lostFreeze: 500,     // hand missing under this: keep its state; over this: cancel its half-done gesture
} as const;

/**
 * SPENT SHAPE (SPEC, decided after clip 07): the shape that FINISHES a command can't START the next one.
 * After palm → fist (reassemble) that fist is spent: relaxing it open does nothing. The hand has to show some other
 * shape (or leave view) and make a fresh fist before a fist → palm can count. Same for the palm after fist → palm.
 * Applies to the two shape-change commands only; zoom reset is unaffected. Clip 07 is the test.
 */

export const ZOOM = { min: 1, max: 3 } as const;
