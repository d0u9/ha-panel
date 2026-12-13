// The layout is homedash-glance's homedash.layout contract, version 1
// (contracts/homedash/layout). tests/layout-contract.test.ts runs its
// samples and placement vectors against this module.

export interface Marker {
  x: number;
  y: number;
}

export interface Floorplan {
  file: string;
  width: number;
  height: number;
}

// LayoutItem is one map location. refs are Home Assistant entity IDs; the
// first is the primary reading.
export interface LayoutItem extends Marker {
  id: string;
  name: string | null;
  refs: readonly string[];
}

export interface Layout {
  floorplan: Floorplan;
  items: readonly LayoutItem[];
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

function validateFloorplan(value: unknown): Floorplan {
  if (!isPlainObject(value) || typeof value.file !== "string" || !fileName.test(value.file)) {
    throw new Error("floorplan.file must name an image file in the data folder.");
  }
  if (!isSize(value.width) || !isSize(value.height)) {
    throw new Error("floorplan.width and floorplan.height must be positive whole pixels.");
  }
  return { file: value.file, width: value.width, height: value.height };
}

function validateItem(value: unknown, index: number): LayoutItem {
  if (!isPlainObject(value) || typeof value.id !== "string" || !itemId.test(value.id)) {
    throw new Error(`items[${index}]: id must use a-z, 0-9 and -.`);
  }
  const { id, name, x, y, refs } = value;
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
    if (typeof ref !== "string" || !entityId.test(ref))
      throw new Error(`Invalid entity ID: ${ref}.`);
  }
  return { id, name, x, y, refs };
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
    for (const ref of item.refs) {
      if (placed.has(ref)) throw new Error(`${ref}: entity is already placed.`);
      placed.add(ref);
    }
  }
  return { floorplan, items };
}

export interface FloorPin {
  id: string;
  point: Marker;
  name?: string;
  primary: string;
  members: readonly string[];
}

export function floorPins(layout: Layout): FloorPin[] {
  return layout.items.map(({ id, name, x, y, refs }) => ({
    id,
    point: { x, y },
    ...(name !== null && { name }),
    primary: refs[0] as string,
    members: refs,
  }));
}

export function placedPoints(layout: Layout): Readonly<Record<string, Marker>> {
  return Object.fromEntries(
    floorPins(layout).flatMap(({ point, members }) => members.map((member) => [member, point])),
  );
}

// itemFor finds the item with this ID or holding this entity.
function itemFor(layout: Layout, id: string) {
  return layout.items.find((item) => item.id === id || item.refs.includes(id));
}

// newItemId derives a marker ID from an entity ID, unique in layout.
function newItemId(layout: Layout, entity: string): string {
  const base = entity.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const taken = new Set(layout.items.map((item) => item.id));
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}

// place moves the marker holding id (a marker or one of its entities), or
// adds a marker for the entity id.
export function place(layout: Layout, id: string, point: Marker): Layout {
  const found = itemFor(layout, id);
  if (found) {
    return {
      ...layout,
      items: layout.items.map((item) => (item === found ? { ...item, ...point } : item)),
    };
  }
  const added: LayoutItem = { id: newItemId(layout, id), name: null, ...point, refs: [id] };
  return { ...layout, items: [...layout.items, added] };
}

// remove deletes a marker by its ID, or takes one entity off its marker,
// deleting the marker when no entity is left.
export function remove(layout: Layout, id: string): Layout {
  const found = itemFor(layout, id);
  if (!found) return layout;
  const refs = found.id === id ? [] : found.refs.filter((ref) => ref !== id);
  return {
    ...layout,
    items: refs.length
      ? layout.items.map((item) => (item === found ? { ...item, refs } : item))
      : layout.items.filter((item) => item !== found),
  };
}

// withImageSize records the image's natural size, so a replaced image is
// exported with the size the markers were placed on.
export function withImageSize(layout: Layout, width: number, height: number): Layout {
  const { floorplan } = layout;
  if (floorplan.width === width && floorplan.height === height) return layout;
  return { ...layout, floorplan: { ...floorplan, width, height } };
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

interface Size {
  width: number;
  height: number;
}

// markerAt is where a marker's centre lands when the image is shown whole
// in box (object-fit: contain), in pixels from the box's top-left corner.
// FloorPlan does the same with CSS; this is the contract's arithmetic.
export function markerAt(image: Size, box: Size, point: Marker): { left: number; top: number } {
  const scale = Math.min(box.width / image.width, box.height / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  return {
    left: (box.width - width) / 2 + point.x * width,
    top: (box.height - height) / 2 + point.y * height,
  };
}

export function exportLayout(layout: Layout): string {
  const { floorplan, items } = layout;
  return `${JSON.stringify(
    {
      floorplan: { file: floorplan.file, width: floorplan.width, height: floorplan.height },
      items: items.map(({ id, name, x, y, refs }) => ({ id, name, x, y, refs })),
    },
    null,
    2,
  )}\n`;
}
