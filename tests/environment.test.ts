import { expect, it } from "vitest";
import sample from "../examples/data/layout.json";
import { subpages } from "../src/app/registry";
import { validate } from "../src/pages/environment/adapters/homedash";

const page = subpages.find(({ id }) => id === "environment");
if (!page?.dataFiles) throw new Error("Environment must be registered.");

it("accepts the example layout", () => {
  expect(page.validate({ "layout.json": sample })).toEqual(validate(sample));
});

it("rejects a missing floorplan", () => {
  expect(() => page.validate({ "layout.json": { items: [] } })).toThrow("floorplan");
});

it.each([[], null].map((items) => ({ items: items && {} })))(
  "rejects items $items",
  ({ items }) => {
    expect(() => page.validate({ "layout.json": { ...sample, items } })).toThrow("items");
  },
);
