import type { ReactNode } from "react";
import type { LabelRegistryEntry } from "../../core/registry";
import { fill } from "../../core/text";
import type { Checked } from "../../theme/Checkbox";
import { LabelChip } from "../../theme/LabelChip";
import text from "./en.json";
import { LabelPicker } from "./LabelPicker";
import { Popover } from "./Popover";
import type { Manager, Targets } from "./use-manager";

/** Names shown before the rest is counted; a row keeps one line. */
const shownLabels = 2;

export function LabelChips({ labels }: { labels: readonly LabelRegistryEntry[] }) {
  const more = labels.length - shownLabels;
  return (
    <>
      {labels.slice(0, shownLabels).map(({ id, name, color }) => (
        <LabelChip key={id} name={name} color={color} />
      ))}
      {more > 0 && <span className="label-chip border-dashed text-muted">+{more}</span>}
    </>
  );
}

/** A button that chooses the labels of devices and entities, those of one row or of the selection. */
export function ItemLabels({
  targets,
  manager,
  className,
  title,
  children,
}: {
  targets: Targets;
  manager: Manager;
  className: string;
  title?: string;
  children: ReactNode;
}) {
  const items = [...targets.devices, ...targets.entities].filter(({ settable }) => settable);
  const label =
    items.length === 1
      ? fill(text.labelsOf, { name: items[0].name })
      : fill(text.labelsOfMany, { count: items.length });
  const refusal = targets.devices.length ? manager.deviceRefusal : text.cannotLabel;
  function checked(id: string): Checked {
    const having = items.filter(({ labelIds }) => labelIds.includes(id)).length;
    return having === 0 ? false : having === items.length || "mixed";
  }
  return (
    <Popover
      {...{ className, label }}
      title={items.length ? title : refusal}
      disabled={!items.length}
      trigger={children}
    >
      <LabelPicker
        title={label}
        note={text.savedLater}
        options={manager.options}
        checked={checked}
        onChange={(id, on) => manager.setLabel(targets, id, on)}
      />
    </Popover>
  );
}
