// Replays a recorded clip through a processor, the way the page will: it feeds `over` from the cursor the processor
// returned on the previous frame, then runs the commands through a stand-in for the scene (whole/apart, the 900 ms
// put-together animation) so impossible or mid-animation commands are dropped, exactly like the real router.

import type { Command, FrameIn, GestureProcessor, HandIn } from "../processor/types";
import type { Box, ClipSpec, SceneState } from "../clips/script";

export const CLIP_FORMAT = "gesture-breakdown.clip.v1";
/** The renderer's together animation (artifact-renderer formats/breakdown/src/scene.js, MS = 900). */
export const ANIMATION_MS = 900;

export type RecordedFrame = { t: number; hands: HandIn[] };
export type ClipFile = {
  format: typeof CLIP_FORMAT;
  name: string;
  recordedAt: string;
  userAgent?: string;
  video?: { width: number; height: number };
  frames: RecordedFrame[];
};

export type Replay = {
  /** Every command the processor emitted, with its time. */
  raw: { t: number; cmd: Command }[];
  /** What the scene accepted, with consecutive zooms merged. Compared against the clip's expect.commands. */
  sequence: string[];
  zoomMax: number;
  /** Commands the scene refused, with why (useful when a test fails). */
  dropped: { t: number; type: string; why: string }[];
};

const inside = (b: Box, p: { x: number; y: number }) => p.x >= b.x0 && p.x <= b.x1 && p.y >= b.y0 && p.y <= b.y1;

export function replay(processor: GestureProcessor, spec: ClipSpec, clip: ClipFile): Replay {
  let state: SceneState = spec.scene.state, busyUntil = -Infinity, zoomMax = 1;
  const cursors = new Map<number, { x: number; y: number }>();
  const out: Replay = { raw: [], sequence: [], zoomMax: 1, dropped: [] };
  for (const f of clip.frames) {
    const over: Record<number, string | null> = {};
    for (const h of f.hands) {
      const c = cursors.get(h.id);
      const hit = c ? spec.scene.boxes.find((b) => inside(b, c)) : undefined;
      over[h.id] = hit ? hit.id : null;
    }
    const frame: FrameIn = { t: f.t, hands: f.hands, over };
    const res = processor.step(frame);
    cursors.clear();
    for (const h of res.hands) cursors.set(h.id, h.cursor);
    for (const cmd of res.commands) {
      out.raw.push({ t: f.t, cmd });
      const drop = (why: string) => out.dropped.push({ t: f.t, type: cmd.type, why });
      if (cmd.type === "disassemble" || cmd.type === "reassemble") {
        if (f.t < busyUntil) { drop("object still animating"); continue; }
        if (cmd.type === "disassemble" && state !== "whole") { drop("already apart"); continue; }
        if (cmd.type === "reassemble" && state !== "apart") { drop("already whole"); continue; }
        state = cmd.type === "disassemble" ? "apart" : "whole";
        busyUntil = f.t + ANIMATION_MS;
      }
      if (cmd.type === "rotate") continue;   // turning is continuous, like zoom; no clip checks it yet
      if (cmd.type === "zoom") {
        zoomMax = Math.max(zoomMax, cmd.factor);
        if (out.sequence[out.sequence.length - 1] === "zoom") continue;
      }
      out.sequence.push(cmd.type);
    }
  }
  out.zoomMax = zoomMax;
  return out;
}

/** Empty list = pass. Otherwise plain-English reasons. */
export function check(spec: ClipSpec, r: Replay): string[] {
  const why: string[] = [];
  const want = spec.expect.commands.join(", ") || "nothing";
  const got = r.sequence.join(", ") || "nothing";
  if (want !== got) why.push(`expected [${want}] but the scene got [${got}]`);
  if (spec.expect.zoomAtLeast && r.zoomMax < spec.expect.zoomAtLeast)
    why.push(`zoom only reached ${r.zoomMax.toFixed(2)}×, needs ≥ ${spec.expect.zoomAtLeast}×`);
  for (const { cmd } of r.raw) if (cmd.type === "zoom" && (cmd.factor < 1 || cmd.factor > 3)) {
    why.push(`zoom factor ${cmd.factor.toFixed(2)} is outside 1..3`); break;
  }
  return why;
}

export function validateClip(c: unknown): c is ClipFile {
  const x = c as ClipFile;
  return !!x && x.format === CLIP_FORMAT && typeof x.name === "string" && Array.isArray(x.frames) &&
    x.frames.every((f) => typeof f.t === "number" && Array.isArray(f.hands) &&
      f.hands.every((h) => (h.id === 0 || h.id === 1) && Array.isArray(h.landmarks) && h.landmarks.length === 21));
}
