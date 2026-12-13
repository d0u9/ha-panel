import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { bind } from "../src/binding/state";
import { markerRenderers, renderMarker } from "../src/pages/environment/markers/registry";
import { entity } from "./entity-fixtures";

it.each(Object.keys(markerRenderers))("renders the registered %s domain", (domain) => {
  const id = `${domain}.example`;
  const state =
    domain === "sensor"
      ? entity(id, "21.5", { unit_of_measurement: "°C" })
      : entity(id, "on", { device_class: "door" });
  const expected = domain === "sensor" ? "21.5 °C" : "lucide-door-open";
  expect(renderToStaticMarkup(renderMarker(bind({ [id]: state }, id), id))).toContain(expected);
});

it("uses state text for other domains and ? for issues", () => {
  const id = "light.example";
  expect(renderMarker(bind({ [id]: entity(id, "on") }, id), id)).toBe("on");
  expect(renderMarker(bind({}, id), id)).toBe("?");
});
