export interface Point {
  readonly x: number;
  readonly y: number;
}
export function toFraction(
  rect: Pick<DOMRectReadOnly, "left" | "top" | "width" | "height">,
  clientX: number,
  clientY: number,
): Point {
  return {
    x: roundedFraction((clientX - rect.left) / rect.width),
    y: roundedFraction((clientY - rect.top) / rect.height),
  };
}

export function roundedFraction(value: number): number {
  return Math.round(Math.max(0, Math.min(1, value)) * 10_000) / 10_000;
}

export interface Size {
  width: number;
  height: number;
}

export function imageRect(image: Size, box: Size) {
  const scale = Math.min(box.width / image.width, box.height / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  return { left: (box.width - width) / 2, top: (box.height - height) / 2, width, height };
}

export function project(rect: ReturnType<typeof imageRect>, point: Point) {
  return { left: rect.left + point.x * rect.width, top: rect.top + point.y * rect.height };
}

export function markerAt(image: Size, box: Size, point: Point) {
  return project(imageRect(image, box), point);
}
