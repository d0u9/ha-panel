import { expect, it } from "vitest";
import { panelNavigation } from "../src/app/navigation";
import { subpages } from "../src/app/registry";
import {
  createEntityPolicy,
  type EntityRules,
  entityName,
  entityPolicyFile,
  entityPolicySource,
  settingsOf,
  updateRules,
} from "../src/data/entity-policy";
import { createRegistryModel } from "../src/data/registry-model";
import { decodePolicyStatus } from "../src/data/use-entity-policy-status";
import { toMount, toMounts } from "../src/ha/host";
import {
  entityRows,
  facetValues,
  matchingRows,
  pendingSettings,
  unresolvedRules,
} from "../src/pages/entity-manager/model";
import { entitiesOf, entity } from "./entity-fixtures";

function registry(id = "sensor.example_temperature") {
  return createRegistryModel({
    entities: [
      {
        id,
        platform: "example",
        uniqueId: "example-unique",
        registryId: "example-registration",
        labels: ["example-label"],
        disabledBy: "user",
        hiddenBy: "user",
      },
    ],
    devices: [],
    areas: [],
    floors: [],
    labels: [{ id: "example-label", name: "Example label" }],
  });
}
const runtimeId = "future_kind.example";

it("discovers disabled, hidden, runtime-only and unavailable entities together", () => {
  const model = registry();
  const rows = entityRows(entitiesOf({ [runtimeId]: entity(runtimeId, "unavailable") }), model);
  expect(rows.map((row) => row.id)).toEqual(["sensor.example_temperature", runtimeId]);
  expect(facetValues(rows[0], "status")).toEqual(["No live state", "Disabled", "Hidden in HA"]);
  expect(facetValues(rows[0], "labels")).toEqual(["Example label"]);
  expect(rows[1].availability).toEqual("Unavailable");
  expect([rows[1].key, rows[1].settable]).toEqual([runtimeId, false]);
});

const name = "sensor/example/example-unique";

it("keeps visibility by stable identity through a rename, with new entities visible", () => {
  expect(entityName("sensor.example_temperature", registry())).toBe(name);
  const rules = updateRules({}, [name], (rule) => ({ ...rule, hidden: true }));
  const changed = registry("sensor.example_renamed");
  expect(createEntityPolicy(rules, changed).visible("sensor.example_renamed")).toBe(false);
  expect(createEntityPolicy(rules, changed).visible("sensor.example_temperature")).toBe(true);
  expect(createEntityPolicy(rules, changed).visible(runtimeId)).toBe(true);
  expect(unresolvedRules(rules, entityRows({}, changed))).toEqual([]);
  expect(unresolvedRules(rules, [])).toEqual([name]);
  expect(updateRules(rules, [name], (rule) => ({ ...rule, hidden: undefined }))).toEqual({});
});

it("preserves independent authored settings and refuses what is malformed", () => {
  const rules: EntityRules = { [name]: { hidden: true, name: "Example name", hidden_by: null } };
  const settings = { name: "Example name", hidden_by: null };
  expect(settingsOf(rules[name])).toEqual(settings);
  expect(settingsOf({ hidden: true })).toBeUndefined();
  expect(updateRules(rules, [name], (rule) => ({ ...rule, hidden: undefined }))).toEqual({
    [name]: settings,
  });
  const validate = (document: unknown) =>
    entityPolicySource.validate({ [entityPolicyFile]: document });
  const slashed = { "sensor/example/one/two": { new_entity_id: "sensor.one" } };
  for (const valid of [rules, {}, slashed, { [runtimeId]: { hidden: true } }])
    expect(validate(valid)).toEqual(valid);
  for (const invalid of [
    [],
    { [runtimeId]: { name: "Example" } },
    { "sensor/example": { hidden: true } },
    { "not an entity": { hidden: true } },
    { [name]: { new_entity_id: "light.one" } },
    { [name]: { other: true } },
    { [name]: { hidden: false } },
  ])
    expect(() => validate(invalid)).toThrow();
  expect(pendingSettings(entityRows({}, registry())[0], settings)).toEqual(["name", "hidden_by"]);
  const status = { failures: { [name]: { name: "Example failure" } } };
  expect(decodePolicyStatus(status).failures[name]).toEqual(["Example failure"]);
  expect(() => decodePolicyStatus({ failures: { [name]: { name: 1 } } })).toThrow();
});

it("mounts entity management only through the assigned admin standalone destination", () => {
  const user = { id: "alice", admin: true };
  const main = {
    url_path: "ha-panel",
    config: { ha_panel: { users: { alice: ["entity-manager"], bob: ["entity-manager"] } } },
  };
  const admin = {
    url_path: "ha-panel-entity-manager",
    require_admin: true,
    config: { ha_panel: { entry: "entity-manager" } },
  };
  const mounts = toMounts({ main, admin });
  const route = { prefix: "/ha-panel-entity-manager", path: "" };
  expect(panelNavigation(subpages, toMount(admin), route, mounts, user).selected?.id).toBe(
    "entity-manager",
  );
  expect(
    panelNavigation(subpages, toMount(admin), route, mounts, { id: "bob", admin: false }).selected,
  ).toBeUndefined();
  expect(
    panelNavigation(subpages, toMount({ ...admin, require_admin: false }), route, mounts, user)
      .selected,
  ).toBeUndefined();
});

it("shows a state as the other pages do and keeps the exact one to sort by", () => {
  const id = "sensor.example_temperature";
  const live = entitiesOf({ [id]: entity(id, "21.0212860107422", { unit_of_measurement: "°C" }) });
  const [row] = entityRows(live, registry());
  expect([row.display, row.state]).toEqual(["21 °C", "21.0212860107422"]);
  expect(entityRows(live, registry(), () => "21,02 °C")[0].display).toBe("21,02 °C");
  expect(matchingRows([row], "21 °C", "")).toEqual([row]);
});

it("finds rows by any shown text and limits them to one facet", () => {
  const rows = entityRows(
    entitiesOf({
      "sensor.example_temperature": entity("sensor.example_temperature", "21"),
      "light.example_lamp": entity("light.example_lamp", "on"),
    }),
    registry(),
  );
  const ids = (search: string, facet = "") => matchingRows(rows, search, facet).map(({ id }) => id);
  expect(ids("EXAMPLE_LAMP")).toEqual(["light.example_lamp"]);
  expect(ids("nothing")).toEqual([]);
  expect(ids("", JSON.stringify(["integration", "example"]))).toEqual([
    "sensor.example_temperature",
  ]);
});
