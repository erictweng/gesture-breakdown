// Camera space → screen → renderer stage.
//
// M3.5 (Eric, 2026-12-16): the app is the camera itself. The mirrored webcam fills the window ("cover", so it may be
// cropped at the sides), and the object floats on top of it. Your fingertip IS the cursor, 1:1 with where it is in
// the video, so you reach out and touch the object in the air. All three spaces below are plain rectangles:
//   camera  0..1 (mirrored x already matches screen x)
//   screen  px of the window
//   stage   0..1 of the renderer page (1440×960), drawn centred on the screen
export type Rect = { x: number; y: number; w: number; h: number };
export type P = { x: number; y: number };

/** Where a vw×vh video lands when it covers a W×H window (object-fit: cover). Can stick out past the edges. */
export function coverRect(vw: number, vh: number, W: number, H: number): Rect {
  const s = Math.max(W / vw, H / vh), w = vw * s, h = vh * s;
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}

/** The renderer page's box on screen: `height` of the window tall (3:2), centred, nudged down by `dy` of the window. */
export const OVERLAY = { height: 1, dy: 0 } as const;
export function stageRect(W: number, H: number, o: { height: number; dy: number } = OVERLAY): Rect {
  const h = H * o.height, w = h * 1.5;
  return { x: (W - w) / 2, y: (H - h) / 2 + o.dy * H, w, h };
}

export const cameraToScreen = (p: P, video: Rect): P => ({ x: video.x + p.x * video.w, y: video.y + p.y * video.h });
export const screenToFraction = (p: P, r: Rect): P => ({ x: (p.x - r.x) / r.w, y: (p.y - r.y) / r.h });
export const inside01 = (p: P) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;

// ---- M1–M3 mapping (the page version), kept for its tests and for reference ----
// The reachable box of the camera mapped onto the whole stage, so the hand never had to reach the frame's edges.
export const REACH = { x0: 0.15, x1: 0.85, y0: 0.08, y1: 0.72 } as const;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
export function cameraToStage(p: { x: number; y: number }, r: { x0: number; x1: number; y0: number; y1: number } = REACH) {
  return { x: clamp01((p.x - r.x0) / (r.x1 - r.x0)), y: clamp01((p.y - r.y0) / (r.y1 - r.y0)) };
}

/** SPEC (Eric, 1a): a cursor is drawn only for point and pinch. Fist/palm act at the palm centre, hidden. */
export const cursorVisible = (g: string) => g === "point" || g === "pinch" || g === "victory" || g === "pinky";
/** Shapes that touch the object anywhere in its footprint (not one exact part). */
export const footprintShape = (g: string | undefined) => g === "fist" || g === "open_palm" || g === "victory" || g === "pinky";
