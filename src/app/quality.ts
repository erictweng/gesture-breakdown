// Small time rules for the app's status chips, kept pure so they can be unit-tested.

/** SPEC: `low light` chip when the mean hand score stays under 0.6 for 1 s. It goes away after 1 s back above
 *  (the same 1 s both ways, so a score hovering around 0.6 doesn't make the chip flicker). No hands = no chip. */
export class LowLight {
  static readonly MIN = 0.6;
  static readonly HOLD_MS = 1000;
  on = false;
  private since: number | null = null;   // when the score last crossed to the other side of MIN
  update(now: number, scores: number[]): boolean {
    if (!scores.length) { this.on = false; this.since = null; return false; }
    const low = scores.reduce((s, v) => s + v, 0) / scores.length < LowLight.MIN;
    if (low === this.on) { this.since = null; return this.on; }
    if (this.since === null) this.since = now;
    if (now - this.since >= LowLight.HOLD_MS) { this.on = low; this.since = null; }
    return this.on;
  }
}

/** SPEC: the gesture cheat-sheet shows after 3 s with no hand in view (from the start, or since the last hand). */
export class NoHand {
  static readonly AFTER_MS = 3000;
  private last: number;
  constructor(start: number) { this.last = start; }
  seen(now: number) { this.last = now; }
  showing(now: number) { return now - this.last >= NoHand.AFTER_MS; }
}
