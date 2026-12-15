// The frame loop shared by both pages: one detection per new camera frame, a live detections-per-second meter.
import type { HandLandmarker } from "@mediapipe/tasks-vision";
import type { HandIn } from "../processor/types";
import { HandTracker } from "./tracker";

export type Tick = { now: number; hands: HandIn[]; fps: number };

export function runLoop(video: HTMLVideoElement, lm: HandLandmarker, onTick: (t: Tick) => void): () => void {
  const tracker = new HandTracker();
  let stop = false, lastVideoTime = -1, lastTs = 0;
  const stamps: number[] = [];
  const frame = () => {
    if (stop) return;
    if (!document.hidden && video.readyState >= 2 && video.currentTime !== lastVideoTime) {   // only NEW camera frames
      lastVideoTime = video.currentTime;
      const now = Math.max(performance.now(), lastTs + 1); lastTs = now;                      // MediaPipe needs rising timestamps
      const hands = tracker.update(lm.detectForVideo(video, now));
      stamps.push(now); while (stamps.length && stamps[0] < now - 1000) stamps.shift();
      onTick({ now, hands, fps: stamps.length });
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  return () => { stop = true; };
}
