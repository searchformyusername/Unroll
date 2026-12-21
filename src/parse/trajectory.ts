import type { ParseResult, SessionMeta, Usage } from "./types.ts";
import {
  Builder,
  idOf,
  isObj,
  num,
  str,
  toIso,
  usageFrom,
  usageText,
  type LineRec,
} from "./util.ts";

// In a projected trajectory, input already includes cache reads and writes.
function tokens(value: unknown): Usage | undefined {
  if (!isObj(value)) return;
  return usageFrom({
    input_tokens: value.input,
    output_tokens: value.output,
    cached_tokens: value.cached,
    cache_write_tokens: value.cache_write,
    reasoning_tokens: value.reasoning,
    total_tokens: value.total,
  });
}

/** Schema 1 exports contain action labels, result statuses and selected excerpts. */
export function parseTrajectory(recs: LineRec[], b: Builder): ParseResult {
  const header = recs[0].v;
  const meta: SessionMeta = {
    sourceMetadata: header,
    startedAt: toIso(header.start),
    endedAt: toIso(header.end),
    totalUsage: tokens(header.tokens),
  };
  if (Array.isArray(header.models))
    meta.model =
      header.models.filter((v) => typeof v === "string").join(", ") ||
      undefined;
  b.push({
    id: "trajectory",
    kind: "meta",
    actor: "system",
    name: "Trajectory summary",
    text: [
      str(header.summary) || str(header.name),
      [
        str(header.agent),
        str(header.role),
        num(header.responses) !== undefined && `${header.responses} responses`,
        num(header.tools) !== undefined && `${header.tools} tool calls`,
      ]
        .filter(Boolean)
        .join(" · "),
      "This export contains selected excerpts, action labels and result statuses. Full prompts and tool output are unavailable.",
    ]
      .filter(Boolean)
      .join("\n\n"),
    raw: header,
  });

  let turn = 0;
  for (let i = 1; i < recs.length; i++) {
    const { v, line } = recs[i];
    const id = `event-${i}`;
    const base = { id, ts: toIso(v.at), raw: v };
    switch (v.event) {
      case "turn":
        b.push({
          ...base,
          actor: "system",
          kind: "meta",
          name: "Turn",
          text: `Turn ${++turn}`,
        });
        break;
      case "response": {
        const usage = tokens(v.usage);
        const text = [str(v.model), str(v.effort), usage && usageText(usage)]
          .filter(Boolean)
          .join(" · ");
        b.push({
          ...base,
          actor: "assistant",
          responseId: id,
          kind: usage ? "usage" : "meta",
          name: "Response",
          text,
          usage,
        });
        break;
      }
      case "tool": {
        const actions = Array.isArray(v.actions)
          ? v.actions.filter((a) => typeof a === "string").join(", ")
          : str(v.actions);
        b.push({
          ...base,
          actor: "assistant",
          kind: "tool_call",
          name: str(v.tool),
          callId: id,
          input: actions || undefined,
        });
        if (v.result != null)
          b.push({
            ...base,
            id: id + "-result",
            actor: "tool",
            kind: "tool_result",
            callId: id,
            output: v.result,
            isError: v.result === "error" || undefined,
          });
        break;
      }
      case "message":
      case "commentary":
      case "final_answer": {
        const name =
          v.event === "final_answer"
            ? "Final answer"
            : v.event === "commentary"
              ? "Commentary"
              : "Message";
        const text = str(v.assistant_excerpt);
        if (text?.trim())
          b.push({ ...base, actor: "assistant", kind: "message", name, text });
        else
          b.push({
            ...base,
            actor: "system",
            kind: "meta",
            name,
            text: "No excerpt included.",
          });
        break;
      }
      default:
        b.diag(
          "Unrecognized trajectory event. See the source record for details.",
          line,
        );
        b.push({
          ...base,
          actor: "system",
          kind: "unknown",
          name: str(v.event),
        });
    }
  }
  return b.finish("trajectory", idOf(header.id), meta);
}
