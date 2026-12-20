import { expect, it } from "vitest";
import { panelNavigation } from "../src/app/navigation";
import { subpages } from "../src/app/registry";
import { decodePolicyStatus } from "../src/data/collections/entity-policy-status";
import {
  createEntityPolicy,
  type EntityRule,
  entityPolicyFile,
  entityPolicySource,
  referenceFor,
  referenceKey,
  updateRules,
} from "../src/data/entity-policy";
import { changeMqttRule, newMqttRule } from "../src/data/mqtt-export";
import { createRegistryModel } from "../src/data/registry-model";
import {
  entityRows,
  facetValues,
  pendingSettings,
  unresolvedRules,
} from "../src/pages/entity-manager/model";
import { entity } from "./entity-fixtures";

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
    labels: [{ id: "example-label", name: "Example label" }],
  });
}
const runtimeId = "future_kind.example";

it("discovers disabled, hidden, runtime-only and unavailable entities together", () => {
  const model = registry();
  const rows = entityRows({ [runtimeId]: entity(runtimeId, "unavailable") }, model);
  expect(rows.map((row) => row.id)).toEqual(["sensor.example_temperature", runtimeId]);
  expect(facetValues(rows[0], "status")).toEqual(["No live state", "Disabled", "Hidden in HA"]);
  expect(facetValues(rows[0], "labels")).toEqual(["Example label"]);
  expect(rows[1].availability).toEqual("Unavailable");
  expect(rows[1].ref).toEqual({ entityId: runtimeId });
});

it("keeps visibility by stable identity through a rename, with new entities visible", () => {
  const original = registry();
  const ref = referenceFor("sensor.example_temperature", original);
  const rules = updateRules([], [ref], (rule) => ({ ...rule, hidden: true }));
  const changed = registry("sensor.example_renamed");
  expect(createEntityPolicy(rules, changed).visible("sensor.example_renamed")).toBe(false);
  expect(createEntityPolicy(rules, changed).visible("sensor.example_temperature")).toBe(true);
  expect(createEntityPolicy(rules, changed).visible(runtimeId)).toBe(true);
  expect(unresolvedRules(rules, entityRows({}, changed))).toEqual([]);
  expect(unresolvedRules(rules, [])).toEqual(rules);
  expect(updateRules(rules, [ref], (rule) => ({ ...rule, hidden: undefined }))).toEqual([]);
});

it("preserves independent authored settings, validates malformed and duplicate rules", () => {
  const ref = referenceFor("sensor.example_temperature", registry());
  const rules: EntityRule[] = [
    { ref, hidden: true, settings: { name: "Example name", hidden_by: null } },
  ];
  expect(updateRules(rules, [ref], (rule) => ({ ...rule, hidden: undefined }))).toEqual([
    { ref, settings: rules[0].settings },
  ]);
  expect(entityPolicySource.validate({ [entityPolicyFile]: rules })).toEqual(rules);
  expect(() => entityPolicySource.validate({ [entityPolicyFile]: [...rules, ...rules] })).toThrow();
  expect(() =>
    entityPolicySource.validate({
      [entityPolicyFile]: [{ ref: { entityId: runtimeId }, settings: { name: "Example" } }],
    }),
  ).toThrow();
  expect(pendingSettings(entityRows({}, registry())[0], rules[0].settings)).toEqual([
    "name",
    "hidden_by",
  ]);
  expect(
    decodePolicyStatus({ failures: [{ ref, errors: { name: "Example failure" } }] }).failures[
      referenceKey(ref)
    ],
  ).toEqual(["Example failure"]);
});

it("mounts entity management only through the assigned admin standalone destination", () => {
  const user = { id: "alice", is_admin: true };
  const main = {
    url_path: "ha-panel",
    config: { ha_panel: { users: { alice: ["entity-manager"], bob: ["entity-manager"] } } },
  };
  const admin = {
    url_path: "ha-panel-entity-manager",
    require_admin: true,
    config: { ha_panel: { entry: "entity-manager" } },
  };
  const panels = { main, admin };
  const route = { prefix: "/ha-panel-entity-manager", path: "" };
  expect(panelNavigation(subpages, admin, route, panels, user).selected?.id).toBe("entity-manager");
  expect(
    panelNavigation(subpages, admin, route, panels, { id: "bob", is_admin: false }).selected,
  ).toBeUndefined();
  expect(
    panelNavigation(subpages, { ...admin, require_admin: false }, route, panels, user).selected,
  ).toBeUndefined();
});

it("keeps MQTT export independent of visibility, supports runtime-only entities and rejects conflicting topics", () => {
  const ref = { entityId: runtimeId };
  const mqtt = changeMqttRule(newMqttRule("hub/example/temperature"), {
    enabled: true,
    attributeNames: ["unit_of_measurement"],
  });
  const rules = updateRules([], [ref], (rule) => ({ ...rule, hidden: true, mqtt }));
  expect(createEntityPolicy(rules, registry()).visible(runtimeId)).toBe(false);
  const shown = updateRules(rules, [ref], (rule) => ({ ...rule, hidden: undefined }));
  expect(shown[0].mqtt).toEqual(mqtt);
  expect(entityPolicySource.validate({ [entityPolicyFile]: shown })).toEqual(shown);
  const disabled = updateRules(shown, [ref], (rule) => ({
    ...rule,
    mqtt: changeMqttRule(rule.mqtt, { enabled: false }),
  }));
  expect(disabled[0].mqtt?.topic).toBe(mqtt.topic);
  expect(() =>
    entityPolicySource.validate({
      [entityPolicyFile]: [...shown, { ref: { entityId: "sensor.example_other" }, mqtt }],
    }),
  ).toThrow();
  expect(() =>
    entityPolicySource.validate({
      [entityPolicyFile]: [{ ref, mqtt: { ...mqtt, topic: "hub/#" } }],
    }),
  ).toThrow();
});
