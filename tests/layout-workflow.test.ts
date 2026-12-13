import { expect, it } from "vitest";
import home from "../contracts/homedash/layout/valid/home.json";
import {
  exportLayout,
  floorPins,
  place,
  placedPoints,
  remove,
  toFraction,
  validate,
  withImageSize,
} from "../src/pages/environment/layout";

it("moves a group by a secondary reading and preserves draw and reading order on reload", () => {
  const source = structuredClone(home);
  const loaded = validate(source);
  const point = toFraction({ left: 125, top: 50, width: 800, height: 600 }, 725, 200);
  const moved = place(loaded, "sensor.living_humidity", point);
  const saved = JSON.parse(exportLayout(moved));
  const expected = structuredClone(home);
  expected.items = expected.items.map((item) =>
    item.id === "living-climate" ? { ...item, x: 0.75, y: 0.25 } : item,
  );
  expect(saved).toStrictEqual(expected);
  expect(source).toStrictEqual(home);
  expect(JSON.parse(exportLayout(loaded))).toStrictEqual(home);
  const restored = validate(saved);
  expect(placedPoints(restored)).toStrictEqual({
    "binary_sensor.example_door": { x: 0.345, y: 0.6 },
    "sensor.living_temperature": point,
    "sensor.living_humidity": point,
  });
});

it("promotes the next member without changing marker identity or custom name", () => {
  const edited = remove(validate(home), "sensor.living_temperature");
  const restored = validate(JSON.parse(exportLayout(edited)));
  expect(floorPins(restored)).toStrictEqual([
    {
      id: "door",
      point: { x: 0.345, y: 0.6 },
      primary: "binary_sensor.example_door",
      members: ["binary_sensor.example_door"],
    },
    {
      id: "living-climate",
      name: "Living room",
      point: { x: 0.27, y: 0.4 },
      primary: "sensor.living_humidity",
      members: ["sensor.living_humidity"],
    },
  ]);
});

it("exports the replacement image size without changing the edited draft", () => {
  const draft = remove(validate(home), "door");
  const before = exportLayout(draft);
  expect(withImageSize(draft, 1200, 800)).toBe(draft);
  const resized = withImageSize(draft, 800, 1200);
  expect(JSON.parse(exportLayout(resized))).toStrictEqual({
    floorplan: { file: "floorplan.svg", width: 800, height: 1200 },
    items: home.items.slice(1),
  });
  expect(exportLayout(draft)).toBe(before);
});
