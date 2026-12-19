import { type HistoryRange, historyRanges } from "../../../core/history";
import labels from "./en.json";

export function HistoryRangeControl({
  range,
  onChange,
  short = false,
}: {
  range: HistoryRange;
  onChange: (range: HistoryRange) => void;
  short?: boolean;
}) {
  return (
    <fieldset className="environment-tabs max-w-full flex-wrap" aria-label={labels.range}>
      {Object.entries(historyRanges).map(([key, { label }]) => (
        <button
          type="button"
          key={key}
          aria-pressed={key === range}
          aria-label={label}
          className="panel-control"
          onClick={() => onChange(key as HistoryRange)}
        >
          {short ? key : label}
        </button>
      ))}
    </fieldset>
  );
}
