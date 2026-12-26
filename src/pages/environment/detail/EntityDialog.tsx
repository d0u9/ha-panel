import { X } from "lucide-react";
import { useId, useLayoutEffect, useRef } from "react";
import type { HistoryRange } from "../../../core/history";
import type { HistoryTarget } from "../history/HistoryContent";
import { HistoryPlots } from "../history/HistoryPlots";
import { HistoryRangeControl } from "../history/HistoryRangeControl";
import { DeviceSettings } from "./DeviceSettings";
import { EntityControls } from "./EntityControls";
import labels from "./en.json";

/** The one dialog about entities: what the user can operate above, the recorded history below. */
export function EntityDialog({
  target,
  range,
  onRange,
  onClose,
}: {
  target: HistoryTarget;
  range: HistoryRange;
  onRange: (range: HistoryRange) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const history = useId();

  useLayoutEffect(() => {
    dialog.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={heading}
      onClose={onClose}
      className="entity-dialog fixed inset-0 m-auto max-h-[85dvh] w-[min(680px,calc(100%-2rem))] flex-col overflow-hidden border border-divider bg-surface p-4 text-content open:flex sm:p-6"
    >
      <header className="mb-4 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 id={heading} className="wrap-anywhere text-xl font-semibold tracking-tight">
            {target.name}
          </h2>
          {target.ids.length === 1 && (
            <p className="wrap-anywhere text-xs text-muted">{target.ids[0]}</p>
          )}
        </div>
        <div className="flex shrink-0 gap-2">
          <DeviceSettings ids={target.ids} />
          <button
            type="button"
            className="panel-control size-9 p-0"
            aria-label={labels.close}
            onClick={() => dialog.current?.close()}
          >
            <X size={17} aria-hidden="true" />
          </button>
        </div>
      </header>
      <EntityControls ids={target.ids} />
      <section aria-labelledby={history} className="min-h-0 overflow-auto">
        <h3 id={history} className="mb-2 text-sm font-semibold">
          {labels.history}
        </h3>
        <div className="mb-4">
          <HistoryRangeControl range={range} onChange={onRange} />
        </div>
        <HistoryPlots key={range} target={target} range={range} />
      </section>
    </dialog>
  );
}
