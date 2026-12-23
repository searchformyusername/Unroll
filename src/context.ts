import type { StepTiming } from "./metrics.ts";

/**
 * How a cell is known to follow a compaction:
 *  'recorded'  the source wrote a compaction marker between the previous cell and this one
 *  'drop'      no marker, but the recorded context fell to DROP_RATIO of the previous cell or less
 */
export type Compaction = "recorded" | "drop";

/** One model call on the main thread, with the context the source recorded for it. */
export interface ContextCell {
  /** StepTiming.key of the step. */
  key: string;
  label: string;
  /** Event to jump to. */
  eventId: string;
  /** Prompt tokens of the call, cached tokens included. */
  tokens: number;
  /** Context of the previous cell. Absent on the first cell. */
  previous?: number;
  compaction?: Compaction;
}

export interface ContextView {
  cells: ContextCell[];
  /** Largest context of any cell. 0 when there are no cells. */
  peak: number;
  /** Cells that follow a compaction, recorded or seen as a drop. */
  compactions: number;
  /** Sub-agent steps with recorded context. Left out: they do not share the main thread's context. */
  sidechainSteps: number;
}

/** A fall to 70% of the previous call or less, with no marker, is shown as a compaction. */
export const DROP_RATIO = 0.7;

/**
 * Context per model call, in order. Only steps whose source recorded prompt tokens become cells;
 * nothing is estimated for the others.
 */
export function buildContext(steps: readonly StepTiming[]): ContextView {
  const cells: ContextCell[] = [];
  let peak = 0;
  let compactions = 0;
  let sidechainSteps = 0;
  let marked = false;
  let previous: number | undefined;
  for (const step of steps) {
    if (step.sidechain) {
      if (step.contextTokens !== undefined) sidechainSteps++;
      continue;
    }
    if (step.compaction) marked = true;
    const tokens = step.contextTokens;
    if (tokens === undefined) continue;
    const cell: ContextCell = {
      key: step.key,
      label: step.label,
      eventId: step.eventId,
      tokens,
    };
    if (previous !== undefined) {
      cell.previous = previous;
      if (marked) cell.compaction = "recorded";
      else if (tokens <= previous * DROP_RATIO) cell.compaction = "drop";
    }
    if (cell.compaction) compactions++;
    if (tokens > peak) peak = tokens;
    marked = false;
    previous = tokens;
    cells.push(cell);
  }
  return { cells, peak, compactions, sidechainSteps };
}

/** Token counts in thousands: 950, 9.6k, 35.7k, 128k, 1,050k. */
export function kTokens(tokens: number): string {
  if (tokens < 1000) return String(Math.round(tokens));
  const k = tokens / 1000;
  if (k < 99.95) return `${k.toFixed(1).replace(/\.0$/, "")}k`;
  return `${Math.round(k).toLocaleString("en-US")}k`;
}
