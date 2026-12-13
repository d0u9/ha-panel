import { expect, it } from "vitest";
import sample from "../examples/data/environment.json";
import { exportLayout, place, remove, toFraction, validate } from "../src/pages/environment/layout";

it.each([
  ["sensor.example", { x: Infinity, y: 0 }],
  ["sensor.example", { x: NaN, y: 0 }],
  ["sensor.example", { x: 0, y: -0.1 }],
  ["sensor.example", { x: 1.01, y: 1 }],
  ["sensor.example", { x: "0.1", y: 0 }],
  ["invalid", { x: 0, y: 1 }],
])("reports invalid marker %s", (id, point) => {
  expect(() => validate({ ...sample, markers: { [id]: point } })).toThrow(id);
});

it("places and removes markers without mutating authored layout", () => {
  const layout = validate(sample);
  const id = "sensor.example_battery";
  const point = { x: 0, y: 1 };
  const placed = place(layout, id, point);
  expect(placed.markers[id]).toEqual(point);
  expect(layout.markers[id]).toBeUndefined();
  expect(remove(placed, id)).toEqual(layout);
  expect(placed.markers[id]).toEqual(point);
});

it("clamps and rounds image coordinates", () => {
  const rect = { left: 10, top: 20, width: 100, height: 200 };
  expect(toFraction(rect, 22.34567, 80)).toEqual({ x: 0.1235, y: 0.3 });
  expect(toFraction(rect, 0, 221)).toEqual({ x: 0, y: 1 });
});

it("exports sorted IDs and round-trips", () => {
  const layout = validate(sample);
  const output = exportLayout(layout);
  const parsed = JSON.parse(output);
  expect(Object.keys(parsed.markers)).toEqual(Object.keys(layout.markers).sort());
  expect(output).toBe(`${JSON.stringify(parsed, null, 2)}\n`);
  expect(validate(parsed)).toEqual(layout);
  expect(exportLayout(validate(parsed))).toBe(output);
});
