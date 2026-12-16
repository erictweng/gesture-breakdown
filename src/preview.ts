// Preview page (M0): mirrored camera, skeletons, detection fps, and whatever gesture your processor reports.
import { createLandmarker, openCamera, CAMERA_MESSAGE, type CameraError } from "./vision/landmarker";
import { runLoop } from "./vision/loop";
import { drawFrame } from "./vision/draw";
import { createProcessor } from "./processor";
import { TIMING } from "./processor/types";

const $ = (id: string) => document.getElementById(id)!;
const video = $("video") as HTMLVideoElement, canvas = $("view") as HTMLCanvasElement, ctx = canvas.getContext("2d")!;
const gb = ((window as any).__gb = { state: "loading", fps: 0, hands: 0, maxHands: 0, frames: 0, delegate: "", error: "" });
const status = (s: string) => { $("status").textContent = s; };

async function main() {
  status("Loading hand model…");
  const { lm, delegate } = await createLandmarker();
  gb.delegate = delegate;
  status("Waiting for the camera…");
  try { await openCamera(video); }
  catch (e) { const kind = (e as { kind?: CameraError }).kind ?? "other"; gb.state = "camera-" + kind; gb.error = kind; status(CAMERA_MESSAGE[kind]); $("status").classList.add("bad"); return; }
  canvas.width = video.videoWidth; canvas.height = video.videoHeight;
  gb.state = "tracking"; status("");
  const proc = createProcessor(), t0 = performance.now();
  let lastSeen = -Infinity, sawHand = false;
  runLoop(video, lm, ({ now, hands, fps }) => {
    const out = proc.step({ t: now - t0, hands, over: Object.fromEntries(hands.map((h) => [h.id, null])) });
    drawFrame(ctx, video, hands, {
      cursors: new Map(out.hands.map((h) => [h.id, h.cursor])),
      labels: new Map(out.hands.map((h) => [h.id, h.gesture])),
    });
    if (hands.length) { lastSeen = now; sawHand = true; }
    gb.fps = fps; gb.hands = hands.length; gb.maxHands = Math.max(gb.maxHands, hands.length); gb.frames++;
    $("fps").textContent = `${fps} fps · ${delegate}`;
    $("count").textContent = `${hands.length} hand${hands.length === 1 ? "" : "s"}`;
    $("lost").hidden = !(sawHand && now - lastSeen > TIMING.lostFreeze);
    $("fps").classList.toggle("bad", fps > 0 && fps < 24);
  });
}
main().catch((e) => { gb.state = "error"; gb.error = String(e); status(`Something broke: ${e}`); $("status").classList.add("bad"); });
