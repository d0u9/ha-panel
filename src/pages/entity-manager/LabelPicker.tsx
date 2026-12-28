import { type ReactNode, useState } from "react";
import { compareNamed } from "../../core/reference";
import type { LabelRegistryEntry } from "../../core/registry";
import { Checkbox, type Checked } from "../../theme/Checkbox";
import { LabelChip } from "../../theme/LabelChip";
import text from "./en.json";

export interface LabelOption extends LabelRegistryEntry {
  /** How many devices and entities have it. */
  uses: number;
}

function CheckOption({
  title,
  uses,
  checked,
  onCheck,
  children = title,
}: {
  title: string;
  uses?: number;
  checked: Checked;
  onCheck: (on: boolean) => void;
  children?: ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: Checkbox is the control
    <label className="panel-option">
      <Checkbox checked={checked} onCheck={onCheck} />
      <span className="min-w-0 flex-1 truncate" title={title}>
        {children}
      </span>
      {uses !== undefined && (
        <span className="text-xs text-muted tabular-nums" title={text.uses}>
          {uses}
        </span>
      )}
    </label>
  );
}

function Search({
  query,
  search,
  accept,
}: {
  query: string;
  search: (query: string) => void;
  accept: () => void;
}) {
  return (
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
        if (event.key === "Enter") accept();
      }}
    />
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
        <Search
          query={query}
          search={search}
          accept={() => shown[0] && onChange(shown[0].id, checked(shown[0].id) !== true)}
        />
      </div>
      <div className="max-h-80 overflow-auto p-1">
        {none && !query && (
          <CheckOption title={text.noLabel} checked={none.checked} onCheck={none.onChange} />
        )}
        {shown.map(({ id, name, color, uses }) => (
          <CheckOption
            key={id}
            {...{ title: name, uses }}
            checked={checked(id)}
            onCheck={(on) => onChange(id, on)}
          >
            <LabelChip name={name} color={color} />
          </CheckOption>
        ))}
        {!shown.length && <p className="p-3 text-control text-muted">{text.noSuchLabel}</p>}
      </div>
      {note && <p className="border-t border-divider px-3 py-2 text-xs text-muted">{note}</p>}
    </>
  );
}
