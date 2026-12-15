// Turns MediaPipe's per-frame output into the processor's HandIn[]:
//   1. mirror x (so moving your hand right moves it right on screen, like a mirror)
//   2. drop weak hands (score < 0.5 → treated as lost, SPEC edge cases)
//   3. give each hand a STABLE id 0/1. MediaPipe's list order can swap between frames; we match each new hand to the
//      nearest wrist from the last frame. A brand-new hand takes the free id.
import type { HandIn, Pt } from "../processor/types";
import type { HandLandmarkerResult } from "./landmarker";

export const MIN_SCORE = 0.5;
/** Past this wrist jump (in 0..1 screen units) between frames it's a different hand, not the same one moving. */
const MAX_JUMP = 0.25;

export class HandTracker {
  private last = new Map<0 | 1, Pt>();   // id → last wrist

  update(res: HandLandmarkerResult): HandIn[] {
    const raw = res.landmarks.map((lms, k) => {
      const cat = (res.handedness ?? [])[k]?.[0];
      const landmarks = lms.map((p) => ({ x: round(1 - p.x), y: round(p.y), z: round(p.z) }));
      // MediaPipe's label already names the person's own hand for a raw (unmirrored) webcam frame. Checked on Eric's
      // M0 clips: his right hand (right side of the mirrored view) comes back "Right". Don't flip it.
      const handedness: "Left" | "Right" = cat?.categoryName === "Left" ? "Left" : "Right";
      return { landmarks, handedness, score: cat?.score ?? 0 };
    }).filter((h) => h.score >= MIN_SCORE);

    // greedy nearest-wrist matching (at most 2×2 pairs)
    const pairs: { i: number; id: 0 | 1; d: number }[] = [];
    raw.forEach((h, i) => this.last.forEach((w, id) => pairs.push({ i, id, d: dist(h.landmarks[0], w) })));
    pairs.sort((a, b) => a.d - b.d);
    const idOf = new Map<number, 0 | 1>(), taken = new Set<0 | 1>();
    for (const p of pairs) if (p.d < MAX_JUMP && !idOf.has(p.i) && !taken.has(p.id)) { idOf.set(p.i, p.id); taken.add(p.id); }
    raw.forEach((_, i) => { if (!idOf.has(i)) { const free = ([0, 1] as const).find((id) => !taken.has(id)); if (free !== undefined) { idOf.set(i, free); taken.add(free); } } });

    const out: HandIn[] = [];
    raw.forEach((h, i) => { const id = idOf.get(i); if (id !== undefined) out.push({ id, ...h, score: round(h.score) }); });
    this.last = new Map(out.map((h) => [h.id, h.landmarks[0]]));
    return out.sort((a, b) => a.id - b.id);
  }
}

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const round = (v: number) => Math.round(v * 1e4) / 1e4;   // 4 decimals ≈ 0.1 px at 1280 wide; keeps clips small
