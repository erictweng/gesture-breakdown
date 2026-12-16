# Status

**2026-12-16: M2 built by the agent (Eric: "just run it" → build + walkthrough).** PR stacked on M1 (#2) and renderer #16.

- Processor passes all 12 clips + 37 distortion tests + 3 deliberately changed clips; `npm run smoke` 12/12
  (clip 04 explodes and clip 06 reassembles the real renderer scene).
- Cursor only for point/pinch (Eric 1a). The app uses the real processor by default.
- Next: Eric tries it live and merges #16 → #2 → M2; then M3 (zoom wiring, mouse fallback, edge-case states).
