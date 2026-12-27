import { oneOf } from "../../core/record";
import type { Field } from "./model";

export type Column = Exclude<Field, "name"> | "state";

/** The columns besides the name, in the order they are shown. */
export const optionalColumns = [
  "area",
  "labels",
  "state",
  "integration",
  "device",
  "floor",
  "type",
  "category",
  "status",
] as const satisfies readonly Column[];

export const defaultColumns: readonly Column[] = ["area", "labels", "state"];
export const sortColumns = ["name", ...optionalColumns] as const;
export type SortColumn = (typeof sortColumns)[number];

const isColumn = oneOf<Column>(optionalColumns);

/** The known ones of the saved columns; under its device an entity need not name it. */
export function shownColumns(saved: readonly string[], tree: boolean): readonly Column[] {
  return saved.filter(isColumn).filter((column) => !(tree && column === "device"));
}
