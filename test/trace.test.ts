// Debug view for M2: replays ONE clip through your processor and prints what it decided over time.
//   CLIP=04-disassemble npm run trace
// Every 100 ms: each hand's gesture, cursor, what it was over, and any command that fired (and whether the scene took it).
import { readFileSync } from "node:fs";
import { it } from "vitest";
import { clipByName } from "../src/clips/script";
import { check, replay, type ClipFile } from "../src/harness/replay";
import { createProcessor } from "../src/processor";
import type { FrameIn, GestureProcessor, StepOut } from "../src/processor/types";

const name = process.env.CLIP;

it.runIf(!!name)(`trace ${name}`, () => {
  const spec = clipByName(name!);
  if (!spec) throw new Error(`no clip named "${name}"`);
  const clip = JSON.parse(readFileSync(new URL(`./clips/${name}.json`, import.meta.url), "utf8")) as ClipFile;
  // wrap the processor so we can see every step it took
  const inner = createProcessor(), rows: string[] = [];
  let next = 0;
  const spy: GestureProcessor = { step(f: FrameIn): StepOut {
    const out = inner.step(f);
    if (f.t >= next || out.commands.length) {
      const hands = out.hands.map((h) => `h${h.id} ${h.gesture.padEnd(9)} (${h.cursor.x.toFixed(2)},${h.cursor.y.toFixed(2)}) over=${f.over[h.id] ?? "-"}`).join("  |  ");
      rows.push(`${(f.t / 1000).toFixed(2).padStart(5)}s  ${hands || "no hands"}${out.active !== null ? `  active=h${out.active}` : ""}${out.commands.length ? `  → ${out.commands.map((c) => c.type + ("factor" in c ? ` ${c.factor.toFixed(2)}` : "")).join(", ")}` : ""}`);
      if (f.t >= next) next = f.t + 100;
    }
    return out;
  } };
  const r = replay(spy, spec, clip), why = check(spec, r);
  console.log([`\n${spec.name}: ${spec.proves}`, `steps: ${spec.steps.map((s) => `${s.at}s ${s.text}`).join(" / ")}`,
    `expect: [${spec.expect.commands.join(", ") || "nothing"}]${spec.expect.zoomAtLeast ? ` zoom ≥ ${spec.expect.zoomAtLeast}` : ""}`, "",
    ...rows, "", `scene got: [${r.sequence.join(", ") || "nothing"}]  zoomMax=${r.zoomMax.toFixed(2)}`,
    ...r.dropped.map((d) => `dropped ${d.type} at ${(d.t / 1000).toFixed(2)}s: ${d.why}`),
    why.length ? `FAIL: ${why.join("; ")}` : "PASS"].join("\n"));
});
