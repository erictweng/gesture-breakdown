// ┌──────────────────────────────────────────────────────────────────────────────────────────────┐
// │  ERIC'S FILE (M2). Everything the harness and the page call goes through createProcessor().  │
// │  Run `npm test` to see which recorded clips pass. Done = all green.                          │
// └──────────────────────────────────────────────────────────────────────────────────────────────┘
//
// This is the M0 placeholder: it classifies nothing and fires nothing, so the "nothing should happen" clips pass and
// every clip that expects a command fails. That failing list is your M2 to-do list.
//
// Ideas to start from (not rules): ai-monitor-mount/software/vision/GESTURE_VOCAB.md, normalise distances by a
// hand_scale (wrist → middle_mcp), and treat each hand as a small state machine with timestamps.

import type { FrameIn, GestureProcessor, HandOut, StepOut } from "./types";
import { LANDMARK } from "./types";

export function createProcessor(): GestureProcessor {
  return {
    step(frame: FrameIn): StepOut {
      const hands: HandOut[] = frame.hands.map((h) => ({
        id: h.id,
        gesture: "none",
        cursor: { x: h.landmarks[LANDMARK.index_tip].x, y: h.landmarks[LANDMARK.index_tip].y },
      }));
      return { hands, active: null, commands: [] };
    },
  };
}
