import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import labels from "./en.json";
import { nextSort, type SortState } from "./sort";

/** The one column header control: a column's label that sorts the table by it. */
export function SortButton<K extends string>({
  label,
  column,
  sort,
  onSort,
  announce = false,
}: {
  label: string;
  column: K;
  sort: SortState<K>;
  onSort: (next: SortState<K>) => void;
  /** Say the direction in the button, where no table header can carry `ariaSort`. */
  announce?: boolean;
}) {
  const active = sort.key === column;
  const Icon = !active ? ArrowUpDown : sort.direction === "ascending" ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      className="panel-sort"
      data-active={active || undefined}
      onClick={() => onSort(nextSort(sort, column))}
    >
      {label}
      <Icon size={13} aria-hidden="true" />
      {announce && active && <span className="sr-only">, {labels[sort.direction]}</span>}
    </button>
  );
}

/** aria-sort for the header cell that holds a SortButton. */
export function ariaSort<K extends string>(sort: SortState<K>, column: K) {
  return sort.key === column ? sort.direction : undefined;
}
