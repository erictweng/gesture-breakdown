# Gesture Breakdown — Spec

Locked 2026-12-15 after a 4-round interview (thread `1582515182951997482`). Branched from AI Monitor Mount.
Raw answers per round: `docs/interview-log.md`. Marks: **Eric** = his answer, **[agent]** = my call (override any).

## Pitch & problem
> create landmarks on hands using a landmark model, and then we need a gesture processor to process specific gesture.
> The gestures do specific commands. Like if I do a point finger and I make contact with an object on screen, I select
> that object. If I use two fingers and spread the object outwide, it magnifies. If I use a fist and make contact with
> an object and expand my fist into a palm, the object disassembles. We'll be using the Artifact Renderer to break down
> 3d models. — Eric

One sentence: take a Game Boy apart with your bare hands in a browser tab — webcam hand tracking drives the Artifact
Renderer's exploded-parts view.

Honest claim for v1: a single webcam, no depth sensing. "Contact" = an on-screen cursor hovering over the object.

## Goals / Non-goals
Goals
- Portfolio demo for the job hunt (30 s video, then a public try-it link) — Eric.
- Learning project: Eric writes the gesture processor; agent builds and teaches everything else — Eric.
- Finish ASAP; no fixed dates — Eric.

Non-goals (v1)
- ~~Rotate gesture (rotate is v2) — Eric.~~ Two-hand turn added in M3 — Eric (2026-12-16).
- Arbitrary GLB/GLTF models (renderer library only) — Eric.
- Running on the Mac mini (it has no camera) or a Python/socket bridge — Eric.
- Switching objects by gesture [agent] (see Core flow 6).
- Accounts, analytics, any upload of camera frames [agent].

## Users & permissions
- v1 user: Eric on his MacBook (recording the demo). M5: anyone with the public link, using their own webcam.
- No accounts, no auth, nothing stored server-side. Camera frames never leave the browser [agent].

## Architecture
- One web page (browser): webcam → **MediaPipe Tasks Vision Hand Landmarker** (JS, `numHands: 2`) → **gesture
  processor** (Eric) → command router → Artifact Renderer breakdown scene — Eric (R1 Q2a).
- Gesture *rules* are ported from AI Monitor Mount's `software/vision/GESTURE_VOCAB.md` (normalise by `hand_scale`,
  multi-frame evidence, candidate → active → ended). Its Python code is not reused — Eric.
- New private repo `erictweng/gesture-breakdown` (TypeScript) loads the renderer's breakdown scene. The renderer gets two
  small additions: **start whole** option and a **zoom hook** — Eric (R4 Q2a). How it's loaded (git dependency pinned
  to a renderer tag vs vendored build) is decided in M1 [agent].
- The renderer's existing live API is reused: `pick(x,y)` → part id, `highlight(id)`, `detail(id)`, the together
  0..1 toggle (`Take it apart / Put it together`). Verified in `formats/breakdown/src/scene.js` 2026-12-15.

### Who builds what — Eric (R2 Q1, R3 Q1)
- **Eric — gesture processor:** classify each hand per frame (`point`, `fist`, `open_palm`, `pinch`, `none`) and run
  the state machine (dwell, shape-change windows, cooldown, active-hand arbitration) that emits commands.
- **Agent — everything else:** camera + MediaPipe, cursor mapping and smoothing (One Euro filter), hit testing,
  command router, renderer changes (start whole, zoom), corner preview, mouse fallback, test harness + recorded
  clips, demo video, public deploy. Each agent milestone ships `docs/M<N>.md` (mental model, diagram, where to look),
  a walkthrough in the thread and 3 check questions — Eric (R3 Q2a).

### Processor contract (draft; frozen in M0) — Eric (R3 Q1a)
```ts
type Pt = { x: number; y: number; z: number };            // MediaPipe normalised image coords, already mirrored
type HandIn = { id: 0 | 1; handedness: "Left" | "Right"; score: number; landmarks: Pt[] /* 21 */ };
type FrameIn = { t: number /* ms */; hands: HandIn[]; over: Record<number, string | null> }; // id → part/object under that hand's cursor (from last frame)
type HandOut = { id: 0 | 1; gesture: "point" | "fist" | "open_palm" | "pinch" | "none"; cursor: { x: number; y: number } };
type Command =
  | { type: "select"; target: string } | { type: "clear" }
  | { type: "disassemble" } | { type: "reassemble" }
  | { type: "zoom"; factor: number; anchor: string } | { type: "zoomReset" };
interface GestureProcessor { step(frame: FrameIn): { hands: HandOut[]; active: 0 | 1 | null; commands: Command[] } }
```
Cursor = index tip for `point`/`pinch`, palm centre for `fist`/`open_palm` — Eric (R1 Q5a). Done = all harness tests
pass on the recorded clips.

