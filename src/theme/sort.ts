/** Column sorting shared by every table: one comparison and one click rule. */
export type SortDirection = "ascending" | "descending";
export type SortState<K extends string> = { key: K; direction: SortDirection };
export type SortValue = string | number | undefined;

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Numbers before text, empty values last; text compares naturally ("item 2" before "item 10"). */
export function compareValues(a: SortValue, b: SortValue) {
  if (a === undefined || b === undefined) return a === b ? 0 : a === undefined ? 1 : -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "number") return -1;
  if (typeof b === "number") return 1;
  return collator.compare(a, b);
}

export function sortBy<T, K extends string>(
  items: readonly T[],
  state: SortState<K>,
  value: (item: T, key: K) => SortValue,
) {
  const sign = state.direction === "ascending" ? 1 : -1;
  return [...items].sort((x, y) => {
    const a = value(x, state.key);
    const b = value(y, state.key);
    const order = compareValues(a, b);
    return a === undefined || b === undefined ? order : sign * order;
  });
}

/** Clicking the sorted column reverses it; another column sorts ascending. */
export function nextSort<K extends string>(state: SortState<K>, key: K): SortState<K> {
  return {
    key,
    direction: state.key === key && state.direction === "ascending" ? "descending" : "ascending",
  };
}
