import { expect, it } from "vitest";
import { createRegistryModel } from "../src/data/registry-model";
import { toEntity } from "../src/ha/entity";
import { roomHistoryGroups } from "../src/pages/environment/history/room-model";
import type { Layout } from "../src/pages/environment/layout/model";
import {
  defaultGrouping,
  groupings,
  groupReadings,
} from "../src/pages/environment/list/grouping/registry";
import type { GroupContext } from "../src/pages/environment/list/grouping/types";
import { hasRoom } from "../src/pages/environment/rooms";
import { allEntityReadings } from "../src/pages/environment/usePlacedEntities";
import { entitiesOf, entity } from "./entity-fixtures";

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
  display: state.state,
  binding: toEntity(state).binding,
  metadata: toEntity(state).metadata,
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
    floors: [],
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
  expect(device.map(({ name }) => name)).toEqual(["Example device", "No device"]);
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

it("includes live entities outside the authored floor plan in the Room view", () => {
  const unplaced = "future_device.unplaced";
  const states = {
    [id]: entity(id, "21"),
    [unplaced]: entity(unplaced, "unavailable"),
  };
  const groups = groupReadings(allEntityReadings(entitiesOf(states)), groupings.room, context, "");
  expect(groups.map(({ name, readings }) => [name, readings.map(({ id }) => id)])).toEqual([
    ["Example room", [id]],
    ["Unassigned", [unplaced]],
  ]);
  expect(groups[1].readings[0].stateText).toBe("unavailable");
});

it("leaves entities without a room out of the views by room, unless the areas could not be read", () => {
  const registry = { model: context.registries, error: false };
  expect([id, second, "future_device.unplaced"].filter((each) => hasRoom(each, registry))).toEqual([
    id,
  ]);
  expect(hasRoom(second, { ...registry, error: true })).toBe(true);
});

it("builds room history cards from all current types and separates different units", () => {
  const states = Object.fromEntries(
    [
      entity("sensor.example_one", "19", {
        device_class: "future_class",
        unit_of_measurement: "a",
      }),
      entity("sensor.example_two", "23", {
        device_class: "future_class",
        unit_of_measurement: "a",
      }),
      entity("sensor.example_three", "35", {
        device_class: "future_class",
        unit_of_measurement: "b",
      }),
      entity("future_device.example_state", "unavailable"),
    ].map((state) => [state.entity_id, state]),
  );
  const cards = roomHistoryGroups(allEntityReadings(entitiesOf(states)), context);
  expect(cards).toHaveLength(1);
  expect(cards[0].name).toBe("Unassigned");
  expect(cards[0].cards.map(({ name, unit, readings }) => [name, unit, readings.length])).toEqual([
    ["Future class", "a", 2],
    ["Future class", "b", 1],
    ["Future device", undefined, 1],
  ]);
});
