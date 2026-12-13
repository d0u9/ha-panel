// Runs homedash-glance's homedash.layout contract (contracts/homedash) on
// this panel's layout module, so both programs read the same files and
// place markers alike.
import { describe, expect, it } from "vitest";
import vectors from "../contracts/homedash/layout/vectors.json";
import { exportLayout, markerAt, validate } from "../src/pages/environment/layout";

const load = (files: Record<string, unknown>) => Object.entries(files);
const valid = load(
  import.meta.glob("../contracts/homedash/layout/valid/*.json", { eager: true, import: "default" }),
);
const invalid = load(
  import.meta.glob("../contracts/homedash/layout/invalid/*.json", {
    eager: true,
    import: "default",
  }),
);

describe("homedash.layout samples", () => {
  it("has samples", () => {
    expect(valid.length && invalid.length).toBeTruthy();
  });
  it.each(valid)("preserves authored fields when exporting %s", (_, doc) => {
    expect(JSON.parse(exportLayout(validate(doc)))).toStrictEqual(doc);
  });
  it.each(valid)("accepts %s", (_, doc) => {
    expect(() => validate(doc)).not.toThrow();
  });
  it.each(invalid)("rejects %s", (_, doc) => {
    expect(() => validate(doc)).toThrow();
  });
});

describe("homedash.layout placement vectors", () => {
  it.each(vectors.cases)("$image.width x $image.height in $box.width x $box.height", (c) => {
    const at = markerAt(c.image, c.box, c.point);
    expect(at.left).toBeCloseTo(c.at.left, 3);
    expect(at.top).toBeCloseTo(c.at.top, 3);
  });
});
