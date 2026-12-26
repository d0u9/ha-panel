export const minZoom = 1;
export const maxZoom = 4;
export const zoomStep = 1.25;

export function clampZoom(zoom: number): number {
  return Math.min(maxZoom, Math.max(minZoom, zoom));
}

export function wheelZoomFactor(deltaY: number, deltaMode: number, pageHeight: number): number {
  // WheelEvent delta modes are pixels (0), lines (1), and pages (2).
  const pixelsPerUnit = deltaMode === 2 ? pageHeight : deltaMode === 1 ? 16 : 1;
  return zoomStep ** (-(deltaY * pixelsPerUnit) / 100);
}

export function isZoom(value: unknown): value is number {
  return typeof value === "number" && value >= minZoom && value <= maxZoom;
}
