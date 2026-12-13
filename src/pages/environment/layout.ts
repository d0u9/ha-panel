export interface Marker {
  x: number;
  y: number;
}

export interface MarkerGroup extends Marker {
  name: string;
  primary: string;
  additional: readonly string[];
}

export interface Layout {
  floorplan: string;
  markers: Readonly<Record<string, Marker>>;
  groups?: Readonly<Record<string, MarkerGroup>>;
}

export const layoutFile = "environment.json";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype
  );
}

function isFraction(value: unknown): value is number {
  return typeof value === "number" && value >= 0 && value <= 1;
}

const entityId = /^[a-z0-9_]+\.[a-z0-9_]+$/;

function validatePoint(id: string, point: unknown): Marker {
  if (!isPlainObject(point) || !isFraction(point.x) || !isFraction(point.y)) {
    throw new Error(`${id}: x and y must be numbers between 0 and 1.`);
  }
  return { x: point.x, y: point.y };
}

function validEntity(value: unknown): value is string {
  return typeof value === "string" && entityId.test(value);
}

export function groupMembers(group: MarkerGroup): readonly string[] {
  return [group.primary, ...group.additional];
}

function validateGroup(id: string, value: unknown): MarkerGroup {
  if (!/^[a-z0-9_-]+$/.test(id)) throw new Error(`Invalid group ID: ${id}.`);
  if (!isPlainObject(value) || typeof value.name !== "string" || !value.name.trim()) {
    throw new Error(`${id}: name must be a non-empty string.`);
  }
  const { name, primary, additional } = value;
  if (
    !validEntity(primary) ||
    !Array.isArray(additional) ||
    !additional.length ||
    !additional.every(validEntity)
  ) {
    throw new Error(`${id}: use a primary entity and at least one additional entity.`);
  }
  return { ...validatePoint(id, value), name, primary, additional };
}

function validateGroups(value: unknown, markers: Layout["markers"]): Layout["groups"] {
  if (value === undefined) return;
  if (!isPlainObject(value)) throw new Error("groups must be an object keyed by group ID.");
  const assigned = new Set(Object.keys(markers));
  return Object.fromEntries(
    Object.entries(value).map(([id, raw]) => {
      const group = validateGroup(id, raw);
      for (const member of groupMembers(group)) {
        if (assigned.has(member)) throw new Error(`${member}: entity is already placed.`);
        assigned.add(member);
      }
      return [id, group];
    }),
  );
}

export function validate(layout: unknown): Layout {
  if (!isPlainObject(layout) || typeof layout.floorplan !== "string" || !layout.floorplan.trim()) {
    throw new Error("floorplan must be a non-empty string.");
  }
  if (/[\\/]/.test(layout.floorplan) || [".", ".."].includes(layout.floorplan)) {
    throw new Error("floorplan must name a file in the data folder.");
  }
  if (!isPlainObject(layout.markers)) {
    throw new Error("markers must be an object keyed by entity ID.");
  }
  const markers = Object.fromEntries(
    Object.entries(layout.markers).map(([id, point]) => {
      if (!validEntity(id)) throw new Error(`Invalid entity ID: ${id}.`);
      return [id, validatePoint(id, point)];
    }),
  );
  const groups = validateGroups(layout.groups, markers);
  return { floorplan: layout.floorplan, markers, ...(groups && { groups }) };
}

export interface FloorPin {
  id: string;
  point: Marker;
  name?: string;
  primary: string;
  members: readonly string[];
}

export function floorPins(layout: Layout): FloorPin[] {
  return [
    ...Object.entries(layout.markers).map(([id, point]) => ({
      id,
      point,
      primary: id,
      members: [id],
    })),
    ...Object.entries(layout.groups ?? {}).map(([id, group]) => ({
      id,
      point: { x: group.x, y: group.y },
      name: group.name,
      primary: group.primary,
      members: groupMembers(group),
    })),
  ];
}

export function placedPoints(layout: Layout): Readonly<Record<string, Marker>> {
  return Object.fromEntries(
    floorPins(layout).flatMap(({ point, members }) => members.map((member) => [member, point])),
  );
}

function pinFor(layout: Layout, id: string) {
  return floorPins(layout).find((pin) => pin.id === id || pin.members.includes(id));
}

export function place(layout: Layout, id: string, point: Marker): Layout {
  const pin = pinFor(layout, id);
  if (pin && pin.members.length > 1) {
    const groups = layout.groups ?? {};
    return { ...layout, groups: { ...groups, [pin.id]: { ...groups[pin.id], ...point } } };
  }
  return { ...layout, markers: { ...layout.markers, [id]: point } };
}

export function remove(layout: Layout, id: string): Layout {
  const pin = pinFor(layout, id);
  if (pin && pin.members.length > 1) {
    const groups = { ...layout.groups };
    delete groups[pin.id];
    const [primary, ...additional] = pin.members.filter((member) => member !== id);
    if (id === pin.id) return { ...layout, groups };
    if (!additional.length) {
      return {
        ...layout,
        groups,
        markers: { ...layout.markers, [primary]: { x: pin.point.x, y: pin.point.y } },
      };
    }
    return {
      ...layout,
      groups: {
        ...groups,
        [pin.id]: {
          ...layout.groups?.[pin.id],
          ...pin.point,
          name: pin.name ?? primary,
          primary,
          additional,
        },
      },
    };
  }
  const markers = { ...layout.markers };
  delete markers[id];
  return { ...layout, markers };
}

export function toFraction(
  rect: Pick<DOMRectReadOnly, "left" | "top" | "width" | "height">,
  clientX: number,
  clientY: number,
): Marker {
  return {
    x: roundedFraction((clientX - rect.left) / rect.width),
    y: roundedFraction((clientY - rect.top) / rect.height),
  };
}

export function roundedFraction(value: number): number {
  return Math.round(Math.max(0, Math.min(1, value)) * 10_000) / 10_000;
}

function sortEntries<T>(entries: Readonly<Record<string, T>>) {
  return Object.fromEntries(
    Object.keys(entries)
      .sort()
      .map((id) => [id, entries[id]]),
  );
}

export function exportLayout(layout: Layout): string {
  const { floorplan, groups, markers } = layout;
  return `${JSON.stringify(
    {
      floorplan,
      markers: sortEntries(markers),
      ...(groups && { groups: sortEntries(groups) }),
    },
    null,
    2,
  )}\n`;
}
