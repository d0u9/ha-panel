import type { HassEntityState } from "home-assistant-js-websocket";
import fixtures from "../../examples/registries.json";
import health from "../../examples/system-health.json";
import { registryDefinitions } from "../../src/data/collections/registries";
import type { RegistryKind } from "../../src/data/registry-model";
import type { PreviewData } from "./host";

type DemoEntity = Pick<HassEntityState, "entity_id" | "state" | "attributes">;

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
