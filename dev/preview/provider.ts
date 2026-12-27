import type { HassEntityState } from "home-assistant-js-websocket";
import automations from "../../examples/automations.json";
import distribution from "../../examples/distribution.json";
import fixtures from "../../examples/registries.json";
import health from "../../examples/system-health.json";
import { entityDomain } from "../../src/core/entity";
import { ownEntry } from "../../src/core/record";
import type { RegistryKind } from "../../src/core/registry";
import { registryDefinitions } from "../../src/ha/registries";
import type { PreviewData } from "./host";

type DemoEntity = Pick<HassEntityState, "entity_id" | "state" | "attributes">;

const switches = new Set(["automation", "input_boolean", "switch"]);

interface DemoProvider extends HTMLElement {
  entities: DemoEntity[];
  readonly updateComplete: Promise<unknown>;
  readonly hass: PreviewData & {
    mockEntities: Record<string, { update(change: Pick<DemoEntity, "state">): void }>;
    mockWS(
      command: string,
      reply: (message: unknown, hass: unknown, send: (event: unknown) => void) => unknown,
    ): void;
  };
}

/** The invented home lets every user switch its switches. */
function mockSwitches({ hass }: DemoProvider) {
  hass.mockWS("ha_panel/switchable", (message) =>
    (message as { entity_ids: string[] }).entity_ids.filter((id) => switches.has(entityDomain(id))),
  );
  hass.mockWS("ha_panel/switch", (message) => {
    const { entity_id, on } = message as { entity_id: string; on: boolean };
    hass.mockEntities[entity_id].update({ state: on ? "on" : "off" });
    return null;
  });
}

/** External demo element, documented at https://demo.home-assistant.io/components.html. */
export async function loadProvider(url: string, entities: DemoEntity[]) {
  await import(/* @vite-ignore */ url);
  const provider = document.querySelector<DemoProvider>("ha-embed-provider");
  if (!provider || !customElements.get("ha-embed-provider")) {
    throw new Error("The Home Assistant demo did not register its provider.");
  }
  await provider.updateComplete;
  provider.entities = entities;
  await provider.updateComplete;
  if (!provider.hass?.states || !provider.hass.connection) {
    throw new Error("The Home Assistant demo does not expose the required data.");
  }
  const responses: Record<RegistryKind, unknown> = fixtures;
  for (const [kind, definition] of Object.entries(registryDefinitions)) {
    provider.hass.mockWS(definition.command, () => responses[kind as RegistryKind]);
  }
  provider.hass.mockWS("ha_panel/subscribe", () => null);
  provider.hass.mockWS("ha_panel/entity_policy_status", () => ({ failures: [] }));
  provider.hass.mockWS("ha_panel/distribution_schema", () => distribution.schema);
  provider.hass.mockWS("ha_panel/distribution_status", () => distribution.status);
  provider.hass.mockWS("ha_panel/distribution_validate", () => distribution.validation);
  provider.hass.mockWS("ha_panel/device_references", (message) =>
    Object.fromEntries(
      (message as { device_ids: string[] }).device_ids.map((id) => [
        id,
        [{ identifier: ["example_integration", id] }],
      ]),
    ),
  );
  mockSwitches(provider);
  provider.hass.mockWS("automation/config", (message) => ({
    config: ownEntry<unknown>(automations, (message as { entity_id: string }).entity_id) ?? null,
  }));
  for (const [command, reply] of Object.entries(health.replies)) {
    provider.hass.mockWS(command, () => reply);
  }
  for (const [command, message] of Object.entries(health.subscriptions)) {
    provider.hass.mockWS(command, (_message, _hass, send) => {
      send(message);
      return () => {};
    });
  }
  return provider;
}
