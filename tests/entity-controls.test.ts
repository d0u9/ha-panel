import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { askSwitch, askSwitchable } from "../src/backend/api";
import { decodeSwitchable } from "../src/backend/use-switches";
import { entityOn } from "../src/binding/state";
import type { BackendMessage, Channel } from "../src/core/channel";
import { createRegistryModel } from "../src/data/registry-model";
import { devicePath, entityPath } from "../src/ha/devices";
import { toEntity } from "../src/ha/entity";
import { DeviceSettings } from "../src/pages/environment/detail/DeviceSettings";
import { isOpenDialog } from "../src/pages/environment/detail/EntityInteractions";
import { Switch } from "../src/theme/Switch";
import { entity } from "./entity-fixtures";

const user = vi.hoisted(() => ({ id: "alice", admin: true }));
vi.mock("../src/ha/session", () => ({ useUser: () => user }));
vi.mock("../src/data/use-registries", () => ({
  useRegistries: () => ({ model: { devicesOf: () => [{ id: "device-a", name: "Example" }] } }),
}));

it("reads on and off, and neither for every other state", () => {
  const on = (state: string) => entityOn(toEntity(entity("switch.example_plug", state)));
  expect(["on", "off", "unavailable", "unknown", "21"].map(on)).toEqual([
    true,
    false,
    undefined,
    undefined,
    undefined,
  ]);
});

it("tells when the value changed apart from when the entity was updated", () => {
  const state = {
    ...entity("switch.example_plug", "on"),
    last_changed: "2026-01-01T10:00:00Z",
    last_updated: "2026-01-01T11:00:00Z",
  };
  expect(toEntity(state)).toMatchObject({
    changedAt: Date.parse("2026-01-01T10:00:00Z"),
    updatedAt: Date.parse("2026-01-01T11:00:00Z"),
  });
});

it("shows a switch as the home reports it, and none to press without a state", () => {
  const markup = (on?: boolean) =>
    renderToStaticMarkup(createElement(Switch, { name: "Example", on, onSwitch: async () => {} }));
  expect(markup(true)).toContain('aria-checked="true"');
  expect(markup(false)).toContain('aria-checked="false"');
  expect(markup(false)).not.toContain("disabled");
  expect(markup()).toContain("disabled");
});

it("links to the device settings for administrators only", () => {
  const markup = () => renderToStaticMarkup(createElement(DeviceSettings, { ids: ["sensor.a"] }));
  user.admin = true;
  expect(markup()).toContain('href="/config/devices/device/device-a"');
  user.admin = false;
  expect(markup()).toBe("");
});

it("reopens only a dialog it can show", () => {
  const dialog = { ids: ["sensor.example"], name: "Example", range: "7d" };
  expect(isOpenDialog(dialog)).toBe(true);
  for (const value of [undefined, { ...dialog, ids: ["no entity"] }, { ...dialog, range: "2y" }])
    expect(isOpenDialog(value)).toBe(false);
});

it("asks the backend with the fields it declares", async () => {
  const asked: BackendMessage[] = [];
  const channel = {
    ask: async (message: BackendMessage) => void asked.push(message),
  } as unknown as Channel;
  await askSwitchable(channel, ["switch.example_plug"]);
  await askSwitch(channel, "switch.example_plug", true);
  expect(asked).toEqual([
    { type: "ha_panel/switchable", entity_ids: ["switch.example_plug"] },
    { type: "ha_panel/switch", entity_id: "switch.example_plug", on: true },
  ]);
});

it("accepts only a list of entity IDs", () => {
  expect(decodeSwitchable(["switch.example_plug"])).toEqual(["switch.example_plug"]);
  for (const value of [undefined, {}, [1]]) expect(() => decodeSwitchable(value)).toThrow();
});

it("names each device of a marker once, in order, and links to its page", () => {
  const on = (id: string, deviceId?: string) => ({ id, platform: "example", deviceId, labels: [] });
  const device = (id: string, name: string) => ({ id, name, labels: [], integrationDomains: [] });
  const model = createRegistryModel({
    entities: [
      on("sensor.example_b", "device-b"),
      on("sensor.example_a", "device-a"),
      on("switch.example_a", "device-a"),
      on("input_boolean.example"),
    ],
    devices: [device("device-a", "Example A"), device("device-b", "Example B")],
    areas: [],
    floors: [],
    labels: [],
  });
  const ids = ["sensor.example_b", "sensor.example_a", "switch.example_a", "input_boolean.example"];
  expect(model.devicesOf(ids)).toEqual([
    { id: "device-a", name: "Example A" },
    { id: "device-b", name: "Example B" },
  ]);
  expect(entityPath("sensor.example_a")).toBe(
    "/config/entities?more-info-entity-id=sensor.example_a&more-info-view=settings",
  );
  expect(devicePath("device/a")).toBe("/config/devices/device/device%2Fa");
});
