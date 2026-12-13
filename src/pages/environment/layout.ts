export interface Marker {
  x: number;
  y: number;
}

export interface Layout {
  floorplan: string;
  markers: Readonly<Record<string, Marker>>;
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

function validateMarker(id: string, point: unknown): Marker {
  if (!/^[a-z0-9_]+\.[a-z0-9_]+$/.test(id)) throw new Error(`Invalid entity ID: ${id}.`);
  if (!isPlainObject(point) || !isFraction(point.x) || !isFraction(point.y)) {
    throw new Error(`${id}: x and y must be numbers between 0 and 1.`);
  }
  return { x: point.x, y: point.y };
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
    Object.entries(layout.markers).map(([id, point]) => [id, validateMarker(id, point)]),
  );
  return { floorplan: layout.floorplan, markers };
}

export function place(layout: Layout, id: string, point: Marker): Layout {
  return { ...layout, markers: { ...layout.markers, [id]: point } };
}

export function remove(layout: Layout, id: string): Layout {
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

export function exportLayout(layout: Layout): string {
  const markers = Object.fromEntries(
    Object.keys(layout.markers)
      .sort()
      .map((id) => [id, layout.markers[id]]),
  );
  return `${JSON.stringify({ floorplan: layout.floorplan, markers }, null, 2)}\n`;
}
