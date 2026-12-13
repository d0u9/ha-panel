import { html, type TemplateResult } from "lit";
import { type Binding, formatValue } from "../../../binding/state";

type Bound = Extract<Binding, { ok: true }>;
type MarkerRenderer = (binding: Bound, entityId: string) => TemplateResult;

const binaryIcons: Record<string, readonly [off: string, on: string]> = {
  door: ["mdi:door-closed", "mdi:door-open"],
  window: ["mdi:window-closed", "mdi:window-open"],
  motion: ["mdi:motion-sensor-off", "mdi:motion-sensor"],
  occupancy: ["mdi:motion-sensor-off", "mdi:motion-sensor"],
};

const defaultIcons = ["mdi:checkbox-blank-circle-outline", "mdi:checkbox-marked-circle"] as const;

export const markerRenderers: Readonly<Record<string, MarkerRenderer>> = {
  sensor: ({ value, unit }) => html`${formatValue(value, unit)}`,
  binary_sensor: ({ state }) => {
    const icons = binaryIcons[state.attributes.device_class ?? ""] ?? defaultIcons;
    return html`<ha-icon .icon=${icons[state.state === "on" ? 1 : 0]}></ha-icon>`;
  },
};

const fallback: MarkerRenderer = ({ state }) => html`${state.state}`;

export function renderMarker(binding: Binding, id: string): TemplateResult {
  if (!binding.ok) return html`?`;
  const domain = id.split(".", 1)[0];
  return (Object.hasOwn(markerRenderers, domain) ? markerRenderers[domain] : fallback)(binding, id);
}
