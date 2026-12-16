import { describe, it, expect } from "vitest";
import { LowLight, NoHand } from "../src/app/quality";

describe("low light chip (mean score < 0.6 for 1 s)", () => {
  it("turns on only after 1 s low, and off only after 1 s good", () => {
    const l = new LowLight();
    expect(l.update(0, [0.55])).toBe(false);
    expect(l.update(900, [0.55])).toBe(false);
    expect(l.update(1000, [0.55])).toBe(true);
    expect(l.update(1100, [0.9])).toBe(true);       // one good frame isn't enough
    expect(l.update(1500, [0.55])).toBe(true);      // dipping back resets the good timer
    expect(l.update(1600, [0.9])).toBe(true);
    expect(l.update(2600, [0.9])).toBe(false);
  });
  it("uses the mean of both hands, and no hands means no chip", () => {
    const l = new LowLight();
    l.update(0, [0.5, 0.75]); expect(l.update(1200, [0.5, 0.75])).toBe(false);   // mean 0.625
    l.update(1300, [0.5, 0.6]); expect(l.update(2300, [0.5, 0.6])).toBe(true);     // mean 0.55
    expect(l.update(2400, [])).toBe(false);
  });
});

describe("cheat-sheet (no hand for 3 s)", () => {
  it("shows 3 s after the start or the last hand", () => {
    const n = new NoHand(0);
    expect(n.showing(2999)).toBe(false); expect(n.showing(3000)).toBe(true);
    n.seen(3100); expect(n.showing(5000)).toBe(false); expect(n.showing(6100)).toBe(true);
  });
});
