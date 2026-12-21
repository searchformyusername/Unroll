import { describe, expect, it } from "vitest";
import { analyze } from "../../src/analyze";
import { buildMetrics } from "../../src/metrics";
import { parse } from "../../src/parse";
import { jsonl } from "./fixtures";

const header = {
  event: "trajectory",
  schema: 1,
  id: "demo",
  role: "review",
  models: ["demo-model"],
  summary: "Review the example",
};
const at = "2026-01-01T12:00:00Z";

describe("projected trajectory JSONL", () => {
  it("uses the run header, timestamps, excerpts and explicit token counts", () => {
    const tokens = {
      input: 18,
      cached: 8,
      cache_write: 3,
      uncached: 7,
      output: 6,
      reasoning: 2,
      total: 24,
    };
    const result = parse(
      jsonl([
        { ...header, tokens },
        { event: "turn", at },
        {
          event: "response",
          at,
          usage: tokens,
          model: "demo-model",
          effort: "high",
        },
        { event: "message", at },
        { event: "commentary", at, assistant_excerpt: "Checking results" },
        { event: "final_answer", at, assistant_excerpt: "Test complete" },
      ]),
    );
    expect(result.format).toBe("trajectory");
    expect(result.diagnostics).toEqual([]);
    const { events, meta } = result.session;
    expect(result.session.id).toBe("demo");
    expect(meta.model).toBe("demo-model");
    expect(meta.sourceMetadata).toEqual({ ...header, tokens });
    expect(meta.totalUsage).toEqual({
      input: 18,
      output: 6,
      cacheRead: 8,
      cacheWrite: 3,
      reasoning: 2,
      total: 24,
    });
    expect(events[0].text).toContain("Review the example");
    expect(events[1]).toMatchObject({ kind: "meta", ts: at, name: "Turn" });
    expect(events[2]).toMatchObject({ kind: "usage", usage: meta.totalUsage });
    expect(events[3]).toMatchObject({ kind: "meta", name: "Message" });
    expect(events[4]).toMatchObject({
      kind: "message",
      text: "Checking results",
    });
    expect(events[5]).toMatchObject({
      actor: "assistant",
      name: "Final answer",
      text: "Test complete",
    });
    expect(analyze(result.session)).toMatchObject({
      tokenSource: "reported",
      inputTokens: 18,
      outputTokens: 6,
    });
    expect(buildMetrics(result.session).steps[2].usage).toEqual(
      meta.totalUsage,
    );
  });

  it("pairs each tool with its own recorded status without inventing arguments, outputs, or timings", () => {
    const tool = {
      event: "tool",
      at,
      tool: "shell",
      actions: ["read", "test"],
    };
    const { session, diagnostics } = parse(
      jsonl([
        header,
        { ...tool, result: "returned" },
        { ...tool, result: "error" },
        { ...tool, result: "ok" },
        { event: "tool", at, tool: "edit" },
      ]),
    );
    expect(diagnostics).toEqual([]);
    const a = analyze(session);
    const calls = session.events.filter((e) => e.kind === "tool_call");
    expect(calls).toHaveLength(4);
    expect(a.results.get(calls[0].callId!)?.[0].isError).toBeUndefined();
    expect(a.results.get(calls[1].callId!)?.[0]).toMatchObject({
      output: "error",
      isError: true,
    });
    expect(a.previews.get(calls[1].id)).toContain("read, test");
    expect(a.searchIndex.get(calls[1].id)).toContain("error");
    expect(a.results.has(calls[3].callId!)).toBe(false);
    expect(calls[3].input).toBeUndefined();
    expect(a.notes.some((note) => note.kind === "repeat")).toBe(false);
    expect(
      buildMetrics(session).steps.every((s) => s.durationMs === undefined),
    ).toBe(true);
  });

  it("preserves unknown rows and missing usage without guessing", () => {
    const result = parse(
      jsonl([
        header,
        { event: "response", usage: { input: 0 } },
        { event: "new_event", at },
      ]),
    );
    expect(result.session.events[1].usage).toEqual({ input: 0 });
    expect(result.session.events[2]).toMatchObject({
      kind: "unknown",
      raw: { event: "new_event" },
    });
    expect(result.diagnostics[0].line).toBe(3);
    expect(
      parse(jsonl([{ event: "message", role: "assistant", content: "Hi" }]))
        .format,
    ).toBe("chat");
  });
});
