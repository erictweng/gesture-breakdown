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
  const r = await fetch(`/test/clips/${encodeURIComponent(name)}.json`);
  if (!r.ok) throw new Error(`no clip "${name}" (${r.status})`);
  const clip = (await r.json()) as ClipFile;
  return {
    kind: "clip", video: null, width: clip.video?.width ?? 1280, height: clip.video?.height ?? 720,
    start(on) {
      let t0 = performance.now(), i = 0;
      const stamps: number[] = [];
      const frame = () => {
        const now = performance.now(), el = now - t0;
        let latest: ClipFile["frames"][number] | null = null;
        while (i < clip.frames.length && clip.frames[i].t <= el) latest = clip.frames[i++];
        if (latest) { stamps.push(now); while (stamps[0] < now - 1000) stamps.shift(); on({ now, hands: latest.hands, fps: stamps.length }); }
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
