import { describe, expect, it } from "vitest";
import { buildContext, kTokens } from "../src/context.ts";
import { buildMetrics, type StepTiming } from "../src/metrics.ts";
import type { Session, TraceEvent } from "../src/parse/types.ts";

let n = 0;
const step = (extra: Partial<StepTiming> = {}): StepTiming => {
  n++;
  return {
    key: `k${n}`,
    label: `Step ${n}`,
    eventId: `e${n}`,
    grouping: "step",
    eventCount: 1,
    ...extra,
  };
};
const cellsOf = (steps: StepTiming[]) =>
  buildContext(steps).cells.map((c) => [
    c.tokens,
    c.previous ?? null,
    c.compaction ?? null,
  ]);

describe("buildContext", () => {
  it("makes one cell per step with recorded context, in order", () => {
    const steps = [
      step(),
      step({ contextTokens: 9_000 }),
      step({ contextTokens: 12_500 }),
      step(),
      step({ contextTokens: 12_400 }),
    ];
    const view = buildContext(steps);
    expect(cellsOf(steps)).toEqual([
      [9_000, null, null],
      [12_500, 9_000, null],
      [12_400, 12_500, null],
    ]);
    expect(view.cells.map((c) => [c.key, c.label, c.eventId])).toEqual(
      [steps[1], steps[2], steps[4]].map((s) => [s.key, s.label, s.eventId]),
    );
    expect(view.peak).toBe(12_500);
    expect(view.compactions).toBe(0);
  });

  it("marks the first call after a recorded compaction marker", () => {
    const steps = [
      step({ contextTokens: 900_000 }),
      step({ compaction: true }),
      step(),
      step({ contextTokens: 880_000 }),
      step({ contextTokens: 881_000 }),
    ];
    // The marker counts even when the recorded context barely fell.
    expect(cellsOf(steps)).toEqual([
      [900_000, null, null],
      [880_000, 900_000, "recorded"],
      [881_000, 880_000, null],
    ]);
    expect(buildContext(steps).compactions).toBe(1);
  });

  it("shows an unmarked fall to 70% or less as a drop, and nothing above that", () => {
    const steps = [
      step({ contextTokens: 100_000 }),
      step({ contextTokens: 70_001 }),
      step({ contextTokens: 49_000 }),
      step({ contextTokens: 49_000 }),
    ];
    expect(cellsOf(steps)).toEqual([
      [100_000, null, null],
      [70_001, 100_000, null],
      [49_000, 70_001, "drop"],
      [49_000, 49_000, null],
    ]);
  });

  it("never marks the first cell and ignores a marker with no later call", () => {
    const steps = [
      step({ compaction: true }),
      step({ contextTokens: 5_000 }),
      step({ compaction: true }),
    ];
    const view = buildContext(steps);
    expect(cellsOf(steps)).toEqual([[5_000, null, null]]);
    expect(view.compactions).toBe(0);
  });

  it("leaves sub-agent steps out and counts them", () => {
    const steps = [
      step({ contextTokens: 50_000 }),
      step({ contextTokens: 4_000, sidechain: true }),
      step({ sidechain: true }),
      step({ contextTokens: 51_000 }),
    ];
    const view = buildContext(steps);
    expect(cellsOf(steps)).toEqual([
      [50_000, null, null],
      [51_000, 50_000, null],
    ]);
    expect(view.sidechainSteps).toBe(1);
  });

  it("is empty when no step recorded context", () => {
    expect(buildContext([step(), step()])).toEqual({
      cells: [],
      peak: 0,
      compactions: 0,
      sidechainSteps: 0,
    });
  });
});

describe("kTokens", () => {
  it("writes thousands with a k", () => {
    expect(
      [0, 950, 1_000, 9_637, 35_722, 99_949, 99_960, 128_873, 966_852, 1_050_000].map(
        kTokens,
      ),
    ).toEqual([
      "0",
      "950",
      "1k",
      "9.6k",
      "35.7k",
      "99.9k",
      "100k",
      "129k",
      "967k",
      "1,050k",
    ]);
  });
});

describe("buildMetrics: recorded context per step", () => {
  const event = (e: Partial<TraceEvent> & { id: string }): TraceEvent =>
    ({ idx: 0, actor: "assistant", kind: "message", ...e }) as TraceEvent;
  const session = (events: TraceEvent[], format = "claude-code"): Session => ({
    id: "s",
    format,
    meta: {},
    events: events.map((e, idx) => ({ ...e, idx })),
  });

  it("takes the latest call's prompt tokens and never adds calls up", () => {
    const m = buildMetrics(
      session([
        event({ id: "a", step: 1, actor: "user" }),
        event({ id: "b", step: 2 }),
        event({ id: "b1", step: 2, kind: "usage", usage: { input: 10_000, output: 50 } }),
        event({ id: "b2", step: 2, kind: "usage", usage: { input: 11_000, output: 70 } }),
        event({ id: "c", step: 3, kind: "usage", usage: { output: 5 } }),
      ]),
    );
    expect(m.steps.map((s) => s.contextTokens ?? null)).toEqual([
      null,
      11_000,
      null,
    ]);
    // The step's summed usage is unchanged by this.
    expect(m.steps[1].usage?.input).toBe(21_000);
  });

  it("flags recorded compaction markers and sub-agent steps", () => {
    const m = buildMetrics(
      session([
        event({ id: "r1", responseId: "m1" }),
        event({ id: "u1", responseId: "m1", kind: "usage", usage: { input: 300_000 } }),
        event({ id: "x", actor: "system", kind: "meta", name: "compact_boundary" }),
        event({ id: "y", actor: "system", kind: "meta", name: "turn_duration" }),
        event({ id: "r2", responseId: "m2", sidechain: true }),
        event({ id: "u2", responseId: "m2", kind: "usage", usage: { input: 8_000 }, sidechain: true }),
        event({ id: "r3", responseId: "m3" }),
        event({ id: "u3", responseId: "m3", kind: "usage", usage: { input: 90_000 } }),
      ]),
    );
    expect(
      m.steps.map((s) => [
        s.contextTokens ?? null,
        s.compaction ?? false,
        s.sidechain ?? false,
      ]),
    ).toEqual([
      [300_000, false, false],
      [null, true, false],
      [null, false, false],
      [8_000, false, true],
      [90_000, false, false],
    ]);
    expect(
      buildContext(m.steps).cells.map((c) => [c.tokens, c.compaction ?? null]),
    ).toEqual([
      [300_000, null],
      [90_000, "recorded"],
    ]);
  });

  it("recognizes Codex compaction markers", () => {
    for (const name of ["compacted", "context_compacted"]) {
      const m = buildMetrics(
        session(
          [event({ id: "x", actor: "system", kind: "meta", name })],
          "codex",
        ),
      );
      expect(m.steps[0].compaction).toBe(true);
    }
  });
});
