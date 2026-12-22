import { expect, it } from "vitest";
import { listEntities, search } from "../src/pages/environment/entities";
import { entitiesOf, entity } from "./entity-fixtures";

const rows = listEntities(
  entitiesOf({
    "light.example": entity("light.example", "on", { friendly_name: "Desk Light" }),
    "sensor.example_temperature": entity("sensor.example_temperature", "21", {
      friendly_name: "Office",
    }),
  }),
  {
    image: { file: "plan.svg", width: 10, height: 10 },
    markers: [
      {
        id: "temperature",
        name: null,
        position: { x: 0, y: 0 },
        members: ["sensor.example_temperature"],
      },
      { id: "removed", name: null, position: { x: 1, y: 1 }, members: ["switch.removed"] },
    ],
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

it("discovers and searches unknown domains without requiring optional sensor attributes", () => {
  const id = "future_device.example";
  const discovered = listEntities(entitiesOf({ [id]: entity(id, "custom state") }), {
    image: { file: "plan.svg", width: 10, height: 10 },
    markers: [],
  });
  expect(search(discovered, "future_device", "unplaced")).toEqual([
    { id, name: id, state: "custom state", placed: false, missing: false },
  ]);
});
