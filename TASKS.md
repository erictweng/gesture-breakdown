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
- [ ] Decide the "spent shape" rule (clip 07 gap) — **Eric**
- [ ] Merge PR #1 — **Eric**

## M1: cursor + select + start whole (agent)
- [ ] Cursor mapping + One Euro smoothing, dwell ring
- [ ] Load the renderer breakdown scene (decide: git dep vs vendored build)
- [ ] Renderer: opt-in "start whole" option (artifact-renderer PR)
- [ ] 0.3 s point → highlight + name (placeholder point-only processor)
- [ ] `docs/M1.md`

## M2: gesture processor (Eric)
- [ ] `src/processor/index.ts`: classify point / fist / open_palm / pinch
- [ ] State machine: dwell, shape change window, cooldown, zoom reset off-object, two-hand arbitration, hand lost
- [ ] `npm test` all green

## M3–M5: see SPEC.md (agent)
