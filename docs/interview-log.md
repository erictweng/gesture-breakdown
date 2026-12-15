# Gesture Breakdown — Spec draft (working name)

Branched 2026-12-15 from AI Monitor Mount (thread `1581116851587645613`). Interview thread `1582515182951997482`.
Marks: **Eric** = his answer, **[agent]** = my call.

## Eric's pitch (his words, 2026-12-15)
> create landmarks on hands using a landmark model, and then we need a gesture processor to process specific gesture.
> The gestures do specific commands. Like if I do a point finger and I make contact with an object on screen, I select
> that object. If I use two fingers and spread the object outwide, it magnifies. If I use a fist and make contact with
> an object and expand my fist into a palm, the object disassembles. We'll be using the Artifact Renderer to break down
> 3d models.

## ✅ Locked
- Separate project from AI Monitor Mount, using it as the base — Eric.
- Pipeline: hand landmark model → gesture processor → commands on on-screen 3D objects — Eric.
- Three commands: point + contact = select; two-finger spread = magnify; fist on object → open palm = disassemble — Eric.
- 3D objects and the breakdown come from Artifact Renderer — Eric.
- Purpose: portfolio demo for the job hunt **and** a learning project — Eric (R1 Q1, free text; how the learning split works → R2 Q1).
- Runs as one web page on Eric's MacBook: webcam + MediaPipe Tasks Vision (browser) inside the Artifact Renderer page; gesture *rules* ported from Monitor Mount, not its Python — Eric (R1 Q2a).
- Objects: the renderer's existing library (9 objects, labelled parts) — Eric (R1 Q3a).
- Magnify: one hand, thumb + index pinch then open (phone-style), built on the pinch rule — Eric (R1 Q4a).
- Split: **Eric writes the gesture processor** (landmarks → gesture → command). Agent builds everything else (camera,
  MediaPipe, cursor, renderer wiring, zoom) and teaches/shows it — Eric (R2 Q1, free text). Learn mode applies to the processor only.
- Audience: demo video first; public try-it link (own webcam, video never leaves the browser) as the last milestone — Eric (R2 Q2a).
- Start whole; point = highlight + name; fist → palm explodes into labelled parts; once apart, point at a part = its
  detail card — Eric (R2 Q3a). Renderer default (starts apart) must change for this page.
- Palm → fist on exploded object reassembles; slow auto-turn; no rotate gesture in v1 (v2) — Eric (R2 Q4a).
- Magnify: pinch starts over object/part; zoom follows thumb–index gap, 1×–3×, holds on release; open palm held 1 s
  resets — Eric (R2 Q5a). Reset timing conflicts with disassemble → R3 Q3.
- Processor contract: agent writes TS interface (landmarks in → gesture + command out) + test harness of recorded
  clips with expected commands; done = tests pass — Eric (R3 Q1a).
- Teaching: `docs/M<N>.md` per milestone (mental model, diagram, where to look) + thread walkthrough + 3 check
  questions — Eric (R3 Q2a).
- Timing: start shape held 0.3 s over object, change completes within 0.6 s, 1 s cooldown after any command; zoom reset
  = palm held 1 s *off* the object — Eric (R3 Q3a).
- Tracking: R3 Q4a (lost <0.5 s freeze cursor, >0.5 s cancel half-done gesture, smoothed cursor) **plus two hands**:
  either left or right can point/pick — Eric (R3 Q4 free text). Arbitration between two hands → R4 Q1.
- Corner camera preview: skeleton + gesture name + "hand lost" chip — Eric (R3 Q5a).
- Contact: fingertip (point) or fist centre drives an on-screen cursor; 0.3 s dwell over the object = contact — Eric (R1 Q5a).

## Verified facts (2026-12-15)
- ai-monitor-mount (`main`, Python + OpenCV + MediaPipe Hand Landmarker `hand_landmarker.task`): gestures built are
  `open_palm`, `point`, `pinch`, swipes, `circle`, `hold_still`, with debouncing. **No `fist`, no spread/zoom.**
  Thresholds in `software/vision/GESTURE_VOCAB.md`. Uncommitted: `docs/BUILD_UPDATES.md`, `research/HARDWARE_PROTOTYPE_OPTIONS.md`.
