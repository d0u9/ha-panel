import { X } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { defaultHistoryRange } from "../../../core/history";
import { fill } from "../../../core/text";
import labels from "./en.json";
import type { HistoryTarget } from "./HistoryContent";
import { HistoryPlots } from "./HistoryPlots";
import { HistoryRangeControl } from "./HistoryRangeControl";

export function HistoryDialog({ target, onClose }: { target: HistoryTarget; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [range, setRange] = useState(defaultHistoryRange);
  const title = fill(labels.title, { name: target.name });

  useLayoutEffect(() => {
    dialog.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={heading}
      onClose={onClose}
      className="history-dialog fixed inset-0 m-auto max-h-[85dvh] w-[min(680px,calc(100%-2rem))] overflow-auto border border-divider bg-surface p-4 text-content sm:p-6"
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
          aria-label={labels.close}
          onClick={() => dialog.current?.close()}
        >
          <X size={17} aria-hidden="true" />
        </button>
      </header>
      <div className="mb-4">
        <HistoryRangeControl range={range} onChange={setRange} />
      </div>
      <HistoryPlots key={range} target={target} range={range} />
    </dialog>
  );
}
