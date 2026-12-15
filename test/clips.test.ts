// Eric's scoreboard: every recorded clip replayed through src/processor (npm test).
import { existsSync, readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { CLIPS } from "../src/clips/script";
import { check, replay, validateClip } from "../src/harness/replay";
import { createProcessor } from "../src/processor";

const dir = new URL("./clips/", import.meta.url);

describe("recorded clips through your processor", () => {
  for (const spec of CLIPS) {
    const file = new URL(`${spec.name}.json`, dir);
    if (!existsSync(file)) { it.todo(`${spec.name}: not recorded yet (open record.html)`); continue; }
    it(`${spec.name}: ${spec.proves}`, () => {
      const clip = JSON.parse(readFileSync(file, "utf8"));
      expect(validateClip(clip), "clip file is malformed").toBe(true);
      const reasons = check(spec, replay(createProcessor(), spec, clip));
      expect(reasons, reasons.join("; ")).toEqual([]);
    });
  }
});