- **The Mac mini has no camera** (`system_profiler SPCameraDataType` empty). All ai-monitor-mount work since M5 ran on recorded video.
- artifact-renderer (Node + three.js, branch `m14-lookup`, PR #15 open): `breakdown` format already explodes and
  reassembles objects (M13 `together` 0..1 input, "Take it apart / Put it together" button, `data-spread` test hook).
  Objects are simplified procedural parts in `objects/*.json` (9: Pi, Pi 5, Game Boy, DS Lite, Switch OLED, PS5,
  Tesla Model 3, Roadster 2008/2026). It does **not** load arbitrary GLB/GLTF models.
- Breakdown live page already exposes a live API (`formats/breakdown/src/scene.js` `live`): `pick(clientX/Y)` raycast → part id,
  `detail(id)`, `highlight(id)`, `rotate(dx)`, `open(id)` (step into a part's sub-parts), plus the together 0..1 toggle.
  Gestures can drive these instead of mouse events. **No zoom/magnify API** exists yet.
- **Default view is apart:** the finished frame is exploded + labelled; "Put it together" assembles. Eric's fist→palm
  "disassemble" implies the object starts whole → conflict raised in R2 Q3.
- The renderer runs in the browser; the existing gesture code runs in Python. Connecting them is a design decision (Round 1 Q2).

## Round 1 (posted 2026-12-15) — root decisions
1. What is it for?
2. Where it runs and which camera (Python bridge vs in-browser)
3. Which 3D objects
4. Which "two-finger spread"
5. What "make contact" means with one camera

### Raw answers (2026-12-15, msg 1582515772608221186)
> 1. Portfolio demo project for the job hunt. It's also a learning project
> 2. A  3. A  4. A  5. A

## Round 2 (posted 2026-12-15) — learning split, audience, what the commands do
1. Who builds what (learn mode split)
2. Who sees the demo (video only vs public live link)
3. Starting state + what select does (conflict: renderer starts apart)
4. Reassemble + rotate
5. Magnify details (where, what, limits, reset)

### Raw answers (2026-12-15, msg 1582516520267944169)
> 1. Honestly, i wanted you to build everything. but I need to learn it too. Leave the easy gesture processor to me,
>    but you write the rest and teach it to me (or just show it to me too)
> 2. A  3. A  4. A  5. A

## Round 3 (posted 2026-12-15) — processor contract, teaching, conflicts, tracking
1. Processor contract (what agent hands Eric)
2. How the agent-built parts get taught
3. Shape-change conflicts (fist/palm/reset timing)
4. One hand vs many; hand lost
5. On-screen tracking feedback

### Raw answers (2026-12-15, msg 1582517061501059096)
> 1. A  2. A  3. A
> 4. A, but two hands imo should be good. user can point with either left or right to pick an item
> 5. A

## Round 4 (posted 2026-12-15) — two hands, repo, milestones, date, no-camera fallback
1. Two-hand arbitration
2. Where the code lives
3. Milestone order
4. Target dates
5. No camera / permission denied

### Raw answers (2026-12-15, msg 1582518520728522754)
> 1. A  2. A  3. A
> 4. C, finish asap
> 5. A
(Name + "anything else" line not answered → name kept [agent].)

**Superseded by `SPEC.md` (2026-12-15).** This file is the interview log.

## ❓ Open (later rounds)
- Selection: whole object or one part? What does select *do* (highlight, label, info)?
- Rotate / move / reassemble gestures (palm → fist = put back together?). Undo.
- Screen layout: camera feed behind the object (mirror) or object full screen with a hand cursor?
- Gesture conflicts: point vs spread vs fist vs palm transitions; thresholds and dwell times.
- Hand lost mid-gesture, two hands, other people in frame, bad light.
- Name, repo (new private repo vs inside artifact-renderer), milestones, deadline.

## ⚠️ Risks
- The processor is the hardest part, not the easy one: three shape-change commands share palm/fist shapes. Needs a
  state machine + timing rules + test clips (R3 Q1, Q3).
- No camera on the Mac mini: every live test needs Eric's laptop or a USB webcam.
- "Contact" with a single 2D camera has no real depth; it has to be faked (overlap + dwell or a confirm gesture).
- Fist → palm overlaps with plain open_palm; the processor needs a state machine (fist held on object first).
