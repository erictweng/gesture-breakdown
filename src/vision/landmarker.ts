// Camera + MediaPipe Hand Landmarker, running in the page. Everything is served from our own origin
// (public/mediapipe/*, copied by scripts/assets.mjs), so nothing is fetched from a CDN at runtime.
import { FilesetResolver, HandLandmarker, type HandLandmarkerResult } from "@mediapipe/tasks-vision";

export async function createLandmarker(): Promise<{ lm: HandLandmarker; delegate: "GPU" | "CPU" }> {
  const files = await FilesetResolver.forVisionTasks(`${import.meta.env.BASE_URL}mediapipe/wasm`);
  const make = (delegate: "GPU" | "CPU") => HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: `${import.meta.env.BASE_URL}mediapipe/hand_landmarker.task`, delegate },
    runningMode: "VIDEO",
    numHands: 2,                       // SPEC: two hands, either can act
    minHandDetectionConfidence: 0.5,
    minHandPresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
  try { return { lm: await make("GPU"), delegate: "GPU" }; }
  catch { return { lm: await make("CPU"), delegate: "CPU" }; }   // no WebGL2 (some headless/VMs): slower but works
}

export type CameraError = "denied" | "missing" | "busy" | "insecure" | "other";

export async function openCamera(video: HTMLVideoElement): Promise<MediaStream> {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw cameraError("insecure");
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" }, audio: false });
    video.srcObject = stream; video.muted = true; video.playsInline = true;
    await video.play();
    return stream;
  } catch (e) {
    const n = (e as DOMException).name;
    throw cameraError(n === "NotAllowedError" ? "denied" : n === "NotFoundError" || n === "OverconstrainedError" ? "missing" : n === "NotReadableError" ? "busy" : "other");
  }
}
const cameraError = (kind: CameraError) => Object.assign(new Error(kind), { kind });

export const CAMERA_MESSAGE: Record<CameraError, string> = {
  denied: "Camera blocked. Allow it from the camera icon in the address bar, then reload.",
  missing: "No camera found. Plug one in, or use a laptop with a webcam.",
  busy: "The camera is in use by another app (Zoom, FaceTime…). Close it and reload.",
  insecure: "The camera needs HTTPS. Open the https:// link.",
  other: "The camera didn't start. Reload to try again.",
};

export type { HandLandmarkerResult };
