import { expect, it } from "vitest";
import sample from "../examples/data/layout.json";
import {
  exportLayout,
  type Layout,
  place,
  remove,
  toFraction,
  validate,
  withImageSize,
} from "../src/pages/environment/layout";

const point = (layout: Layout, id: string) => {
  const marker = layout.markers.find((item) => item.id === id);
  return marker && { ...marker.position, refs: marker.members };
};

it.each([
  [{ x: Infinity, y: 0 }],
  [{ x: Number.NaN, y: 0 }],
  [{ x: 0, y: -0.1 }],
  [{ x: 1.01, y: 1 }],
  [{ x: "0.1", y: 0 }],
])("reports an invalid point %o", (p) => {
  const items = [{ id: "door", name: null, refs: ["binary_sensor.door"], ...p }];
  expect(() => validate({ ...sample, items })).toThrow("door");
});

it("requires Home Assistant entity IDs as refs", () => {
  const items = [{ id: "door", name: null, x: 0, y: 0, refs: ["Door"] }];
  expect(() => validate({ ...sample, items })).toThrow("Door");
});

it("places, moves and removes markers without mutating the authored layout", () => {
  const layout = validate(sample);
  const id = "sensor.example_battery";
  const placed = place(layout, id, { x: 0, y: 1 });
  expect(point(placed, "sensor-example-battery")).toMatchObject({ x: 0, y: 1, refs: [id] });
  expect(layout.markers).toHaveLength(2);
  expect(remove(placed, id)).toEqual(layout);
  const moved = place(placed, "sensor-example-battery", { x: 0.5, y: 0.5 });
  expect(point(moved, "sensor-example-battery")).toMatchObject({ x: 0.5, y: 0.5 });
});

it("gives a new marker an ID no other marker has", () => {
  const layout = place(validate(sample), "sensor.a_b", { x: 0, y: 0 });
  const second = {
    ...layout,
    markers: layout.markers.map((i) =>
      i.members[0] === "sensor.a_b" ? { ...i, members: ["sensor.c"] as const } : i,
    ),
  };
  expect(place(second, "sensor.a_b", { x: 0, y: 0 }).markers.at(-1)?.id).toBe("sensor-a-b-2");
});

it("clamps and rounds image coordinates", () => {
  const rect = { left: 10, top: 20, width: 100, height: 200 };
  expect(toFraction(rect, 22.34567, 80)).toEqual({ x: 0.1235, y: 0.3 });
  expect(toFraction(rect, 0, 221)).toEqual({ x: 0, y: 1 });
});

it("exports in a stable form that round-trips", () => {
  const layout = place(validate(sample), "binary_sensor.another_door", { x: 0, y: 1 });
  const output = exportLayout(layout);
  expect(output).toBe(`${JSON.stringify(JSON.parse(output), null, 2)}\n`);
  expect(validate(JSON.parse(output))).toEqual(layout);
  expect(exportLayout(validate(JSON.parse(output)))).toBe(output);
});

const humidity = "sensor.example_humidity";
const pressure = "sensor.example_pressure";

it("moves a group together and keeps the other readings when one is removed", () => {
  const grouped = validate(sample);
  const moved = place(grouped, humidity, { x: 0.7, y: 0.6 });
  expect(point(moved, "example-climate")).toMatchObject({ x: 0.7, y: 0.6 });
  expect(point(grouped, "example-climate")?.x).toBe(0.27);
  const edited = remove(moved, "sensor.example_temperature");
  expect(point(edited, "example-climate")?.refs).toEqual([humidity, pressure]);
  expect(point(remove(remove(edited, humidity), pressure), "example-climate")).toBeUndefined();
  expect(point(remove(grouped, "example-climate"), "example-climate")).toBeUndefined();
});

it("rejects an entity placed twice and a marker ID used twice", () => {
  const [door, climate] = sample.items;
  if (!door || !climate) throw new Error("two markers expected");
  expect(() =>
    validate({ ...sample, items: [door, { ...climate, refs: [...climate.refs, ...door.refs] }] }),
  ).toThrow("already placed");
  expect(() => validate({ ...sample, items: [door, { ...climate, id: door.id }] })).toThrow(
    "used twice",
  );
});

it("records a replaced image's size", () => {
  const layout = validate(sample);
  expect(withImageSize(layout, 1000, 600)).toBe(layout);
  expect(withImageSize(layout, 800, 400).image).toEqual({
    file: "floorplan.svg",
    width: 800,
    height: 400,
  });
});
