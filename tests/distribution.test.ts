import { expect, it } from "vitest";
import {
  activePublicationRules,
  decodeCatalog,
  decodePublicationStatus,
  decodeValidation,
} from "../src/backend/distribution";
import { createDistributionModel } from "../src/pages/distribution/model";
import { importDistribution, serializeDistribution } from "../src/pages/distribution/transfer";

it("preserves non-HA entries and locks shared outputs during native editing", () => {
  const catalog = decodeCatalog({
    scope: "ha",
    publication: "declared",
    distribution: {},
    records: {
      ha: { fields: {}, attributePath: { prefix: "/attributes/", operators: [], value: {} } },
    },
    outputs: {
      example: { declaration: {}, contracts: { ha: { record: "ha", settings: {}, message: {} } } },
    },
  });
  const imported = importDistribution(
    `id: example
values:
  distribution:
    selections:
      home: {record: ha, include: {match: all}}
      other: {record: other, include: {match: all}}
    outputs:
      shared: {type: example, dial: example}
    rules:
      home: {selection: home, output: shared, enabled: true}
      other: {selection: other, output: shared, enabled: true}
`,
    "example.yaml",
  );
  const model = createDistributionModel(imported.block, catalog);
  expect(model.entries("rules")).toEqual(["home"]);
  expect(model.editable("outputs", "shared")).toBe(false);
  expect(() => model.set("outputs", "shared", { type: "example" })).toThrow();
  const edited = model.set("rules", "home", {
    selection: "home",
    output: "shared",
    enabled: false,
  });
  const exported = importDistribution(
    serializeDistribution(edited, imported.format),
    "export.yaml",
  );
  expect(exported.block.rules.other).toEqual(imported.block.rules.other);
  expect(exported.block.outputs).toEqual(imported.block.outputs);
  expect(exported.block.selections).toEqual(imported.block.selections);
});

it("keeps validation revision and active publication revision independent", () => {
  const revision = "a".repeat(64);
  const active = "b".repeat(64);
  expect(decodeValidation({ scope: "sensors", valid: true, errors: [], revision }).revision).toBe(
    revision,
  );
  const status = decodePublicationStatus({
    scope: "sensors",
    status: "rejected",
    configuration: revision,
    activeRevision: active,
    observedAt: null,
    errors: [{ message: "Example failure" }],
    rules: [
      {
        rule: "current",
        status: "failed",
        configuration: active,
        publishedRevision: revision,
        publishedAt: 1000,
      },
      {
        rule: "previous",
        status: "published",
        configuration: revision,
        publishedRevision: revision,
        publishedAt: 1000,
      },
    ],
  });
  expect(status.activeRevision).toBe(active);
  expect(status.errors).toEqual(["Example failure"]);
  expect(activePublicationRules(status).map((rule) => rule.rule)).toEqual(["current"]);
  expect(activePublicationRules({ ...status, activeRevision: null })).toEqual([]);
});
