import type { Point, Size } from "./geometry";

export interface PlanImage extends Size {
  readonly file: string;
}

// Opaque authored attributes travel with their owner through edits.
interface Extensible {
  readonly extra?: Readonly<Record<string, unknown>>;
}

export interface PlanMarker extends Extensible {
  readonly id: string;
  readonly name: string | null;
  readonly position: Point;
  readonly members: readonly [string, ...string[]];
}

export interface Layout extends Extensible {
  readonly image: PlanImage & Extensible;
  readonly markers: readonly PlanMarker[];
}

export function markerById(layout: Layout, id: string) {
  return layout.markers.find((marker) => marker.id === id);
}

export function markerForMember(layout: Layout, member: string) {
  return layout.markers.find((marker) => marker.members.includes(member));
}

export function markerDisplayName(name: string | null | undefined, primaryName: string) {
  return name ?? primaryName;
}

export function floorPins(layout: Layout) {
  return layout.markers.map(({ id, name, position, members }) => ({
    id,
    point: position,
    ...(name !== null && { name }),
    primary: members[0],
    members,
  }));
}

export function placedPoints(layout: Layout) {
  return Object.fromEntries(
    layout.markers.flatMap(({ position, members }) =>
      members.map((member) => [member, position] as const),
    ),
  );
}

export function withImageSize(layout: Layout, width: number, height: number): Layout {
  if (layout.image.width === width && layout.image.height === height) return layout;
  return { ...layout, image: { ...layout.image, width, height } };
}

export function sameLayout(a: Layout, b: Layout) {
  return (
    a === b ||
    (a.image === b.image &&
      a.markers.length === b.markers.length &&
      a.markers.every((marker, i) => {
        const other = b.markers[i];
        return (
          marker === other ||
          (marker.id === other.id &&
            marker.name === other.name &&
            marker.extra === other.extra &&
            marker.position.x === other.position.x &&
            marker.position.y === other.position.y &&
            marker.members.length === other.members.length &&
            marker.members.every((member, j) => member === other.members[j]))
        );
      }))
  );
}

export function drawOrder(layout: Layout, id: string) {
  return {
    index: layout.markers.findIndex((marker) => marker.id === id),
    last: layout.markers.length - 1,
  };
}
