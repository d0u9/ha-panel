import { X } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { type HistoryRange, historyRanges } from "../../../core/history";
import type { HistoryTarget } from "./HistoryContent";
import { HistoryPlots } from "./HistoryPlots";

export function HistoryDialog({ target, onClose }: { target: HistoryTarget; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [range, setRange] = useState<HistoryRange>("24h");
  const title = `${target.name} history`;

  useLayoutEffect(() => {
    dialog.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={heading}
      onClose={onClose}
      className="history-dialog fixed inset-0 m-auto max-h-[85dvh] w-[min(680px,calc(100%-2rem))] overflow-auto rounded-3xl border border-divider bg-surface p-4 text-content sm:p-6"
    >
      <header className="mb-4 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 id={heading} className="wrap-anywhere text-xl font-semibold tracking-tight">
            {title}
          </h2>
          {target.ids.length === 1 && (
            <p className="wrap-anywhere text-xs text-muted">{target.ids[0]}</p>
          )}
        </div>
        <button
          type="button"
          className="panel-control size-9 shrink-0 p-0"
          aria-label="Close history"
          onClick={() => dialog.current?.close()}
        >
          <X size={17} aria-hidden="true" />
        </button>
      </header>
      <fieldset className="environment-tabs mb-4 max-w-full flex-wrap" aria-label="History range">
        {Object.entries(historyRanges).map(([key, { label }]) => (
          <button
            type="button"
            key={key}
            aria-pressed={key === range}
            className="panel-control"
            onClick={() => setRange(key as HistoryRange)}
          >
            {label}
          </button>
        ))}
      </fieldset>
      <HistoryPlots key={range} target={target} range={range} />
    </dialog>
  );
}
