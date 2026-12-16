# Status

**2026-12-16: M3 built (agent).** PR stacked on nothing (base main); needs the renderer `m16-zoom` PR merged first.

- Merged renderer #16, #2 (M1), #3 (M2). The renderer pin points at branch `m16-zoom` until that PR merges.
- Zoom (pinch, chip, palm reset), mouse fallback (camera blocked / missing / busy / model failed / `?mouse=1`),
  loading + waiting states, cheat-sheet after 3 s without a hand, `low light` chip.
- `npm test` 70 pass; `npm run smoke` 29/29: all 12 clips through the real app + renderer end in the expected state.
- Next: Eric merges the renderer PR then the M3 PR, does the full loop live; then M4 (30 s demo video).
