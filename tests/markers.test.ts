import { BatteryFullIcon, DropIcon, GaugeIcon, ThermometerIcon } from "@phosphor-icons/react";
import type { HassEntityState } from "home-assistant-js-websocket";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { bindEntity } from "../src/binding/state";
import { toEntity } from "../src/ha/entity";
import {
  markerRenderers,
  renderMarker,
  renderReadings,
} from "../src/pages/environment/markers/registry";
import { entity } from "./entity-fixtures";

const bind = (states: Record<string, HassEntityState>, id: string) =>
  bindEntity(states[id] && toEntity(states[id]));

it.each(Object.keys(markerRenderers))("renders the registered %s domain", (domain) => {
  const id = `${domain}.example`;
  const state =
    domain === "sensor"
      ? entity(id, "21.5", { unit_of_measurement: "°C" })
      : entity(id, "on", { device_class: "door" });
  const expected = domain === "sensor" ? "21.5 °C" : "lucide-door-open";
  expect(renderToStaticMarkup(renderMarker(bind({ [id]: state }, id)))).toContain(expected);
});

it("uses state text for other domains and ? for issues", () => {
  const id = "light.example";
  expect(renderMarker(bind({ [id]: entity(id, "on") }, id))).toBe("on");
  expect(renderMarker(bind({}, id))).toMatchObject({ props: { children: "?" } });
});

it("shows three ordered readings and counts only overflow", () => {
  const readings = ["temperature", "humidity", "pressure", "battery", "power"].map(
    (name, index) => {
      const id = `sensor.example_${name}`;
      const stateText = String(21 + index);
      return {
        id,
        name,
        stateText,
        binding: bind({ [id]: entity(id, stateText, { device_class: name }) }, id),
      };
    },
  );
  const badge = (count: number) =>
    renderToStaticMarkup(renderReadings(readings.slice(0, count), false));
  expect(badge(1)).toBe(renderToStaticMarkup(renderMarker(readings[0].binding)));
  const icon = (Icon: typeof GaugeIcon) =>
    renderToStaticMarkup(
      createElement(Icon, {
        className: "text-accent",
        "aria-hidden": true,
        weight: "duotone",
        size: 16,
      }),
    );
  expect(badge(2)).not.toContain(icon(GaugeIcon));
  const three = badge(3);
  for (const Icon of [ThermometerIcon, DropIcon, GaugeIcon]) expect(three).toContain(icon(Icon));
  expect(three.replace(/<[^>]*>/g, "")).toBe("212223");
  expect(badge(3)).not.toContain("+");
  expect(badge(4)).toContain("+1");
  expect(badge(5)).toContain("+2");
  expect(badge(5)).not.toContain(icon(BatteryFullIcon));
});

it("renders unknown domains and classes with the same value formatting", () => {
  const id = "future_device.example";
  const reading = bind(
    { [id]: entity(id, "12.5", { device_class: "future_class", unit_of_measurement: "widgets" }) },
    id,
  );
  expect(renderToStaticMarkup(renderMarker(reading))).toContain("12.5 widgets");
  const sensor = "sensor.example";
  expect(
    renderToStaticMarkup(
      renderMarker(
        bind({ [sensor]: entity(sensor, "new", { device_class: "future_class" }) }, sensor),
      ),
    ),
  ).toContain("new");
});

it("does not turn an unexpected binary state into an off icon", () => {
  const id = "binary_sensor.example";
  const reading = bind({ [id]: entity(id, "standby", { device_class: "door" }) }, id);
  expect(renderMarker(reading)).toBe("standby");
});
