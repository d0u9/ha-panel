import { expect, it } from "vitest";
import { panelNavigation } from "../src/app/navigation";
import { subpages } from "../src/app/registry";
import { appDeviceReadings } from "../src/pages/app-devices/model";
import { entity } from "./entity-fixtures";

it("places App Devices between Environment and Settings and routes to it from the panel", () => {
  const panel = { url_path: "my-home", config: { my_home: {} } };
  const settings = {
    url_path: "my-home-settings",
    require_admin: true,
    config: { my_home: { entry: "settings" } },
  };
  const panels = { "my-home": panel, "my-home-settings": settings };
  const nav = panelNavigation(
    subpages,
    panel,
    { prefix: "/my-home", path: "/app-devices" },
    panels,
    true,
  );
  expect(nav.links.map(({ id }) => id)).toEqual(["environment", "app-devices", "settings"]);
  expect(nav.selected?.id).toBe("app-devices");
  expect(
    panelNavigation(subpages, panel, { prefix: "/my-home", path: "/app-devices" }, panels, false)
      .selected?.id,
  ).toBe("app-devices");
});

it("reports available app readings without assuming battery entity names or a fixed sensor inventory", () => {
  const battery = "sensor.example_charge";
  const arbitrary = "future_device.example";
  const absent = "sensor.example_missing";
  const result = appDeviceReadings(
    [battery, arbitrary, absent],
    [
      {
        ...entity(battery, "82", { device_class: "battery", unit_of_measurement: "%" }),
        last_updated: "2026-01-01T10:00:00Z",
      },
      { ...entity(arbitrary, "custom reading"), last_updated: "2026-01-01T11:00:00Z" },
      undefined,
    ],
  );
  expect(
    [...result.batteries, ...result.otherReadings].map(({ id, value }) => [id, value]),
  ).toEqual([
    [battery, "82 %"],
    [arbitrary, "custom reading"],
    [absent, "No state available"],
  ]);
  expect(result.batteries.map(({ id }) => id)).toEqual([battery]);
  expect(result.updatedAt).toBe(Date.parse("2026-01-01T11:00:00Z"));
});

it("keeps devices with no readings and ignores invalid update timestamps", () => {
  expect(appDeviceReadings([], [])).toEqual({
    otherReadings: [],
    batteries: [],
    updatedAt: undefined,
  });
  expect(
    appDeviceReadings(["sensor.example"], [entity("sensor.example", "unavailable")]).updatedAt,
  ).toBeUndefined();
});
