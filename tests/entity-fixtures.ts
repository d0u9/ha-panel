import type { HassEntityState } from "home-assistant-js-websocket";
import type { Entities } from "../src/core/entity";
import { toEntity } from "../src/ha/entity";

export function entity(
  entity_id: string,
  state: string,
  attributes: HassEntityState["attributes"] = {},
): HassEntityState {
  return {
    entity_id,
    state,
    attributes,
    last_changed: "",
    last_updated: "",
    context: { id: "", parent_id: null, user_id: null },
  };
}

/** The same entities as the panel sees them. */
export function entitiesOf(states: Readonly<Record<string, HassEntityState>>): Entities {
  return Object.fromEntries(Object.entries(states).map(([id, state]) => [id, toEntity(state)]));
}
