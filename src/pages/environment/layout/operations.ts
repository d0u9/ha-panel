import type { Point } from "./geometry";
import { type Layout, markerById, markerForMember, type PlanMarker } from "./model";

function update(
  layout: Layout,
  id: string,
  changes: Partial<Pick<PlanMarker, "name" | "position" | "members">>,
): Layout {
  return {
    ...layout,
    markers: layout.markers.map((marker) =>
      marker.id === id ? { ...marker, ...changes } : marker,
    ),
  };
}

export type PlaceMember = (
  layout: Layout,
  member: string,
  position: Point,
  split?: boolean,
) => Layout;

// Moving a placed entity keeps its siblings unless the editor requests a split.
export function placeMember(
  layout: Layout,
  member: string,
  position: Point,
  split: boolean,
  createId: (layout: Layout, member: string) => string,
): Layout {
  const source = markerForMember(layout, member);
  if (source && (!split || source.members.length === 1))
    return moveMarker(layout, source.id, position);
  const base = source ? removeMember(layout, member) : layout;
  const id = createId(base, member);
  return { ...base, markers: [...base.markers, { id, name: null, position, members: [member] }] };
}

export function moveMarker(layout: Layout, id: string, position: Point) {
  return update(layout, id, { position });
}

export function renameMarker(layout: Layout, id: string, name: string) {
  return update(layout, id, { name: name.trim() || null });
}

export function removeMarker(layout: Layout, id: string): Layout {
  return { ...layout, markers: layout.markers.filter((marker) => marker.id !== id) };
}

export function removeMember(layout: Layout, member: string): Layout {
  const marker = markerForMember(layout, member);
  if (!marker) return layout;
  const [first, ...rest] = marker.members.filter((value) => value !== member);
  return first === undefined
    ? removeMarker(layout, marker.id)
    : update(layout, marker.id, { members: [first, ...rest] });
}

// Adding an existing member transfers it atomically, including the last member.
export function addMember(layout: Layout, id: string, member: string) {
  const target = markerById(layout, id);
  if (!target || target.members.includes(member)) return layout;
  return update(removeMember(layout, member), id, { members: [...target.members, member] });
}

export function replaceMember(layout: Layout, member: string, next: string) {
  const source = markerForMember(layout, member);
  if (!source || markerForMember(layout, next)) return layout;
  const members: [string, ...string[]] = [...source.members];
  members[members.indexOf(member)] = next;
  return update(layout, source.id, { members });
}

function reorder<T>(values: T[], from: number, to: number) {
  if (!Number.isInteger(to) || from < 0 || to < 0 || to >= values.length) return;
  const [item] = values.splice(from, 1);
  values.splice(to, 0, item);
}

export function reorderMembers(layout: Layout, member: string, to: number) {
  const marker = markerForMember(layout, member);
  if (!marker) return layout;
  const members: [string, ...string[]] = [...marker.members];
  reorder(members, members.indexOf(member), to);
  return update(layout, marker.id, { members });
}

export function reorderMarkers(layout: Layout, id: string, to: number) {
  const markers = [...layout.markers];
  reorder(
    markers,
    markers.findIndex((marker) => marker.id === id),
    to,
  );
  return { ...layout, markers };
}
