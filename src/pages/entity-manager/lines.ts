import { groupBy } from "../../core/group";
import { type SortState, sortBy } from "../../theme/sort";
import type { SortColumn } from "./columns";
import { type DeviceRow, deviceValue } from "./devices";
import text from "./en.json";
import { type EntityRow, type Field, facetValues, matchingRows } from "./model";

export interface LabelFilter {
  ids: readonly string[];
  none: boolean;
}

export const noFilter: LabelFilter = { ids: [], none: false };

interface Shown {
  search: string;
  facet: string;
  labels: LabelFilter;
  sort: SortState<SortColumn>;
}

/** One line of the table; `within` holds the keys of the lines it folds away under. */
interface Line {
  key: string;
  within: readonly string[];
}
export interface DeviceLine extends Line {
  kind: "device";
  row: DeviceRow;
  entities: readonly EntityRow[];
  total: number;
  folds: boolean;
}
export interface EntityLine extends Line {
  kind: "entity";
  row: EntityRow;
  title: string;
}
export interface GroupLine extends Line {
  kind: "group";
  name: string;
  count: number;
}
export type TableLine = DeviceLine | EntityLine | GroupLine;

/** Whether something has any of the chosen labels of its own, or none where that is chosen. */
export function hasLabel(labelIds: readonly string[], { ids, none }: LabelFilter) {
  if (!ids.length && !none) return true;
  return (none && !labelIds.length) || labelIds.some((id) => ids.includes(id));
}

/** An entity's name without that of the device it stands under. */
export function nameWithin(name: string, device: string) {
  return name.startsWith(`${device} `) ? name.slice(device.length + 1) : name;
}

function matchingEntities(rows: readonly EntityRow[], shown: Shown) {
  const found = matchingRows(rows, shown.search, shown.facet);
  return sortBy(
    found.filter((row) => hasLabel(row.labelIds, shown.labels)),
    shown.sort,
    (row, column) => row[column],
  );
}

function matchesDevice(row: DeviceRow, { search, facet, labels }: Shown) {
  const query = search.toLowerCase();
  const texts = [row.name, row.description, row.area, row.integration, ...row.tags];
  return (
    // A facet is about entities; a device then only stands above those it has.
    !facet &&
    hasLabel(row.labelIds, labels) &&
    texts.some((value) => value.toLowerCase().includes(query))
  );
}

function entityLine(row: EntityRow, within: readonly string[], device?: string): EntityLine {
  return {
    kind: "entity",
    // An entity with two labels stands in both groups.
    key: [...within.slice(-1), row.key].join("/"),
    within,
    row,
    title: device ? nameWithin(row.name, device) : row.name,
  };
}

function group(name: string, rows: readonly EntityRow[]): TableLine[] {
  const key = `group/${name}`;
  return [
    { kind: "group", key, within: [], name, count: rows.length },
    ...rows.map((row) => entityLine(row, [key])),
  ];
}

/** Devices with their entities and child devices below them, then the entities without a device. */
export function deviceLines(
  devices: readonly DeviceRow[],
  rows: readonly EntityRow[],
  shown: Shown,
): TableLine[] {
  const ids = new Set(devices.map(({ id }) => id));
  const known = (id?: string) => (id !== undefined && ids.has(id) ? id : undefined);
  const all = groupBy(rows, (row) => known(row.deviceId));
  const matching = groupBy(matchingEntities(rows, shown), (row) => known(row.deviceId));
  const sorted = sortBy(devices, shown.sort, (row, column) => deviceValue(row, column));
  const children = groupBy(sorted, ({ id, device: { parentId } }) =>
    parentId === id ? undefined : known(parentId),
  );
  function lines(row: DeviceRow, within: readonly string[]): TableLine[] {
    const entities = matching.get(row.id) ?? [];
    const inside = [...within, row.key];
    const below = [
      ...entities.map((entity) => entityLine(entity, inside, row.name)),
      // Home Assistant nests one level; a loop in bad data ends here.
      ...(within.length ? [] : (children.get(row.id) ?? []).flatMap((one) => lines(one, inside))),
    ];
    if (!below.length && !matchesDevice(row, shown)) return [];
    const total = all.get(row.id)?.length ?? 0;
    const folds = below.length > 0;
    return [{ kind: "device", key: row.key, within, row, entities, total, folds }, ...below];
  }
  const alone = matching.get(undefined);
  return [
    ...(children.get(undefined) ?? []).flatMap((row) => lines(row, [])),
    ...(alone ? group(text.noDevice, alone) : []),
  ];
}

/** Entities only, in groups by the values of a field if one is given. */
export function entityLines(
  rows: readonly EntityRow[],
  shown: Shown,
  field: Field | "",
): TableLine[] {
  const found = matchingEntities(rows, shown);
  if (!field) return found.map((row) => entityLine(row, []));
  const values = Array.from(new Set(found.flatMap((row) => facetValues(row, field))));
  return sortBy(values, { key: "", direction: "ascending" }, (value) => value).flatMap((value) =>
    group(
      value,
      found.filter((row) => facetValues(row, field).includes(value)),
    ),
  );
}
