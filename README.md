# Gesture Breakdown

Take 3D objects apart with your bare hands in a browser tab: webcam hand tracking (MediaPipe) → a gesture processor →
the [Artifact Renderer](https://github.com/erictweng/artifact-renderer)'s exploded-parts view.

- Spec: [`SPEC.md`](SPEC.md) · Status: [`STATUS.md`](STATUS.md) · Tasks: [`TASKS.md`](TASKS.md)
- Milestone guides: [`docs/M0.md`](docs/M0.md)

```sh
npm install && npm run dev   # preview at http://127.0.0.1:4605, recorder at /record.html
npm test                     # replay recorded clips through src/processor
npm run smoke                # headless end-to-end check with a fake webcam
```

Camera frames never leave the browser. The recorder saves hand landmarks only.
