// Public layout boundary for the page and contract tests.
export { exportLayout, layoutFile, validate } from "./adapters/homedash";
export { markerAt, toFraction } from "./layout/geometry";
export { floorPins, type Layout, placedPoints, withImageSize } from "./layout/model";

import { newMarkerId, targetKind } from "./adapters/homedash";
import type { Point } from "./layout/geometry";
import type { Layout } from "./layout/model";
import {
  moveMarker,
  type PlaceMember,
  placeMember,
  removeMarker,
  removeMember,
} from "./layout/operations";

export const placeEntity: PlaceMember = (layout, member, position, split = false) =>
  placeMember(layout, member, position, split, newMarkerId);

// The public string API resolves references once, before invoking typed operations.
export function place(layout: Layout, id: string, position: Point) {
  return targetKind(id) === "marker"
    ? moveMarker(layout, id, position)
    : placeEntity(layout, id, position);
}

export function remove(layout: Layout, id: string) {
  return targetKind(id) === "marker" ? removeMarker(layout, id) : removeMember(layout, id);
}
