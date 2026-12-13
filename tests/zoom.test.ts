import { expect, it } from "vitest";
import {
  clampZoom,
  maxZoom,
  minZoom,
  wheelZoomFactor,
  zoomStep,
} from "../src/pages/environment/zoom";

it("limits zoom to the supported range", () => {
  expect(clampZoom(0.8)).toBe(minZoom);
  expect(clampZoom(1.5)).toBe(1.5);
  expect(clampZoom(5)).toBe(maxZoom);
});

it("normalizes pixels, lines and pages to the same distance", () => {
  expect(wheelZoomFactor(-160, 0, 800)).toBeCloseTo(wheelZoomFactor(-10, 1, 800));
  expect(wheelZoomFactor(-800, 0, 800)).toBeCloseTo(wheelZoomFactor(-1, 2, 800));
});

it("zooms in for upward wheel motion and out for downward motion", () => {
  expect(wheelZoomFactor(-100, 0, 800)).toBe(zoomStep);
  expect(wheelZoomFactor(100, 0, 800)).toBe(1 / zoomStep);
  expect(wheelZoomFactor(0, 0, 800)).toBe(1);
});
