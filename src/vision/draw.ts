// Draws the mirrored camera frame, each hand's skeleton (colour per id) and optional boxes onto a canvas.
import { HandLandmarker } from "@mediapipe/tasks-vision";
import type { HandIn } from "../processor/types";
import type { Box } from "../clips/script";

export const HAND_COLOURS = ["#ffcf33", "#4fd1ff"] as const;

export function drawFrame(ctx: CanvasRenderingContext2D, video: HTMLVideoElement | null, hands: HandIn[], opts: {
  boxes?: Box[]; cursors?: Map<number, { x: number; y: number }>; labels?: Map<number, string>;
  /** the AR view: a lighter tint, a faint skeleton, no text (defaults: the preview/recorder look) */
  tint?: number; skeleton?: "full" | "faint" | "none";
} = {}) {
  const sk = opts.skeleton ?? "full";
  const { width: W, height: H } = ctx.canvas;
  if (video) { ctx.save(); ctx.translate(W, 0); ctx.scale(-1, 1); ctx.drawImage(video, 0, 0, W, H); ctx.restore(); }   // mirror
  else { ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H); }   // replaying a recorded clip: no video, dots only
  ctx.fillStyle = `rgba(0,0,0,${opts.tint ?? 0.25})`; ctx.fillRect(0, 0, W, H);
  for (const b of opts.boxes ?? []) {
    ctx.strokeStyle = "rgba(255,255,255,0.85)"; ctx.setLineDash([10, 8]); ctx.lineWidth = 3;
    ctx.strokeRect(b.x0 * W, b.y0 * H, (b.x1 - b.x0) * W, (b.y1 - b.y0) * H); ctx.setLineDash([]);
    ctx.fillStyle = "rgba(255,255,255,0.85)"; ctx.font = "600 18px system-ui"; ctx.fillText("object", b.x0 * W + 8, b.y0 * H + 24);
  }
  for (const h of sk === "none" ? [] : hands) {
    const c = HAND_COLOURS[h.id];
    ctx.globalAlpha = sk === "faint" ? 0.35 : 1;
    ctx.strokeStyle = c; ctx.lineWidth = sk === "faint" ? 2 : 4;
    for (const { start, end } of HandLandmarker.HAND_CONNECTIONS) {
      const a = h.landmarks[start], b = h.landmarks[end];
      ctx.beginPath(); ctx.moveTo(a.x * W, a.y * H); ctx.lineTo(b.x * W, b.y * H); ctx.stroke();
    }
    ctx.fillStyle = "#fff";
    for (const p of h.landmarks) { ctx.beginPath(); ctx.arc(p.x * W, p.y * H, sk === "faint" ? 2 : 4, 0, Math.PI * 2); ctx.fill(); }
    ctx.globalAlpha = 1;
    if (sk === "faint") continue;
    const w = h.landmarks[0], label = opts.labels?.get(h.id);
    ctx.fillStyle = c; ctx.font = "700 18px system-ui";
    ctx.fillText(`hand ${h.id} · ${h.handedness} · ${Math.round(h.score * 100)}%${label ? ` · ${label}` : ""}`, w.x * W - 60, w.y * H + 34);
  }
  for (const [id, p] of opts.cursors ?? []) {
    ctx.strokeStyle = HAND_COLOURS[id as 0 | 1]; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(p.x * W, p.y * H, 16, 0, Math.PI * 2); ctx.stroke();
  }
}
