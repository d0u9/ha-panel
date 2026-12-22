import type { HassEntityState, HassEntityStates } from "home-assistant-js-websocket";
import type { HistorySample } from "../core/history";

export type StateValue =
  | { kind: "numeric"; value: number }
  | { kind: "categorical"; value: string }
  | { kind: "binary"; value: boolean };

export interface EntityMetadata {
  domain?: string;
  deviceClass?: string;
  unit?: string;
  mode: "binary" | "categorical" | "numeric" | "inferred";
}

export type Binding =
  | ({ ok: true; metadata: EntityMetadata } & StateValue)
  | { ok: false; issue: "missing" | "invalid" };

const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
// Scientific notation is numeric input but is outside the decimal grammar.
const exponent = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)[eE][+-]?\d+$/;

function numericState(raw: unknown): number | undefined {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : undefined;
  if (typeof raw !== "string" || !decimal.test(raw)) return undefined;
  const value = +raw;
  return Number.isFinite(value) ? value : undefined;
}

function textAttribute(value: unknown): string | undefined {
  return typeof value === "string" && value.length ? value : undefined;
}

export function entityName(id: string, state?: HassEntityState): string {
  return textAttribute(state?.attributes?.friendly_name) ?? id;
}

export function stateText(raw: unknown): string | undefined {
  return typeof raw === "string" || (typeof raw === "number" && Number.isFinite(raw))
    ? String(raw)
    : undefined;
}

export function entityMetadata(state?: HassEntityState): EntityMetadata {
  const attributes = state?.attributes;
  const domain = textAttribute(state?.entity_id)?.split(".", 1)[0];
  const deviceClass = textAttribute(attributes?.device_class);
  const unit = textAttribute(attributes?.unit_of_measurement);
  const stateClass = attributes?.state_class;
  const numeric =
    (domain === "sensor" && Boolean(unit)) ||
    stateClass === "measurement" ||
    stateClass === "total" ||
    stateClass === "total_increasing";
  const options = attributes?.options;
  const categorical =
    deviceClass === "enum" ||
    (Array.isArray(options) && options.every((option) => typeof option === "string"));
  const mode =
    domain === "binary_sensor"
      ? "binary"
      : categorical
        ? "categorical"
        : numeric
          ? "numeric"
          : "inferred";
  return { domain, deviceClass, unit, mode };
}

function unavailableState(raw: unknown): boolean {
  return raw === "unknown" || raw === "unavailable";
}

function readValue(
  raw: unknown,
  metadata: EntityMetadata,
  history: boolean,
): StateValue | undefined {
  const text = stateText(raw);
  if (text === undefined || unavailableState(raw)) return undefined;
  if (metadata.mode === "binary" && (text === "on" || text === "off")) {
    return { kind: "binary", value: text === "on" };
  }
  if (metadata.mode === "categorical" || metadata.mode === "binary") {
    return { kind: "categorical", value: text };
  }
  const value = numericState(raw);
  if (value !== undefined) return { kind: "numeric", value };
  if (history || (metadata.mode === "inferred" && !decimal.test(text) && !exponent.test(text))) {
    return { kind: "categorical", value: text };
  }
  return undefined;
}

export function bind(states: HassEntityStates, entityId: string): Binding {
  return bindState(states[entityId]);
}

export function bindState(state: HassEntityState | undefined): Binding {
  if (!state) return { ok: false, issue: "missing" };
  const metadata = entityMetadata(state);
  const reading = readValue(state.state, metadata, false);
  if (!reading) return { ok: false, issue: "invalid" };
  return { ok: true, metadata, ...reading };
}

export interface BoundHistorySample {
  time: number;
  reading?: StateValue;
}

export function bindHistory(
  samples: readonly HistorySample[],
  metadata: EntityMetadata,
): BoundHistorySample[] {
  return samples.map(({ time, state }) => ({ time, reading: readValue(state, metadata, true) }));
}

export function formatValue(
  value: string | number | boolean,
  unit?: string,
  locale?: string,
): string {
  const formatted =
    typeof value === "number"
      ? new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value)
      : typeof value === "boolean"
        ? value
          ? "on"
          : "off"
        : value;
  return unit ? `${formatted} ${unit}` : formatted;
}

/** The text a reading shows: HA's formatting when the host offers it, else the binding's. */
export function displayState(
  state: HassEntityState | undefined,
  format?: (state: HassEntityState) => string,
): string {
  if (state && format) return format(state);
  const binding = bindState(state);
  if (binding.ok) return formatValue(binding.value, binding.metadata.unit);
  return stateText(state?.state) ?? (state ? "Invalid" : "Missing");
}

/** An automation's own facts; undefined for other entities and for one HA only remembers. */
export function automationState(state?: HassEntityState) {
  if (entityMetadata(state).domain !== "automation" || state?.attributes.restored === true)
    return undefined;
  const raw = state?.attributes.last_triggered;
  const time = Date.parse(textAttribute(raw) ?? "");
  // HA reports null for one that never ran, and nothing for one it could not load.
  const lastTriggered = Number.isFinite(time) ? time : raw === null ? null : undefined;
  const status =
    state?.state === "on" ? "enabled" : state?.state === "off" ? "disabled" : "unavailable";
  return { status, lastTriggered } as const;
}

/** An available update's facts; undefined for other entities and when nothing is to install. */
export function updateState(state?: HassEntityState) {
  if (entityMetadata(state).domain !== "update" || state?.state !== "on") return undefined;
  const { title, installed_version, latest_version } = state.attributes;
  return {
    title: textAttribute(title),
    installed: textAttribute(installed_version),
    latest: textAttribute(latest_version),
  };
}

/** A timestamp entity's time in milliseconds; null when HA has none, undefined when unreadable. */
export function timeState(state?: HassEntityState) {
  const time = Date.parse(textAttribute(state?.state) ?? "");
  return Number.isFinite(time) ? time : state?.state === "unknown" ? null : undefined;
}

/** Whether only the state value may differ, so names and attributes are the same. */
export function sameAttributes(next: HassEntityState, previous: HassEntityState) {
  return next.attributes === previous.attributes;
}

export function entityDetails(state?: HassEntityState) {
  return {
    value: stateText(state?.state),
    unavailable: unavailableState(state?.state),
    details: state?.attributes,
  };
}
