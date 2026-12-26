import { expect, expectTypeOf, it } from "vitest";
import config from "../dev/preview/config.json";
import { previewMount, previewSnapshot } from "../dev/preview/host";
import layout from "../examples/data/layout.json";
import distribution from "../examples/distribution.json";
import entities from "../examples/entities.json";
import {
  decodeCatalog,
  decodePublicationStatus,
  decodeValidation,
} from "../src/backend/distribution";
import type { HassSnapshot, PanelHost } from "../src/ha/host";
import { entity } from "./entity-fixtures";

it("keeps the panel's accepted host properties and HA data contract explicit", () => {
  expectTypeOf<keyof HassSnapshot>().toEqualTypeOf<
    "states" | "connection" | "fetchWithAuth" | "panels" | "user" | "themes" | "formatEntityState"
  >();
  expectTypeOf<Exclude<keyof PanelHost, keyof HTMLElement>>().toEqualTypeOf<
    "hass" | "panel" | "route" | "narrow"
  >();
});

it("passes only the declared data and preserves HA state and context identities", () => {
  const states = { example: entity("sensor.example_temperature", "21") };
  const data = { states, mockEntities: {}, extra: true };
  const context = {
    panels: config.panels,
    user: { id: config.userId, is_admin: true },
    themes: { darkMode: false },
  };
  const snapshot = previewSnapshot(data, context);
  expect(Object.keys(snapshot).sort()).toEqual([
    "connection",
    "fetchWithAuth",
    "panels",
    "states",
    "themes",
    "user",
  ]);
  expect(snapshot.states).toBe(states);
  expect(snapshot.panels).toBe(context.panels);
  expect(snapshot.user).toBe(context.user);
  expect(snapshot.themes).toBe(context.themes);
});

it("mounts the same panel and route properties as HA for home and settings links", () => {
  expect(previewMount(config.panels, "/")).toEqual({
    panel: config.panels["ha-panel"],
    route: { prefix: "/ha-panel", path: "" },
  });
  expect(previewMount(config.panels, "/ha-panel/environment")).toEqual({
    panel: config.panels["ha-panel"],
    route: { prefix: "/ha-panel", path: "/environment" },
  });
  expect(previewMount(config.panels, "/ha-panel-settings").panel).toBe(
    config.panels["ha-panel-settings"],
  );
  expect(previewMount(config.panels, "/unknown").panel).toBeUndefined();
});

it("answers for n8n with invented data the panel accepts", () => {
  const { scope } = decodeCatalog(distribution.schema);
  expect(decodePublicationStatus(distribution.status).scope).toBe(scope);
  expect(decodeValidation(distribution.validation)).toMatchObject({ scope, valid: true });
});

it("provides one invented demo entity for every example floor plan reference", () => {
  const ids = new Set(entities.map(({ entity_id }) => entity_id));
  expect(ids.size).toBe(entities.length);
  expect(layout.items.flatMap(({ refs }) => refs).filter((id) => !ids.has(id))).toEqual([]);
});
