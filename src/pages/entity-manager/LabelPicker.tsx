import { useEffect, useRef, useState } from "react";
import { compareNamed } from "../../core/reference";
import type { LabelRegistryEntry } from "../../core/registry";
import { LabelChip } from "../../theme/LabelChip";
import text from "./en.json";

export type Checked = boolean | "mixed";

export interface LabelOption extends LabelRegistryEntry {
  /** How many devices and entities have it. */
  uses: number;
}

function CheckOption({
  name,
  color,
  checked,
  uses,
  onChange,
}: {
  name: string;
  color?: string;
  checked: Checked;
  uses?: number;
  onChange: (on: boolean) => void;
}) {
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (box.current) box.current.indeterminate = checked === "mixed";
  }, [checked]);
  return (
    <label className="panel-option">
      <input
        ref={box}
        type="checkbox"
        checked={checked === true}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="min-w-0 flex-1 truncate" title={name}>
        {uses === undefined ? name : <LabelChip name={name} color={color} />}
      </span>
      {uses !== undefined && (
        <span className="text-xs text-muted tabular-nums" title={text.uses}>
          {uses}
        </span>
      )}
    </label>
  );
}

function ordered(options: readonly LabelOption[], checked: (id: string) => Checked) {
  return [...options]
    .sort((a, b) => Number(!checked(a.id)) - Number(!checked(b.id)) || compareNamed(a, b))
    .map(({ id }) => id);
}

/**
 * Chooses among all labels, for one row, several or a filter. Chosen ones come first; the order stays while
 * the list is open, so that nothing moves under the pointer.
 */
export function LabelPicker({
  title,
  note,
  options,
  checked,
  onChange,
  none,
}: {
  title: string;
  note?: string;
  options: readonly LabelOption[];
  checked: (id: string) => Checked;
  onChange: (id: string, on: boolean) => void;
  none?: { checked: boolean; onChange: (on: boolean) => void };
}) {
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState(() => ordered(options, checked));
  const byId = new Map(options.map((option) => [option.id, option]));
  const shown = order
    .flatMap((id) => byId.get(id) ?? [])
    .filter(({ name }) => name.toLowerCase().includes(query.toLowerCase()));
  function search(next: string) {
    if (query && !next) setOrder(ordered(options, checked));
    setQuery(next);
  }
  return (
    <>
      <div className="grid gap-2 border-b border-divider p-3">
        <h2 className="wrap-anywhere text-control font-semibold">{title}</h2>
        <input
          // biome-ignore lint/a11y/noAutofocus: the user opened this list to search it
          autoFocus
          type="search"
          className="panel-control w-full"
          placeholder={text.searchLabels}
          aria-label={text.searchLabels}
          value={query}
          onChange={(event) => search(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && shown[0])
              onChange(shown[0].id, checked(shown[0].id) !== true);
          }}
        />
      </div>
      <div className="max-h-80 overflow-auto p-1">
        {none && !query && <CheckOption name={text.noLabel} {...none} />}
        {shown.map(({ id, name, color, uses }) => (
          <CheckOption
            key={id}
            {...{ name, color, uses }}
            checked={checked(id)}
            onChange={(on) => onChange(id, on)}
          />
        ))}
        {!shown.length && <p className="p-3 text-control text-muted">{text.noSuchLabel}</p>}
      </div>
      {note && <p className="border-t border-divider px-3 py-2 text-xs text-muted">{note}</p>}
    </>
  );
}
