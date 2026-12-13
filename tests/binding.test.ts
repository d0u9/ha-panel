import { expect, it } from "vitest";
import { bind, formatValue } from "../src/binding/state";
import { entity } from "./entity-fixtures";

const id = "sensor.example_temperature";

it.each([
  ["21.5", 21.5],
  ["-.5", -0.5],
  ["+3", 3],
])("parses decimal %s", (raw, value) => {
  const state = entity(id, raw, { unit_of_measurement: "°C" });
  expect(bind({ [id]: state }, id)).toEqual({ ok: true, state, value, unit: "°C" });
});

it.each(["1e3", "unavailable", "unknown", "21.5junk", " 21.5", "9".repeat(400)])(
  "rejects invalid numeric state %s",
  (raw) => {
    expect(bind({ [id]: entity(id, raw, { unit_of_measurement: "°C" }) }, id)).toEqual({
      ok: false,
      issue: "invalid",
    });
  },
);

it("keeps categorical values and rejects scientific notation without a unit", () => {
  expect(bind({ [id]: entity(id, "home") }, id)).toMatchObject({ ok: true, value: "home" });
  expect(bind({ [id]: entity(id, "1e3") }, id)).toEqual({ ok: false, issue: "invalid" });
  expect(bind({}, id)).toEqual({ ok: false, issue: "missing" });
});

it("formats one decimal with the requested locale", () => {
  expect(formatValue(21.53, "°C", "de-DE")).toBe("21,5 °C");
  expect(formatValue("home", undefined, "de-DE")).toBe("home");
});
