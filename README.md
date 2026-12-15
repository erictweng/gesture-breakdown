# Gesture Breakdown

Take 3D objects apart with your bare hands in a browser tab: webcam hand tracking (MediaPipe) → a gesture processor →
the [Artifact Renderer](https://github.com/erictweng/artifact-renderer)'s exploded-parts view.

- Spec: [`SPEC.md`](SPEC.md) · Status: [`STATUS.md`](STATUS.md) · Tasks: [`TASKS.md`](TASKS.md)
- Milestone guides: [`docs/M0.md`](docs/M0.md) · [`docs/M1.md`](docs/M1.md)

```sh
npm install
npm run objects              # builds the 9 object pages from artifact-renderer at the pinned commit
npm run dev                  # app at http://127.0.0.1:4605/, /preview.html, /record.html
# no camera? /?clip=01-point-select&loop=1 replays a recorded clip through the app
npm test                     # replay recorded clips through src/processor
npm run smoke                # headless end-to-end check with a fake webcam
```

Camera frames never leave the browser. The recorder saves hand landmarks only.
