import { expect, it } from "vitest";
import sample from "../examples/data/environment.json";
import { subpages } from "../src/app/registry";

const page = subpages.find(({ id }) => id === "environment");
if (!page?.dataFiles) throw new Error("Environment must be registered.");

it("accepts the example layout", () => {
  expect(page.validate({ "environment.json": sample })).toEqual(sample);
});

it("rejects a missing floorplan", () => {
  expect(() => page.validate({ "environment.json": { markers: {} } })).toThrow("floorplan");
});

it.each([[], null].map((markers) => ({ markers })))("rejects markers $markers", ({ markers }) => {
  expect(() => page.validate({ "environment.json": { ...sample, markers } })).toThrow("markers");
});
