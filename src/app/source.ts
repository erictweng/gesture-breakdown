// Where hand frames come from: the live camera, or (for tests and demos) a recorded clip replayed in real time.
import type { HandIn } from "../processor/types";
import { createLandmarker, openCamera } from "../vision/landmarker";
import { runLoop } from "../vision/loop";
import type { ClipFile } from "../harness/replay";

export type Tick = { now: number; hands: HandIn[]; fps: number };
export type Source = { kind: "camera" | "clip"; video: HTMLVideoElement | null; width: number; height: number; start(onTick: (t: Tick) => void): void };

/** Throws an Error with `kind`: "model" (the hand model didn't load) or a CameraError. `phase` reports progress. */
export async function cameraSource(video: HTMLVideoElement, phase: (p: "model" | "camera") => void = () => {}): Promise<Source> {
  phase("model");
  let lm;
  try { ({ lm } = await createLandmarker()); }
  catch (e) { throw Object.assign(new Error(`hand model failed to load: ${(e as Error).message ?? e}`), { kind: "model" }); }
  phase("camera");
  await openCamera(video);
  return { kind: "camera", video, width: video.videoWidth, height: video.videoHeight, start: (on) => { runLoop(video, lm, on); } };
}

/** Replays test/clips/<name>.json at its recorded timing (dev server only). loop = start again when it ends. */
export async function clipSource(name: string, loop = false): Promise<Source> {
  // tests can hand in a made-up clip (window.__injectClip, set before the page loads) instead of a recorded one
  const injected = (window as any).__injectClip as ClipFile | undefined;
  let clip: ClipFile;
  if (injected && name === "injected") clip = injected;
  else {
    const r = await fetch(`/test/clips/${encodeURIComponent(name)}.json`);
    if (!r.ok) throw new Error(`no clip "${name}" (${r.status})`);
    clip = (await r.json()) as ClipFile;
  }
  return {
    kind: "clip", video: null, width: clip.video?.width ?? 1280, height: clip.video?.height ?? 720,
    start(on) {
      let t0 = performance.now(), i = 0;
      const stamps: number[] = [];
      const frame = () => {
        const now = performance.now(), el = now - t0;
        // every frame that is due goes through, in order: when the page is slow (a busy test machine), skipping to the
        // latest frame made timed gestures flaky (clip 06's 0.6 s change was sometimes seen in only 2–3 frames)
        const due: ClipFile["frames"] = [];
        while (i < clip.frames.length && clip.frames[i].t <= el) due.push(clip.frames[i++]);
        if (due.length) { stamps.push(now); while (stamps[0] < now - 1000) stamps.shift(); }
        for (const f of due) on({ now: t0 + f.t, hands: f.hands, fps: stamps.length });
        if (i >= clip.frames.length) {
          if (!loop) { on({ now, hands: [], fps: 0 }); (window as any).__gb.clipDone = true; return; }
          t0 = now + 800; i = 0;      // a short pause with no hands, then again
        }
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    },
  };
}
