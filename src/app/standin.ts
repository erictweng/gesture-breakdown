// M1 STAND-IN, not the real processor. It exists so the page can be driven before M2: every hand is treated as
// pointing, and a 0.3 s dwell selects. No shape classification, no fist/palm/pinch, no arbitration, no hand-lost
// handling. M3 swaps this for src/processor (Eric's). Don't build on it.
import type { FrameIn, GestureProcessor, StepOut } from "../processor/types";
import { LANDMARK, TIMING } from "../processor/types";

export function createStandIn(): GestureProcessor {
  let target: string | null = null, since = 0, selected: string | null = null;
  return {
    step(f: FrameIn): StepOut {
      const hands = f.hands.map((h) => ({ id: h.id, gesture: "point" as const,
        cursor: { x: h.landmarks[LANDMARK.index_tip].x, y: h.landmarks[LANDMARK.index_tip].y } }));
      const commands: StepOut["commands"] = [];
      const first = f.hands[0];
      const over = first ? f.over[first.id] ?? null : null;
      if (over !== target) { target = over; since = f.t; }
      if (f.t - since >= TIMING.dwell && target !== selected) {
        selected = target;
        commands.push(target ? { type: "select", target } : { type: "clear" });
      }
      return { hands, active: first ? first.id : null, commands };
    },
  };
}
