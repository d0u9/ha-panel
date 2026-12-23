import type { HassEntityState } from "home-assistant-js-websocket";
import { expect, it } from "vitest";
import { bindEntity, formatValue, readingText, valueText } from "../src/binding/state";
import { createEntityCache, toEntity } from "../src/ha/entity";
import { entity } from "./entity-fixtures";

const bindState = (state: HassEntityState) => toEntity(state).binding;
const bind = (states: Record<string, HassEntityState>, key: string) =>
  bindEntity(states[key] && toEntity(states[key]));

const id = "sensor.example_temperature";

it.each([
  ["21.5", 21.5],
  ["-.5", -0.5],
  ["+3", 3],
])("parses decimal %s", (raw, value) => {
  const state = entity(id, raw, { unit_of_measurement: "°C" });
  expect(bind({ [id]: state }, id)).toMatchObject({
    ok: true,
    kind: "numeric",
    value,
    metadata: { unit: "°C" },
  });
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

it("uses runtime enum metadata to preserve numeric-looking states verbatim", () => {
  expect(bindState(entity("sensor.example_mode", "001", { device_class: "enum" }))).toMatchObject({
    ok: true,
    kind: "categorical",
    value: "001",
  });
  expect(
    bindState(entity("select.example_mode", "007", { options: ["007", "008"] })),
  ).toMatchObject({
    ok: true,
    kind: "categorical",
    value: "007",
  });
});

it("distinguishes binary values only for a documented binary entity", () => {
  const binary = (raw: string) => bindState(entity("binary_sensor.example", raw));
  expect(binary("on")).toMatchObject({ ok: true, kind: "binary", value: true });
  expect(binary("off")).toMatchObject({ ok: true, kind: "binary", value: false });
  expect(binary("standby")).toMatchObject({ ok: true, kind: "categorical", value: "standby" });
  expect(bindState(entity("future_device.example", "off"))).toMatchObject({
    ok: true,
    kind: "categorical",
    value: "off",
  });
});

it("permits unrecognized domains and device classes and validates optional metadata", () => {
  expect(
    bindState(
      entity("future_device.example", "12.5", {
        device_class: "future_class",
        unit_of_measurement: "widgets",
      }),
    ),
  ).toMatchObject({
    ok: true,
    kind: "numeric",
    value: 12.5,
    metadata: { deviceClass: "future_class", unit: "widgets" },
  });
  expect(
    bindState(entity("future_device.example", "active", { unit_of_measurement: "widgets" })),
  ).toMatchObject({
    ok: true,
    kind: "categorical",
    value: "active",
  });
  expect(bindState(entity("sensor.example", "broken", { state_class: "measurement" }))).toEqual({
    ok: false,
    issue: "invalid",
  });
});

it("handles runtime numeric values and ignores malformed optional metadata safely", () => {
  const id = "future_device.example";
  const state = {
    ...entity(id, "0"),
    state: 12.5,
    attributes: { friendly_name: 42, unit_of_measurement: {}, device_class: {}, options: [{}] },
  } as unknown as HassEntityState;
  expect(toEntity(state).name).toBe(id);
  expect(bindState(state)).toMatchObject({
    ok: true,
    kind: "numeric",
    value: 12.5,
    metadata: { mode: "inferred", unit: undefined, deviceClass: undefined },
  });
});

it("says what an entity without a usable value shows", () => {
  const unavailable = toEntity(entity(id, "unavailable", { unit_of_measurement: "°C" }));
  expect(unavailable).toMatchObject({ text: "unavailable", unavailable: true });
  expect(readingText(unavailable)).toBe("unavailable");
  expect(valueText(undefined)).toBe("Missing");
  const unreadable = { ...entity(id, ""), state: {} } as unknown as HassEntityState;
  expect(valueText(toEntity(unreadable))).toBe("Invalid");
});

it("gives the same entity for the same state, so an unchanged one renders nothing", () => {
  const state = entity(id, "21");
  const cache = createEntityCache();
  expect(cache.toEntity(state)).toBe(cache.toEntity(state));
  expect(cache.toEntity({ ...state })).not.toBe(cache.toEntity(state));
  expect(cache.stateOf(cache.toEntity(state))).toBe(state);
  expect(createEntityCache().stateOf(cache.toEntity(state))).toBeUndefined();
});
