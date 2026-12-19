import type { HassEntityState } from "home-assistant-js-websocket";
import { bindState, entityMetadata, entityName, formatValue, stateText } from "../../binding/state";
import labels from "./en.json";

export function appDeviceReadings(
  ids: readonly string[],
  states: readonly (HassEntityState | undefined)[],
) {
  const readings = ids.map((id, index) => {
    const state = states[index];
    const binding = bindState(state);
    const metadata = binding.ok ? binding.metadata : entityMetadata(state);
    return {
      id,
      name: entityName(id, state),
      value: binding.ok
        ? formatValue(binding.value, metadata.unit)
        : (stateText(state?.state) ?? labels.noState),
      battery: metadata.deviceClass === "battery",
    };
  });
  const updatedAt = states.reduce((latest, state) => {
    const time = typeof state?.last_updated === "string" ? Date.parse(state.last_updated) : NaN;
    return Number.isFinite(time) ? Math.max(latest, time) : latest;
  }, -Infinity);
  return {
    otherReadings: readings.filter((reading) => !reading.battery),
    batteries: readings.filter((reading) => reading.battery),
    updatedAt: Number.isFinite(updatedAt) ? updatedAt : undefined,
  };
}
