// Camera space → stage space. Your hand can't comfortably reach the very edges of the camera frame, and a pointing
// fingertip sits high in the frame (the hand is below it), so the reachable box of the camera maps onto the whole
// stage. Both spaces are 0..1, mirrored camera x already matches screen x.
export const REACH = { x0: 0.15, x1: 0.85, y0: 0.08, y1: 0.72 } as const;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
export function cameraToStage(p: { x: number; y: number }, r: { x0: number; x1: number; y0: number; y1: number } = REACH) {
  return { x: clamp01((p.x - r.x0) / (r.x1 - r.x0)), y: clamp01((p.y - r.y0) / (r.y1 - r.y0)) };
}

/** SPEC (Eric, 1a): a cursor is drawn only for point and pinch. Fist/palm act at the palm centre, hidden. */
export const cursorVisible = (g: string) => g === "point" || g === "pinch";
