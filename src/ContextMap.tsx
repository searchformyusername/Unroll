import { useRef, useState } from "react";
import { kTokens, type ContextCell, type ContextView } from "./context";

interface Tip {
  index: number;
  left: number;
  top: number;
  below: boolean;
}

/** Half the widest tooltip, used to keep it inside the grid. */
const TIP_HALF = 96;

function detail(cell: ContextCell): string | undefined {
  if (cell.previous === undefined) return undefined;
  if (cell.compaction === "recorded")
    return `Compacted from ${kTokens(cell.previous)}`;
  if (cell.compaction === "drop")
    return `Dropped from ${kTokens(cell.previous)} · no compaction record`;
  const change = cell.tokens - cell.previous;
  if (change === 0) return "No change from the previous call";
  return `${change > 0 ? "+" : "−"}${kTokens(Math.abs(change))} from the previous call`;
}

const describe = (cell: ContextCell) =>
  [cell.label, `${kTokens(cell.tokens)} context`, detail(cell)]
    .filter(Boolean)
    .join(", ");

/**
 * One cell per model call, shaded by the context the source recorded for it. Cells that follow
 * a compaction are green. Hover or focus shows the size; a click opens the step in the timeline.
 */
export function ContextMap({
  view,
  selectedKey,
  onPick,
}: {
  view: ContextView;
  selectedKey?: string;
  onPick: (eventId: string) => void;
}) {
  const grid = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const { cells, peak } = view;

  if (!cells.length)
    return (
      <div className="reader-section">
        <p className="data-note">
          This trajectory does not record prompt tokens for its model calls, so
          the context held at each step is unavailable.
        </p>
      </div>
    );

  const show = (target: EventTarget | null) => {
    const cell =
      target instanceof Element
        ? target.closest<HTMLElement>("[data-cell]")
        : null;
    const box = grid.current;
    if (!cell || !box) return;
    const center = cell.offsetLeft + cell.offsetWidth / 2;
    const half = Math.min(TIP_HALF, box.clientWidth / 2);
    const below = cell.offsetTop < 64;
    setTip({
      index: Number(cell.dataset.cell),
      left: Math.max(half, Math.min(box.clientWidth - half, center)),
      top: below ? cell.offsetTop + cell.offsetHeight + 7 : cell.offsetTop - 7,
      below,
    });
  };
  const shown = tip ? cells[tip.index] : undefined;
  const last = cells[cells.length - 1];

  return (
    <div className="reader-section">
      <dl className="metric-grid">
        <div className="metric">
          <dt>Peak</dt>
          <dd>{kTokens(peak)}</dd>
        </div>
        <div className="metric">
          <dt>Last call</dt>
          <dd>{kTokens(last.tokens)}</dd>
        </div>
        <div className="metric">
          <dt>Compactions</dt>
          <dd>{view.compactions}</dd>
        </div>
        <div className="metric">
          <dt>Model calls</dt>
          <dd>{cells.length.toLocaleString("en-US")}</dd>
        </div>
      </dl>
      <p className="data-note">
        Prompt tokens recorded for each model call, cached tokens included.
        Select a cell to open its step.
      </p>
      <div
        className="context-grid"
        ref={grid}
        onPointerOver={(e) => show(e.target)}
        onPointerLeave={() => setTip(null)}
        onFocus={(e) => show(e.target)}
        onBlur={() => setTip(null)}
      >
        {cells.map((cell, index) => (
          <button
            key={cell.key}
            data-cell={index}
            className={[
              "context-cell",
              cell.compaction ? "compaction" : "",
              cell.key === selectedKey ? "selected" : "",
            ]
              .filter(Boolean)
              .join(" ")}
            style={{ "--heat": cell.tokens / peak } as React.CSSProperties}
            aria-label={describe(cell)}
            aria-current={cell.key === selectedKey ? "step" : undefined}
            onClick={() => onPick(cell.eventId)}
          />
        ))}
        {tip && shown && (
          <div
            className={`context-tip ${tip.below ? "below" : ""}`}
            style={{ left: tip.left, top: tip.top }}
            role="presentation"
          >
            <span>{shown.label}</span>
            <strong>{kTokens(shown.tokens)} context</strong>
            {detail(shown) && <span>{detail(shown)}</span>}
          </div>
        )}
      </div>
      <div className="context-legend" aria-hidden="true">
        <span>0</span>
        {[0, 0.25, 0.5, 0.75, 1].map((heat) => (
          <i
            key={heat}
            className="context-cell"
            style={{ "--heat": heat } as React.CSSProperties}
          />
        ))}
        <span>{kTokens(peak)}</span>
        <i className="context-cell compaction" />
        <span>After compaction</span>
      </div>
      {view.sidechainSteps > 0 && (
        <p className="data-note">
          {view.sidechainSteps.toLocaleString("en-US")} sub-agent{" "}
          {view.sidechainSteps === 1 ? "call is" : "calls are"} left out. Sub-agents
          hold their own context.
        </p>
      )}
    </div>
  );
}
