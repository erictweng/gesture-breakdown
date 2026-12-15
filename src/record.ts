// Clip recorder (M0). Pick a clip, press Record (or Space), follow the steps on screen; it saves itself into
// test/clips/<name>.json on the Mac mini through the dev server. Only landmarks are saved, never video.
import { createLandmarker, openCamera, CAMERA_MESSAGE, type CameraError } from "./vision/landmarker";
import { runLoop } from "./vision/loop";
import { drawFrame } from "./vision/draw";
import { CLIPS, type ClipSpec } from "./clips/script";
import { CLIP_FORMAT, type ClipFile, type RecordedFrame } from "./harness/replay";

const $ = (id: string) => document.getElementById(id)!;
const video = $("video") as HTMLVideoElement, canvas = $("view") as HTMLCanvasElement, ctx = canvas.getContext("2d")!;
const params = new URLSearchParams(location.search);
const gb = ((window as any).__gb = { state: "loading", saved: [] as string[], lastError: "", frames: 0 });

let current: ClipSpec = CLIPS[0];
let recorded = new Set<string>();
let phase: { kind: "idle" } | { kind: "countdown"; until: number } | { kind: "recording"; start: number; until: number; frames: RecordedFrame[] } = { kind: "idle" };

async function refreshList() {
  try { recorded = new Set(((await (await fetch("/api/clips")).json()) as { names: string[] }).names); } catch { /* list just shows no ticks */ }
  const ul = $("clips"); ul.innerHTML = "";
  CLIPS.forEach((c, i) => {
    const li = document.createElement("li");
    li.className = (c === current ? "on " : "") + (recorded.has(c.name) ? "done" : "");
    li.innerHTML = `<span class="tick">${recorded.has(c.name) ? "✓" : i + 1}</span><span>${c.title}${c.hands === 2 ? " <em>2 hands</em>" : ""}</span>`;
    li.onclick = () => { if (phase.kind === "idle") { current = c; showClip(); refreshList(); } };
    ul.append(li);
  });
  $("progress").textContent = `${CLIPS.filter((c) => recorded.has(c.name)).length} / ${CLIPS.length} recorded`;
}

function showClip() {
  $("title").textContent = current.title;
  $("proves").textContent = current.proves;
  $("scene").textContent = current.scene.state === "whole" ? "Pretend the box is the WHOLE object." : "Pretend the box is the object, already TAKEN APART.";
  const ol = $("steps"); ol.innerHTML = "";
  for (const s of current.steps) { const li = document.createElement("li"); li.textContent = `${s.at.toFixed(1)} s · ${s.text}`; ol.append(li); }
  $("record").textContent = recorded.has(current.name) ? "Retake (Space)" : "Record (Space)";
}

function start(seconds = current.seconds) {
  if (phase.kind !== "idle") return;
  const now = performance.now();
  phase = { kind: "countdown", until: now + (params.has("auto") ? 300 : 3000) };
  (phase as any).seconds = seconds;
}

async function save(frames: RecordedFrame[]) {
  const clip: ClipFile = { format: CLIP_FORMAT, name: current.name, recordedAt: new Date().toISOString(), userAgent: navigator.userAgent,
    video: { width: video.videoWidth, height: video.videoHeight }, frames };
  const handFrames = frames.filter((f) => f.hands.length).length;
  if (handFrames < frames.length * 0.3 && current.name !== "12-hand-lost") {
    $("banner").textContent = `Only ${handFrames} of ${frames.length} frames saw a hand — not saved. Move into the light and retake.`;
    return;
  }
  const r = await fetch(`/api/clips/${current.name}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(clip) });
  if (!r.ok) { gb.lastError = await r.text(); $("banner").textContent = `Save failed: ${gb.lastError}`; return; }
  gb.saved.push(current.name);
  $("banner").textContent = `Saved ${current.name} (${frames.length} frames, ${handFrames} with a hand).`;
  await refreshList();
  const next = CLIPS.find((c) => !recorded.has(c.name));
  if (next) { current = next; showClip(); refreshList(); }
}

async function main() {
  showClip(); await refreshList();
  const { lm } = await createLandmarker();
  try { await openCamera(video); }
  catch (e) { const kind = (e as { kind?: CameraError }).kind ?? "other"; gb.state = "camera-" + kind; $("banner").textContent = CAMERA_MESSAGE[kind]; return; }
  canvas.width = video.videoWidth; canvas.height = video.videoHeight;
  gb.state = "ready";
  $("record").onclick = () => start();
  addEventListener("keydown", (e) => { if (e.code === "Space") { e.preventDefault(); start(); } });
  const auto = params.get("auto");
  if (auto) { const c = CLIPS.find((x) => x.name === auto); if (c) { current = c; showClip(); start(Number(params.get("seconds") ?? 2)); } }

  runLoop(video, lm, ({ now, hands }) => {
    drawFrame(ctx, video, hands, { boxes: current.scene.boxes });
    const big = $("big");
    if (phase.kind === "countdown") {
      const left = Math.ceil((phase.until - now) / 1000);
      big.textContent = left > 0 ? String(left) : "GO"; big.hidden = false;
      $("now").textContent = `First: ${current.steps[0].text}`; $("now").hidden = false;
      if (now >= phase.until) { const secs = (phase as any).seconds as number; phase = { kind: "recording", start: now, until: now + secs * 1000, frames: [] }; gb.state = "recording"; }
    } else if (phase.kind === "recording") {
      phase.frames.push({ t: Math.round((now - phase.start) * 10) / 10, hands }); gb.frames = phase.frames.length;
      big.textContent = "● REC"; big.hidden = false;
      const el = (now - phase.start) / 1000;
      const k = current.steps.reduce((acc, s, i) => (s.at <= el ? i : acc), 0);
      $("now").textContent = current.steps[k].text; $("now").hidden = false;
      [...$("steps").children].forEach((li, i) => li.classList.toggle("cur", i === k));
      $("bar").style.width = `${Math.min(100, ((now - phase.start) / (phase.until - phase.start)) * 100)}%`;
      if (now >= phase.until) { const frames = phase.frames; phase = { kind: "idle" }; gb.state = "saving"; big.hidden = true; $("now").hidden = true;
        [...$("steps").children].forEach((li) => li.classList.remove("cur")); $("bar").style.width = "0";
        save(frames).finally(() => { gb.state = "ready"; }); }
    } else big.hidden = true;
  });
}
main().catch((e) => { gb.state = "error"; gb.lastError = String(e); $("banner").textContent = `Something broke: ${e}`; });
