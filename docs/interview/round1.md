**Gesture Breakdown — interview, round 1** (working name, branched from AI Monitor Mount)

What I checked first:
- **Monitor Mount** already has MediaPipe hand landmarks plus `point`, `pinch` and `open_palm` with debouncing (Python). There's **no `fist`** and **no spread/zoom** yet.
- **Artifact Renderer** already takes objects apart and puts them back together (the M13 button). Its objects are its own 9 simplified models (Game Boy, PS5, Pi, Teslas…), **not** downloaded 3D files.
- **The Mac mini has no camera.** So live testing happens on your laptop or a USB webcam.

**1. What is it for?**
a) A portfolio demo for the job hunt: a 30-second video of you taking a Game Boy apart with your hands *(recommended: it's the quickest win and it shows off both projects)*
b) A learning project (gesture recognition, state machines)
c) A product to sell later
d) Something else (tell me)

**2. Where does it run?**
a) One web page on your MacBook: the webcam and hand model (MediaPipe's browser version) run inside the Artifact Renderer page *(recommended: one program, no lag between processes, and it works in any browser. We port the gesture rules from Monitor Mount, not its Python code)*
b) Monitor Mount's Python code tracks the hand and streams the landmarks over a local socket to the renderer page *(reuses the 186 tested Python pieces, but that's two processes and more lag)*
c) Buy a USB webcam for the Mac mini and run it there (with a or b)

**3. Which 3D objects?**
a) The renderer's existing library (Game Boy, PS5, Pi…), which already comes apart into labelled parts *(recommended: disassembly works today)*
b) Any downloaded 3D model (GLB/GLTF files). The renderer can't split those into parts yet, so that's a new loader and a way to group the pieces
c) The library first, downloaded models later

**4. "Two fingers and spread": which motion?**
a) Thumb and index on one hand pinch, then open, like zooming on a phone *(recommended: it builds on the pinch detector we already have)*
b) Two hands: point both index fingers at the object and pull them apart
c) Index and middle finger in a V, spread wider

**5. "Make contact": a single camera can't tell how far your hand is from the screen, so how should touching work?**
a) The fingertip (or the middle of your fist) appears as a cursor on screen. Holding it over the object for 0.3 s counts as contact *(recommended: reliable, and there's nothing extra to learn)*
b) Cursor over the object, plus pushing your hand toward the screen (the hand looks bigger)
c) Cursor over the object, plus a quick pinch to confirm

Reply like: `1a 2a 3a 4a 5a`
After this: about 3 more rounds (what selecting does, rotating and reassembling, gesture conflicts, edge cases, milestones), then SPEC.md.
