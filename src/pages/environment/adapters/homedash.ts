import { type Layout, markerById, type PlanMarker } from "../layout/model";

function extensions(extra: Record<string, unknown>) {
  return Object.keys(extra).length ? { extra } : {};
}

export const layoutFile = "layout.json";

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype
  );
}

function isFraction(value: unknown): value is number {
  return typeof value === "number" && value >= 0 && value <= 1;
}

function isSize(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1;
}

const entityId = /^[a-z0-9_]+\.[a-z0-9_]+$/;
const itemId = /^[a-z0-9-]+$/;
const fileName = /^[A-Za-z0-9_-][A-Za-z0-9._-]*\.[A-Za-z0-9]+$/;

// HomeDash marker IDs and HA entity IDs have disjoint grammars.
export function targetKind(id: string) {
  if (itemId.test(id)) return "marker";
  if (isEntityId(id)) return "member";
  throw new Error(`Invalid layout target: ${id}.`);
}

function isEntityId(id: unknown): id is string {
  return typeof id === "string" && entityId.test(id) && id.length <= 255;
}

export function newMarkerId(layout: Layout, member: string) {
  const base = member.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "marker";
  let id = base;
  for (let n = 2; markerById(layout, id); n++) id = `${base}-${n}`;
  return id;
}

function validateFloorplan(value: unknown): Layout["image"] {
  if (!isPlainObject(value) || typeof value.file !== "string" || !fileName.test(value.file)) {
    throw new Error("floorplan.file must name an image file in the data folder.");
  }
  if (!isSize(value.width) || !isSize(value.height)) {
    throw new Error("floorplan.width and floorplan.height must be positive whole pixels.");
  }
  const { file, width, height, ...extra } = value;
  return { file, width, height, ...extensions(extra) };
}

function validateItem(value: unknown, index: number): PlanMarker {
  if (!isPlainObject(value) || typeof value.id !== "string" || !itemId.test(value.id)) {
    throw new Error(`items[${index}]: id must use a-z, 0-9 and -.`);
  }
  const { id, name, x, y, refs, ...extra } = value;
  if (name !== null && (typeof name !== "string" || !name.trim())) {
    throw new Error(`${id}: name must be null or a non-empty string.`);
  }
  if (!isFraction(x) || !isFraction(y)) {
    throw new Error(`${id}: x and y must be numbers between 0 and 1.`);
  }
  if (!Array.isArray(refs) || !refs.length) {
    throw new Error(`${id}: refs must list at least one entity.`);
  }
  for (const ref of refs) {
    if (!isEntityId(ref)) throw new Error(`Invalid entity ID: ${ref}.`);
  }
  return {
    id,
    name,
    position: { x, y },
    members: refs as [string, ...string[]],
    ...extensions(extra),
  };
}

// validate checks a layout against homedash.layout, plus the panel's own
// rule that every ref is a Home Assistant entity ID.
export function validate(layout: unknown): Layout {
  if (!isPlainObject(layout)) throw new Error("A layout must be an object.");
  const floorplan = validateFloorplan(layout.floorplan);
  if (!Array.isArray(layout.items)) throw new Error("items must be an array of markers.");
  const items = layout.items.map(validateItem);
  const ids = new Set<string>();
  const placed = new Set<string>();
  for (const item of items) {
    if (ids.has(item.id)) throw new Error(`${item.id}: marker ID is used twice.`);
    ids.add(item.id);
    for (const ref of item.members) {
      if (placed.has(ref)) throw new Error(`${ref}: entity is already placed.`);
      placed.add(ref);
    }
  }
  const { floorplan: _image, items: _markers, ...extra } = layout;
  return { image: floorplan, markers: items, ...extensions(extra) };
}

export function exportLayout(layout: Layout) {
  const { file, width, height, extra } = layout.image;
  const doc = {
    ...layout.extra,
    floorplan: { ...extra, file, width, height },
    items: layout.markers.map(({ id, name, position: { x, y }, members, extra }) => ({
      ...extra,
      id,
      name,
      x,
      y,
      refs: members,
    })),
  };
  validate(doc);
  return `${JSON.stringify(doc, null, 2)}\n`;
}
