import { expect, it } from "vitest";
import { bindState, entityMetadata } from "../src/binding/state";
import { createRegistryModel } from "../src/data/registry-model";
import type { Layout } from "../src/pages/environment/layout/model";
import {
  defaultGrouping,
  groupings,
  groupReadings,
} from "../src/pages/environment/list/grouping/registry";
import type { GroupContext } from "../src/pages/environment/list/grouping/types";
import { entity } from "./entity-fixtures";

const id = "sensor.example_temperature";
const second = "future_device.example";
const layout: Layout = {
  image: { file: "plan.svg", width: 10, height: 10 },
  markers: [
    {
      id: "example-marker",
      name: "Example marker",
      position: { x: 0, y: 0 },
      members: [id, second],
    },
  ],
};
const readings = [
  entity(id, "21", { device_class: "temperature" }),
  entity(second, "unavailable", { device_class: "future_class" }),
].map((state) => ({
  id: state.entity_id,
  name: state.entity_id === id ? "Example temperature" : "Future entity",
  stateText: state.state,
  binding: bindState(state),
  metadata: entityMetadata(state),
}));
const context: GroupContext = {
  layout,
  registries: createRegistryModel({
    entities: [
      { id, deviceId: "device-a", labels: ["label-a", "label-b"] },
      { id: second, labels: [] },
    ],
    devices: [
      {
        id: "device-a",
        name: "Example device",
        areaId: "area-a",
        labels: [],
        integrationDomains: [],
      },
    ],
    areas: [{ id: "area-a", name: "Example room", labels: [] }],
    labels: [
      { id: "label-a", name: "Alpha" },
      { id: "label-b", name: "Beta" },
    ],
  }),
  entityName: (id) => readings.find((reading) => reading.id === id)?.name ?? id,
};

it("offers the six grouping strategies with room selected by default", () => {
  expect(Object.keys(groupings)).toEqual(["room", "type", "device", "tag", "marker", "none"]);
  expect(defaultGrouping).toBe("room");
});

it("groups by live registry names, placing entities without metadata under an explicit fallback", () => {
  const room = groupReadings(readings, groupings.room, context, "");
  expect(room.map(({ name, readings }) => [name, readings.map(({ id }) => id)])).toEqual([
    ["Example room", [id]],
    ["Unassigned", [second]],
  ]);
  const device = groupReadings(readings, groupings.device, context, "");
  expect(device.map(({ name }) => name)).toEqual(["Example device", "Unassigned"]);
});

it("keeps unknown classes and unavailable readings in type groups", () => {
  expect(groupReadings(readings, groupings.type, context, "").map(({ name }) => name)).toEqual([
    "Future class",
    "Temperature",
  ]);
});

it("includes an entity in every assigned tag without dropping unlabelled entities", () => {
  expect(
    groupReadings(readings, groupings.tag, context, "").map(({ name, readings }) => [
      name,
      readings.map(({ id }) => id),
    ]),
  ).toEqual([
    ["Alpha", [id]],
    ["Beta", [id]],
    ["No tags", [second]],
  ]);
  expect(groupReadings(readings, groupings.tag, context, "beta").map(({ name }) => name)).toEqual([
    "Beta",
  ]);
  expect(groupReadings(readings, groupings.tag, context, "future").map(({ name }) => name)).toEqual(
    ["No tags"],
  );
});

it("groups by authored marker and preserves the original row order in none mode", () => {
  expect(groupReadings(readings, groupings.marker, context, "")).toEqual([
    { id: "example-marker", name: "Example marker", readings },
  ]);
  expect(groupReadings(readings, groupings.none, context, "")).toEqual([
    { id: "all", name: "", readings },
  ]);
});
