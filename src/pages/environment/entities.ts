import type { HassEntityStates } from "home-assistant-js-websocket";
import { entityName, stateText } from "../../binding/state";
import { type Layout, placedPoints } from "./layout/model";

export interface EntityRow {
  id: string;
  name: string;
  state?: string;
  placed: boolean;
  missing: boolean;
}

export const filters = {
  all: { label: "All", matches: () => true },
  placed: { label: "Placed", matches: (row: EntityRow) => row.placed },
  unplaced: { label: "Unplaced", matches: (row: EntityRow) => !row.placed },
  missing: { label: "Missing", matches: (row: EntityRow) => row.missing },
};

export type Filter = keyof typeof filters;

export function listEntities(states: HassEntityStates, layout: Layout): EntityRow[] {
  const placed = placedPoints(layout);
  const ids = new Set([...Object.keys(states), ...Object.keys(placed)]);
  return Array.from(ids, (id) => {
    const state = states[id];
    return {
      id,
      name: entityName(id, state),
      state: state ? (stateText(state.state) ?? "Invalid") : undefined,
      placed: Object.hasOwn(placed, id),
      missing: !Object.hasOwn(states, id),
    };
  });
}

export function search(list: EntityRow[], query: string, filter: Filter): EntityRow[] {
  const term = query.trim().toLowerCase();
  return list
    .filter(
      (row) =>
        filters[filter].matches(row) &&
        (row.id.toLowerCase().includes(term) || row.name.toLowerCase().includes(term)),
    )
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}