**Cursor visibility — Eric (2026-12-16, 1a, after the M1 live test):** the cursor is drawn only while a hand points or
pinches. Fist and palm hide it: they still act on whatever the palm centre is over (unchanged contact rule, so all 12
clips stay valid), and a hold-progress bar names the target instead. Reason: switching from fingertip to palm centre
read as the cursor "teleporting".

## Core flows
1. **Open page** → camera permission prompt → corner preview shows mirrored video + skeleton; object (default: Game
   Boy) sits **whole**, turning slowly — Eric (R2 Q3a, R2 Q4a).
2. **Select:** point; the cursor holds 0.3 s over the object → object highlights and shows its name. Once apart,
   pointing at a part for 0.3 s → that part highlights and shows its detail card — Eric (R1 Q5a, R2 Q3a).
3. **Disassemble:** fist held 0.3 s over the whole object, then open to palm within 0.6 s → object explodes into
   labelled parts — Eric (R3 Q3a).
4. **Reassemble:** open palm held 0.3 s over the exploded object, then close to fist within 0.6 s → parts glide home
   — Eric (R2 Q4a, R3 Q3a).
5c. **Grace for every hold gesture — Eric (2026-12-16: "the item briefly follows my fingers … zooms in and then zooms
   out just briefly … give the user time to break out of the gesture … applied to every gesture"):**
   - Zoom, ✌️ drag and pinky turn are shown 0.15 s late. When the gesture ends, whatever hasn't been shown yet is
     thrown away, so the motion of leaving it (fingers curling, the hand pulling away) is never shown. This replaces
     the old undo-after-release (0.25 s for zoom, 0.1 s for drag), which showed the exit and then snapped back.
   - A hand moving faster than 0.9 frame widths/s while grabbed has let go (pulling away), even if its shape still
     reads as the grab; that hand can't start a new grab until it shows another shape [agent: 0.9].
   - Caps: drag ≤ 2.5 widths/s, zoom ≤ 4× per second, so a tracking glitch can't fling or jump it.
   - Discrete gestures (select, fist ⇄ palm, wave, reset, stop) already wait for a held shape, so they are unchanged.
5a. **One-hand moves — Eric (2026-12-16: "Remove using two fingers to spin the object … wave right to left … clockwise
   … hold with two fingers out on top of the object, I can move the object around … pinky … rotate it in any axis"):**
   - **Twist-to-turn is retired.** Two index fingertips on the object only zoom now.
   - **Brush to spin — Eric (2026-12-16: "brush to spin … spin upwards and downwards too, so I can see every angle.
     It should rotate from the center"):** an open hand moving across the object (≥ 0.5 frame widths/s and 0.04
     of the width within 0.16 s, so a palm resting on it doesn't count) turns the OBJECT about its own middle with
     the hand: sideways = left/right, up/down = tips it over, no limit, so every side including top and bottom can
     be seen. 4 rad per frame height of hand movement [agent]. Leaving the object while still moving keeps that
     speed on both axes and friction slows it (fling). Stopping on it, curling the hand, or lowering it out of view
     doesn't fling (brush turns are shown 0.15 s late like the other hold gestures, so a lowered hand never turns
     it). A palm on the object must be held still to start palm → fist. Off-object waving no longer does anything.
   - ~~**Wave = spin (flick):** a quick open-hand swipe anywhere (≥ 0.06 of the frame width sideways within ~0.25 s, at
     ≥ 0.5 width/s, mostly sideways; the hand only needs to be mostly open, and a few dropped frames mid-swipe are
     bridged; loosened after Eric's first try found nothing fired — his deliberate sweep peaks at ~1 width/s) spins the object around the vertical; right-to-left = clockwise seen from above
     (the front follows the hand). Speed = 2 × the hand's speed (rad/s, cap 8), then friction slows it to a stop
     (time constant 0.9 s) [agent: gain, friction]. One spin per stroke; the swing back within 0.6 s is ignored, so
     waving back and forth keeps adding speed one way. For 1 s after a wave the palm can't start a fist⇄palm hold
     or a reset; a reset also needs the palm held *still*.~~ Replaced by brush to spin (Eric, 2026-12-16).
   - **Palm stops a spin — Eric (2026-12-16):** while it spins, an open palm put up and held still for 0.3 s (on the
     object or off it) brakes it to a stop in ~0.25 s, keeping the angle it reached. The hand that waved can't stop
     its own spin just by staying open; it has to show another shape or leave view first [agent]. Fist → palm (take
     apart) and palm → fist (put together) are unchanged; a palm held on the spinning object stops it and then still
     counts as the start of palm → fist.
   - **✌️ on one part (object taken apart) — Eric (2026-12-16):** that part is selected and magnified to 1.5× (or kept,
     if already more), so every other part turns to dust; then it drags as below. The dust stays after letting go;
     the parts come back only on zooming out (two-finger squeeze, or the palm reset).
   - **Zoom less sensitive — Eric (2026-12-16):** the fingertips' distance must change 10% before any zoom, then zoom
     = start zoom × (distance ratio)^0.6, so doubling the distance gives ≈ 1.5× instead of 2× [agent: 10%, 0.6].
   - **✌️ drag + spread = zoom — Eric (2026-12-16: "expand their two fingers to expand the item from there, keeping
     the motion seamless"):** while dragging, opening the V (index and middle tips apart) zooms in and closing it
     zooms out, from the zoom on screen, at the same time as the drag. The gap must change 15% first, then zoom =
     start × (gap ratio)^0.6 [agent]. Anchor: the selected part (else the whole object). While either finger is
     shorter than 92% of how it started (curling to let go) the V doesn't zoom, and below 85% the grab ends — so
     letting go never reads as a zoom out. Same 0.15 s grace and speed caps as the rest.
   - **✌️ drag:** index + middle out (ring and pinky curled), fingertips inside the object's footprint for 0.3 s →
     the object follows the palm (1:1 on screen) until the shape breaks; the last 0.1 s before letting go is undone.
     Its middle can't leave the window.
   - **Pinky fine turn:** only the pinky out, its tip on the object for 0.3 s → hand left/right turns it (yaw),
     up/down tips it (pitch), twisting the wrist on screen rolls it (0.6 × the twist). Slow: 0.9 rad per frame
     height of movement, i.e. a move of 10% of the width ≈ 9° [agent: gains]. The front follows the hand.
   - **Reset** (palm held still 1 s off the object, or the mouse Reset button): 1×, back in the middle, starting angle,
     spin stopped — Eric (2026-12-16).
   - The ring around the cursor fills during the 0.3 s grab; the chip says "moving" / "fine turn" / "zoom grab".
5. **Magnify + turn (two hands) — Eric (2026-12-16: "two fingers need to make contact on the object and spread
   apart creates the zoom … to zoom out, both fingers need to pinch inwards … this is to replace our current features
   … pinching is a little buggy"):** both index fingertips inside the object's footprint for 0.3 s → grabbed. While
   grabbed, the distance between them is the zoom (from the zoom on screen; spread = in, together = out, 1×–3×; at a
   limit the reference moves with the fingers). ~~Twisting the line between them turns the object~~ (retired 2026-12-16, see 5a). Ends when either finger stops pointing; the zoom holds
   (from 0.25 s before the release). Two fingertips on the object never select. **Reset:** open palm held 1 s *off*
   the object → back to 1×.
   - **Anchor:** the part selected first by pointing; with nothing selected (or the object whole) the whole object.
   - **Disintegrate — Eric (2026-12-16):** zooming into a selected part turns every other part to dust ("like
     Avengers: Endgame"), tied to the zoom: they crumble as you zoom in, fully gone by 1.5×, and rebuild as you zoom
     out (scrubbable). Dust can't be touched (picks ignore parts more than half gone). Renderer: noise-burn shader on
     the parts + drifting dust points, `dataset.dissolve` [agent: look].
   - ~~One-hand thumb–index pinch zoom~~ retired (Eric, 2026-12-16). Clips 09 and 11 now prove it no longer zooms.
6. **Switch object** [agent]: on-screen object picker (mouse / keyboard ←→). Gesture switching is v2.
7. **No camera / permission denied:** short message + mouse fallback (click selects, buttons take apart / put together
   / zoom) — Eric (R4 Q5a).

## Timing & arbitration rules (processor acceptance)
- Contact dwell: 0.3 s over target — Eric.
- Shape change: start shape held ≥0.3 s over target; change completes ≤0.6 s; else no command — Eric.
- Cooldown: 1 s after any command, no shape-change command fires — Eric. (Kills reassemble→re-explode.)
- Zoom reset: open palm held 1 s, cursor off the object — Eric. (Kills explode→reset.)
- **Spent shape:** the shape that finishes a command can't start the next one. After a reassemble the fist is spent;
  the hand must show another shape (or leave view) and make a fresh fist before a disassemble can start. Same for the
  palm after a disassemble. Shape changes only; zoom reset is unaffected — Eric (2026-12-15, after clip 07 showed a
  natural ~1 s hold-then-relax outlasting the 1 s cooldown).
- Two hands: each gets its own cursor; either can act. The hand that starts a gesture first is **active**; the other's
  gestures are ignored until the active gesture ends or the active hand is lost >0.5 s — Eric (R3 Q4, R4 Q1a).
- Hand lost <0.5 s: cursor freezes, gesture state kept. >0.5 s: half-done gesture cancelled — Eric (R3 Q4a).
- Disassemble only when whole; reassemble only when apart; commands during the together animation are ignored [agent].
- **Rules the M2 processor added (measured on Eric's clips) [agent]:**
  - **Dwell needs a still cursor.** Time over a target only counts while the cursor moves slower than 0.3 of the frame
    per second (measured over 120 ms). Clip 02's sweeps cross the box in 0.27–0.4 s, which is right at the 0.3 s line.
  - **A change is timed by how open the hand is, not by its label.** The clock starts when openness (the average
    fingertip distance, in hand sizes) leaves the value it was held at by more than 0.15. It stops when the hand is
    fully in the end shape (≥ 1.45 open, ≤ 0.95 closed). In clip 05 the labels flip in 0.25 s even though the fingers
    take about 0.8 s to open.
  - **Ghost hands:** two hands whose palm centres are less than 0.1 of the frame apart are one hand reported twice,
    and the older one is kept (up to 0.4 s of ghosts in clips 04, 06 and 08).
  - **A pinch is sticky:** once pinching, an index-out shape stays "pinch" at any thumb gap, because a wide-spread
    pinch looks like a point. It ends when the shape changes, and the zoom holds.
  - **"In control"** means mid-gesture: holding, armed, changing, pinching, resetting, or pointing *at a target*.
    Pointing at empty space doesn't take control.
- **Rules M3 added (found running the clips through the real renderer) [agent]:**
  - **A fist or palm is "on the object" anywhere inside the object's on-screen footprint**, gaps between pieces
    included (the renderer's `picked` reply carries `inside`). A fingertip still names the exact part. Without this,
    a palm resting on the exploded object (clip 08) fell into a gap and reset the zoom, and a palm on the apart object
    (clip 06) kept switching parts and never armed.
  - **A pinch may start up to 0.25 s after the hand becomes a pinch**, once it's over a target: "what's under the
    cursor" arrives a frame late, so the first pinch frame said "nothing" in clip 09.
  - **Releasing a pinch keeps the zoom from 0.25 s before the release.** Opening the fingers or dropping the hand
    squeezes the gap in its last ~0.15 s (clip 09 went 3× → 1× as the hand dropped).
  - **A second pinch carries on from the zoom on screen**, not from 1× (the app passes the scene's zoom in `FrameIn`).
  - The scene filter lives in the app's router too: a refused command is logged with why (`already whole`, `moving`).

## Data model
No persistent data. In-memory only: per-hand track (id, last landmarks, gesture, state, timestamps), scene state
(object id, whole/apart/moving, zoom factor, selection). Test clips: `test/clips/<name>.json` = recorded `FrameIn[]`
(landmarks only, no video) + `<name>.expect.json` (expected commands with time windows) [agent].

## Screens & states
- **Main (M3.5, AR view) — Eric (2026-12-16: "I want the model to be an overlay on top of the camera … It shouldn't
  be a page"):** the mirrored webcam fills the window (cover); the object floats on top of it, fixed in the middle of
  the view in front of your chest; your fingertip is the cursor, 1:1 with the video, so you touch the object in the
  air. Look: floating object only, no floor or backdrop, soft shadow + light rim, labels in dark pills (renderer
  `?overlay=1`). Replaces the page version; mouse mode stays for no camera. Floating top bar (name, object picker,
  "Use the mouse"), chips bottom-left, faint skeleton over the camera [agent]. Supersedes the corner preview (R3 Q5a).
- ~~**Main (M1–M3):** renderer scene full window; corner preview; object picker; zoom badge.~~
- **States:** loading model (spinner + "loading hand model…"), waiting for camera, no hand seen for 3 s (gesture
  cheat-sheet overlay) [agent], tracking, camera denied/missing (fallback banner), low confidence (`low light` chip) [agent].

## Edge cases & handling
- Camera denied / no camera / in use by another app → fallback banner + mouse controls (Eric).
- Hand partly out of frame or score < 0.5 → treated as lost (freeze, then cancel at 0.5 s) [agent].
- Third hand / other people in frame → MediaPipe tracks max 2; extra hands ignored [agent].
- Both hands start a gesture the same frame → lower hand id wins [agent].
- Pinch starts over empty space → no zoom [agent]. Pinch gap collapses to ~0 → zoom clamps at 1×.
- Pointing at empty space 0.3 s → selection clears [agent].
- Command arrives mid-animation → ignored, no queue [agent].
- Fist→palm while already apart / palm→fist while whole → no-op [agent].
- Low light / jittery landmarks → One Euro smoothing on cursor; `low light` chip when mean score < 0.6 for 1 s [agent].
- Tab hidden → camera loop paused; resume on focus [agent].
- Model file fails to load (offline) → error state with retry + mouse fallback [agent].
- Mirroring: preview and cursor are mirrored so moving your hand right moves the cursor right [agent].

## Integrations & limits
- MediaPipe Tasks Vision (`@mediapipe/tasks-vision`, `hand_landmarker.task`), GPU delegate, served from the site (no
  runtime CDN dependency for the public link) [agent]. Free, Apache-2.0.
- `getUserMedia` needs HTTPS: Eric tests on his MacBook via the Mac mini's Tailscale HTTPS link (M0–M4); public static
  host at M5 (GitHub Pages or Vercel, decided at M5) [agent].
- Artifact Renderer (`erictweng/artifact-renderer`): breakdown format + 9 library objects, each page in an iframe
  (`/objects/<id>/index.html?live=1&whole=1`). Driven only by messages (added in renderer PR, M1): `pick {x,y,req}` →
  `picked {req,part}`, `highlight {part}` → `hover {part,detail}`, `together {value}` → `together {value}` when settled.
  `?whole=1` = starts whole, and while whole a pick returns `"object"`. Plain live pages are unchanged.
- Camera → stage: the reachable box x 0.15–0.85, y 0.08–0.72 of the mirrored camera maps onto the whole stage (a
  pointing fingertip sits high in the frame) [agent, M1; tune live].

## Non-functional requirements
- ≥24 fps tracking + render on Eric's MacBook; command latency (shape change complete → scene reacts) <150 ms [agent].
- Privacy: no frames, landmarks or analytics leave the browser [agent].
- Processor is pure TS, no DOM, so it runs under the test harness in Node [agent].

## MVP scope / v2 backlog
MVP: everything in Core flows 1–7, video, public link.
v2: tilt (turning around the horizontal axis), gesture object switching, downloaded GLB models, both-hands zoom, per-part disassembly (`open`
sub-parts by gesture).

## Milestones & acceptance criteria — Eric (R4 Q3a)
- **M0 (agent + Eric):** repo, camera + Hand Landmarker in the browser, corner preview with skeleton, clip recorder page,
  frozen processor contract + harness. **Eric records ~10 clips** on his MacBook (each gesture, each conflict, two
  hands, hand lost). ✅ when preview runs ≥24 fps on his MacBook and clips + expected-command files are committed.
- **M1 (agent):** cursor + smoothing, 0.3 s dwell select via `pick`/`highlight`/`detail`, renderer "start whole" option,
  placeholder processor (point only). ✅ pointing at the Game Boy for 0.3 s highlights it (live + clip test).
- **M2 (agent, at Eric's request "just run it"; was Eric):** the gesture processor. ✅ every harness test passes, including the conflict clips (reassemble then open
  → no explode; explode then palm on object → no reset; second hand ignored while first is active).
- **M3 (agent):** end-to-end wiring: disassemble / reassemble / zoom / reset, renderer zoom hook, mouse fallback,
  edge-case states. ✅ a scripted run of all clips produces the expected scene states; Eric does the full loop live.
- **M3.5 (agent) — Eric (2026-12-16):** the AR view above. ✅ every clip still ends in the right scene state through
  the overlay; Eric tries it live.
- **M4 (agent):** 30 s demo video (Eric's real hands, screen recording on his MacBook). ✅ Eric approves the cut.
- **M5 (agent):** public link. ✅ works in a fresh Chrome profile on another machine; camera-denied path tested.

## Decisions log
- Portfolio demo + learning project — Eric (R1 Q1)
- One browser page, MediaPipe JS, port rules not Python — Eric (R1 Q2a)
- Renderer library objects only — Eric (R1 Q3a)
- One-hand pinch-then-open magnify — Eric (R1 Q4a)
- Cursor + 0.3 s dwell = contact — Eric (R1 Q5a)
- Eric writes processor; agent builds + teaches the rest — Eric (R2 Q1)
- Video first, public link last — Eric (R2 Q2a)
- Start whole; select highlights + name; part detail when apart — Eric (R2 Q3a)
- Palm→fist reassembles; auto-turn; no rotate v1 — Eric (R2 Q4a); two-hand turn added — Eric (2026-12-16)
- Pinch zoom follows movement (squeeze = out) — Eric (2026-12-16)
- AR view: object over the camera, fixed centre, floating look, replaces the page, own milestone M3.5 — Eric (2026-12-16)
- Twist-turn retired; wave = flick spin; ✌️ = drag; pinky = fine turn on any axis; palm reset also re-centres and
  re-angles — Eric (2026-12-16)
- Zoom = two index fingertips (spread/together), twist still turns (twist since retired); anchor = selected part; others disintegrate, tied
  to the zoom (gone by 1.5×); one-hand pinch retired — Eric (2026-12-16)
- Zoom 1×–3×, holds, palm reset — Eric (R2 Q5a)
- TS interface + clip harness — Eric (R3 Q1a)
- docs/M<N>.md + walkthrough + 3 questions — Eric (R3 Q2a)
- 0.3 s / 0.6 s / 1 s cooldown / reset off object — Eric (R3 Q3a)
- Two hands, either can act — Eric (R3 Q4 free text); first-to-start is active — Eric (R4 Q1a)
- Corner preview — Eric (R3 Q5a)
- New repo, renderer gets start-whole + zoom hook — Eric (R4 Q2a)
- Milestone order M0–M5 — Eric (R4 Q3a)
- No dates, ASAP — Eric (R4 Q4c)
- Mouse fallback — Eric (R4 Q5a)
- Name stays "Gesture Breakdown" — [agent] (not answered; rename any time)
- Object switching via on-screen picker — [agent] (gap found while writing the spec)
- Spent-shape rule — Eric (option a, after the clip 07 review)
- Renderer loaded by a pinned-commit build script, not an npm git dependency — [agent] (private repo, heavy dev deps)
- All [agent] edge-case behaviours above — [agent]

## Open questions / parked
- Repo public at M5 for the portfolio? → decide at M5.
- Public host (GitHub Pages vs Vercel) → decide at M5.
- ~~How the renderer scene is loaded~~ → decided in M1: `npm run objects` builds the 9 pages from the renderer at the
  commit pinned in `renderer.lock.json` (clone into `.renderer/`), output gitignored [agent].

## Risks
1. **Processor conflicts:** three commands share palm/fist shapes; the timing rules are the mitigation and the conflict
   clips are the proof. Biggest learning value, biggest bug risk.
2. **No camera on the Mac mini:** the agent can't test live. Everything is tested on recorded clips; live checks need
   Eric's MacBook over Tailscale.
3. **Pinch vs point confusion:** pinch is a point with the thumb closing in; needs a normalised gap threshold + hysteresis.
4. **Lighting / other people's webcams** (M5): tracking quality varies; low-light chip and mouse fallback keep the link usable.
5. **Renderer coupling:** start-whole and zoom changes land in a shared tool; keep them opt-in so other consumers don't change.
