import { isLabelSize, type LabelSize, labelSizes } from "./display";
import labels from "./en.json";

export function LabelSizeControl({
  value,
  onChange,
}: {
  value: LabelSize;
  onChange: (size: LabelSize) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-control text-muted">
      {labels.labelSize}
      <select
        className="panel-control"
        value={value}
        onChange={(event) => {
          const size = event.currentTarget.value;
          if (isLabelSize(size)) onChange(size);
        }}
      >
        {Object.entries(labelSizes).map(([id, label]) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}
