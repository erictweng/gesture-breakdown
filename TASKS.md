# Tasks

## M0: camera, hand model, recorder, contract
- [x] Repo, Vite + TS, MediaPipe assets served locally — agent
- [x] Preview page: mirrored camera, skeletons, stable hand ids, fps chip, hand-lost chip — agent
- [x] Processor contract `src/processor/types.ts` + placeholder processor — agent
- [x] Clip script (12 clips) + recorder page + `/api/clips` save endpoint — agent
- [x] Harness (`replay`, scene stand-in) + self-tests incl. deliberately broken runs — agent
- [x] Headless smoke with a fake webcam (`npm run smoke`) — agent
- [x] `docs/M0.md` walkthrough + 3 check questions — agent
- [x] Open the preview on the MacBook in Chrome, allow the camera, confirm ≥24 fps — **Eric**
- [x] Record all 12 clips on `/record.html` (first pass; 7 kept) — **Eric**
- [x] Retake 01, 07, 09, 11, 12 — **Eric**
- [ ] Answer the 3 check questions in `docs/M0.md` — **Eric**
- [x] Review + commit the 7 good clips — agent
- [x] Review + commit the 5 retakes — agent
- [x] Decide the "spent shape" rule (clip 07 gap): a — **Eric**
- [x] Merge PR #1 — **Eric**

## M1: cursor + select + start whole (agent)
- [x] Cursor mapping + One Euro smoothing, dwell ring
- [x] Load the renderer breakdown scene: pinned-commit build (`npm run objects`, `renderer.lock.json`)
- [x] Renderer: remote pointer messages + opt-in `?whole=1` (artifact-renderer PR) — agent
- [x] 0.3 s point → highlight + name (M1 stand-in processor), object picker, clip replay mode
- [x] Spent-shape rule into SPEC + `types.ts`
- [x] `docs/M1.md`
- [x] Merged renderer #16, re-pinned `renderer.lock.json` to main 8fdd093 — agent (Eric: "merge them")
- [ ] Try `/` live on the MacBook: point, hold, check reach + cursor feel — **Eric**
- [ ] Merge M1 PR — **Eric**

## M2: gesture processor (agent, at Eric's request: "just run it")
- [x] Cursor shows only for point/pinch, hold bar for fist/palm (SPEC, Eric 1a) — agent
- [x] `src/processor/index.ts`: per-finger shape classifier, debounce, per-hand state machine, arbiter — agent
- [x] `npm test` all green: 12 clips + 37 distortion tests + 3 deliberately changed clips — agent
- [x] App uses the real processor by default (`?proc=standin` for the M1 one); smoke: clips 04/06 explode/reassemble the real scene — agent
- [x] `docs/M2.md` walkthrough + 3 check questions — agent
- [x] Try it live on the MacBook — Eric ("looks pretty good")
- [ ] Answer the check questions in `docs/M2.md` — **Eric**

## M3: end-to-end wiring (agent, Eric: "merge them and go m3")
- [x] Merged renderer #16, #2, #3 in order; re-pinned the renderer — agent
- [x] Renderer zoom hook + `inside` footprint on pick (artifact-renderer PR, branch `m16-zoom`) — agent
- [x] Router: zoom / zoom reset, scene filter with refusal reasons, zoom chip — agent
- [x] Mouse fallback: camera denied / missing / busy / model failed / `?mouse=1`; click selects, wheel + buttons — agent
- [x] States: loading model, waiting for camera, cheat-sheet after 3 s without a hand, `low light` chip — agent
- [x] Smoke: all 12 clips through the real app + renderer end in the expected scene state; fallback paths — agent
- [x] Merged renderer #17, re-pinned to main 94158f1 — agent (Eric: "commit push and merge")
- [ ] Full loop live on the MacBook — **Eric**

## M3.5: AR view (agent, Eric 2026-12-16)
- [x] Renderer `?overlay=1` see-through mode (artifact-renderer branch `m17-overlay`) — agent
- [x] Camera full-window, object on top, fingertip = cursor 1:1 (`coverRect` / `stageRect` mapping + tests) — agent
- [x] Clips wait for the 3D page before replaying (fixes the clip-06 smoke flake) — agent
- [x] Two-finger zoom (spread/together) + twist; anchor = selected part; one-hand pinch retired — agent (Eric's call)
- [x] Renderer: zooming into a part disintegrates the others (dust), tied to the zoom — agent
- [x] Clip replay feeds every due frame (was: only the latest; flaky on a slow machine) — agent
- [x] Retire twist-turn; wave flick-spin; ✌️ drag; pinky fine turn (yaw/pitch/roll); reset re-centres — agent (Eric's call)
- [x] Renderer: tilt / spin / resetPose messages (camera orbit + roll) — agent
- [ ] Record clips for wave, ✌️ drag, pinky turn on the MacBook — **Eric** (optional; synthetic tests cover them meanwhile)
- [ ] Record clip 13 (two-finger zoom) on the MacBook — **Eric** (optional; synthetic tests cover it meanwhile)
- [ ] Merge the renderer PR, re-pin — **Eric** merges, agent re-pins
- [ ] Try it live: reach out and touch the object — **Eric**

## M4–M5: see SPEC.md (agent)
- [x] Smoke flake (clip 06 sometimes no reassemble): a replayed clip started before the 3D page was ready; clips now wait for it — agent
