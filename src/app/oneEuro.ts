// One Euro filter (Casiez, Roussel & Vogel, CHI 2012): a low-pass filter whose cutoff rises with speed.
// Slow hand → low cutoff → jitter is smoothed away. Fast hand → high cutoff → little lag. Two numbers to tune:
//   minCutoff (Hz): smoothing when still. Lower = steadier, laggier.
//   beta: how fast the cutoff opens up with speed. Higher = less lag on quick moves.
// Units here are the normalised 0..1 screen space, so speeds are "screens per second".

const alpha = (cutoff: number, dt: number) => { const tau = 1 / (2 * Math.PI * cutoff); return 1 / (1 + tau / dt); };

export class OneEuro {
  private x: number | null = null;
  private dx = 0;
  private t = 0;
  constructor(readonly minCutoff = 1.2, readonly beta = 8, readonly dCutoff = 1) {}

  /** t in milliseconds. Returns the filtered value. */
  filter(value: number, t: number): number {
    if (this.x === null) { this.x = value; this.t = t; return value; }
    const dt = Math.max(1e-3, (t - this.t) / 1000); this.t = t;
    const rawDx = (value - this.x) / dt;
    this.dx += alpha(this.dCutoff, dt) * (rawDx - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += alpha(cutoff, dt) * (value - this.x);
    return this.x;
  }
  reset() { this.x = null; this.dx = 0; }
}

/** A 2-D point filter: one OneEuro per axis. */
export class OneEuro2 {
  private fx: OneEuro; private fy: OneEuro;
  constructor(minCutoff?: number, beta?: number) { this.fx = new OneEuro(minCutoff, beta); this.fy = new OneEuro(minCutoff, beta); }
  filter(p: { x: number; y: number }, t: number) { return { x: this.fx.filter(p.x, t), y: this.fy.filter(p.y, t) }; }
  reset() { this.fx.reset(); this.fy.reset(); }
}
