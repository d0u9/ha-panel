import type { HassEntityState } from "home-assistant-js-websocket";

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
