import { useState } from "react";
import { isFlag, isRecord, isText, oneOf } from "../../core/record";
import { useViewState } from "../../core/view-state";
import { useSort } from "../../theme/sort";
import { type SortColumn, sortColumns } from "./columns";
import { deviceLines, entityLines, type LabelFilter, noFilter } from "./lines";
import { type Field, fields } from "./model";
import type { Manager, Targets } from "./use-manager";

const isGroup = oneOf<Field | "">(["", ...fields]);
const isKeys = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every(isText);
const isFilter = (value: unknown): value is LabelFilter =>
  isRecord(value) && isKeys(value.ids) && isFlag(value.none);
const nothing: readonly string[] = [];

const toggled = (keys: readonly string[], key: string, on: boolean) =>
  on ? Array.from(new Set([...keys, key])) : keys.filter((other) => other !== key);

/** What of the devices and entities is shown, folded and selected. */
export function useTableView({ rows, devices }: Manager) {
  const [search, setSearch] = useViewState("entity-manager/search", "", isText);
  const [sort, setSort] = useSort<SortColumn>("entity-manager", sortColumns);
  const [group, setGroup] = useViewState<Field | "">("entity-manager/group", "device", isGroup);
  const [facet, setFacet] = useViewState("entity-manager/filter", "", isText);
  const [labels, setLabels] = useViewState("entity-manager/labels", noFilter, isFilter);
  const [folded, setFolded] = useViewState("entity-manager/folded", nothing, isKeys);
  const [selected, setSelected] = useState(nothing);
  const shown = { search, facet, labels, sort };
  const tree = group === "device";
  const lines = tree ? deviceLines(devices, rows, shown) : entityLines(rows, shown, group);
  const present = new Set(lines.flatMap((line) => (line.kind === "group" ? [] : [line.row.key])));
  const kept = selected.filter((key) => present.has(key));
  // What a filter hides is no longer selected, so that no change reaches a row out of sight.
  if (kept.length !== selected.length) setSelected(kept);
  const chosen = new Set(kept);
  const selection: Targets = {
    devices: devices.filter(({ key }) => chosen.has(key)),
    entities: rows.filter(({ key }) => chosen.has(key)),
  };
  const folds = lines.flatMap((line) =>
    line.kind === "group" || (line.kind === "device" && line.folds) ? [line.key] : [],
  );
  return {
    ...{ search, setSearch, sort, setSort, group, setGroup, facet, setFacet, labels, setLabels },
    tree,
    lines: lines.filter(({ within }) => !within.some((key) => folded.includes(key))),
    empty: !lines.length,
    folded: (key: string) => folded.includes(key),
    fold: (key: string, on: boolean) => setFolded(toggled(folded, key, on)),
    allFolded: folds.length > 0 && folds.every((key) => folded.includes(key)),
    foldAll: (on: boolean) => setFolded(on ? folds : nothing),
    selection,
    selected: (key: string) => chosen.has(key),
    present: present.size,
    select: (keys: readonly string[], on: boolean) =>
      setSelected(keys.reduce((next, key) => toggled(next, key, on), kept)),
    selectAll: (on: boolean) => setSelected(on ? Array.from(present) : nothing),
  };
}

export type TableView = ReturnType<typeof useTableView>;
