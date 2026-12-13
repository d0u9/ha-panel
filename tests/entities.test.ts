import { expect, it } from "vitest";
import { listEntities, search } from "../src/pages/environment/entities";
import { entity } from "./entity-fixtures";

const rows = listEntities(
  {
    "light.example": entity("light.example", "on", { friendly_name: "Desk Light" }),
    "sensor.example_temperature": entity("sensor.example_temperature", "21", {
      friendly_name: "Office",
    }),
  },
  {
    floorplan: "plan.svg",
    markers: { "sensor.example_temperature": { x: 0, y: 0 }, "switch.removed": { x: 1, y: 1 } },
  },
);

it("includes all domains and missing markers", () => {
  expect(rows.find(({ id }) => id === "switch.removed")).toMatchObject({
    placed: true,
    missing: true,
  });
  expect(rows.find(({ id }) => id === "light.example")).toMatchObject({
    placed: false,
    missing: false,
    state: "on",
  });
  expect(rows).toHaveLength(3);
});

it("searches case-insensitively by friendly name and ID", () => {
  expect(search(rows, "OFFICE", "all").map(({ id }) => id)).toEqual(["sensor.example_temperature"]);
  expect(search(rows, "EXAMPLE_temperature", "all").map(({ id }) => id)).toEqual([
    "sensor.example_temperature",
  ]);
});

it("filters and sorts by name", () => {
  expect(search(rows, "", "all").map(({ name }) => name)).toEqual([
    "Desk Light",
    "Office",
    "switch.removed",
  ]);
  expect(search(rows, "", "placed")).toHaveLength(2);
  expect(search(rows, "", "unplaced").map(({ id }) => id)).toEqual(["light.example"]);
  expect(search(rows, "", "missing").map(({ id }) => id)).toEqual(["switch.removed"]);
});
