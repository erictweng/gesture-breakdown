// Copies MediaPipe's WASM runtime and the hand model into public/mediapipe/ so the page serves them itself
// (no CDN at runtime). Runs on `npm install`. The model comes from Google's official model bucket.
import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";

const out = "public/mediapipe";
const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
mkdirSync(out, { recursive: true });
cpSync("node_modules/@mediapipe/tasks-vision/wasm", `${out}/wasm`, { recursive: true });

const model = `${out}/hand_landmarker.task`;
if (!existsSync(model)) {
  const r = await fetch(MODEL_URL);
  if (!r.ok) { console.error(`model download failed: ${r.status} ${MODEL_URL}`); process.exit(1); }
  writeFileSync(model, Buffer.from(await r.arrayBuffer()));
}
console.log("mediapipe assets ready in", out);
