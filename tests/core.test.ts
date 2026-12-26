import { expect, it } from "vitest";
import { exportName } from "../src/core/download";
import { entityDomain, isEntityId } from "../src/core/entity";
import { groupBy } from "../src/core/group";
import { ownEntry } from "../src/core/record";
import { compareNamed } from "../src/core/reference";
import { fill } from "../src/core/text";
import { createRegistryModel } from "../src/data/registry-model";
import { createDistributionChoices } from "../src/pages/distribution/choices";
import { usableContracts } from "../src/pages/distribution/model";
import { timeTicks } from "../src/widgets/chart/series";

it("fills a text's places literally and keeps those without a value", () => {
  expect(fill("{name}: {count} of {total}", { name: "$& {count}", count: 2 })).toBe(
    "$& {count}: 2 of {total}",
  );
  expect(fill("{constructor}", {})).toBe("{constructor}");
});

it("recognises entity IDs and their domain", () => {
  expect(isEntityId("sensor.example_temperature")).toBe(true);
  for (const id of ["sensor", "Sensor.example", "a.b.c", `sensor.${"a".repeat(255)}`, 1])
    expect(isEntityId(id)).toBe(false);
  expect(entityDomain("sensor.example_temperature")).toBe("sensor");
});

it("finds only a record's own entries, so a typed field name cannot reach an inherited one", () => {
  expect(ownEntry({ a: 1 }, "a")).toBe(1);
  expect(ownEntry({ a: 1 }, "constructor")).toBeUndefined();
  const registry = createRegistryModel({
    entities: [],
    devices: [],
    areas: [],
    floors: [],
    labels: [],
  });
  expect(createDistributionChoices({}, registry).forField("constructor")).toEqual([]);
});

it("orders by name, then by ID", () => {
  const items = [
    { id: "b", name: "Lamp" },
    { id: "a", name: "Lamp" },
    { id: "c", name: "Door" },
  ];
  expect(items.sort(compareNamed).map(({ id }) => id)).toEqual(["c", "a", "b"]);
});

it("offers only the contracts that take the edited records", () => {
  const contract = (record: string) => ({ record, settings: {}, message: {} });
  const catalog = {
    scope: "example",
    publication: "",
    structure: {},
    fields: {},
    attributePath: { operators: [], value: {}, prefix: "" },
    outputs: {
      mqtt: {
        declaration: {},
        contracts: { state: contract("example"), other: contract("other") },
      },
    },
  };
  expect(usableContracts(catalog, "mqtt")).toEqual(["state"]);
  expect(usableContracts(catalog, "constructor")).toEqual([]);
  expect(usableContracts(catalog, undefined)).toEqual([]);
});

it("groups items in the order their keys appear", () => {
  expect([...groupBy([3, 1, 4, 5], (value) => value % 2)]).toEqual([
    [1, [3, 1, 5]],
    [0, [4]],
  ]);
});

it("shows only as many time labels as fit", () => {
  expect(timeTicks(1000, 90)).toBe(5);
  expect(timeTicks(380, 90)).toBe(3);
  expect(timeTicks(50, 90)).toBe(2);
});

it("names an export by its local time and the commit of the panel", () => {
  const at = new Date(2026, 0, 2, 3, 4, 5);
  const name = (version: string) => exportName("config", version, at);
  expect(name("v0.0.0-1a2b3c4")).toBe("ha-panel-config-2026-01-02-030405-1a2b3c4.zip");
  expect(name("0.0.0-dev+1a2b3c4.dirty")).toBe(
    "ha-panel-config-2026-01-02-030405-1a2b3c4.dirty.zip",
  );
  expect(name("0.0.0")).toBe("ha-panel-config-2026-01-02-030405-0.0.0.zip");
});
