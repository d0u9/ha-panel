import type { HassEntityState } from "home-assistant-js-websocket";
import {
  type Automation,
  type Binding,
  type Entity,
  type EntityMetadata,
  entityDomain,
  type StateValue,
} from "../core/entity";
import type { HistorySample } from "../core/history";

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

function stateText(raw: unknown): string | undefined {
  return typeof raw === "string" || (typeof raw === "number" && Number.isFinite(raw))
    ? String(raw)
    : undefined;
}

export function entityMetadata(state?: HassEntityState): EntityMetadata {
  const attributes = state?.attributes;
  const id = textAttribute(state?.entity_id);
  const domain = id && entityDomain(id);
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

function onOff(raw: unknown): boolean | undefined {
  return raw === "on" ? true : raw === "off" ? false : undefined;
}

function readValue(
  raw: unknown,
  metadata: EntityMetadata,
  history: boolean,
): StateValue | undefined {
  const text = stateText(raw);
  if (text === undefined || unavailableState(raw)) return undefined;
  const on = onOff(text);
  const categorical = {
    kind: "categorical",
    value: text,
    ...(on !== undefined && { on }),
  } as const;
  if (metadata.mode === "binary" && on !== undefined) return { kind: "binary", value: on };
  if (metadata.mode === "categorical" || metadata.mode === "binary") {
    return categorical;
  }
  const value = numericState(raw);
  if (value !== undefined) return { kind: "numeric", value };
  if (history || (metadata.mode === "inferred" && !decimal.test(text) && !exponent.test(text))) {
    return categorical;
  }
  return undefined;
}

function bindState(state: HassEntityState, metadata: EntityMetadata): Binding {
  const reading = readValue(state.state, metadata, false);
  return reading ? { ok: true, metadata, ...reading } : { ok: false, issue: "invalid" };
}

function readTime(value: unknown) {
  const time = Date.parse(textAttribute(value) ?? "");
  return Number.isFinite(time) ? time : undefined;
}

/** The panel's view of a state. */
export function toEntity(state: HassEntityState): Entity {
  const metadata = entityMetadata(state);
  return {
    id: state.entity_id,
    name: textAttribute(state.attributes?.friendly_name) ?? state.entity_id,
    metadata,
    binding: bindState(state, metadata),
    text: stateText(state.state),
    unavailable: unavailableState(state.state),
    details: state.attributes,
    changedAt: readTime(state.last_changed),
    updatedAt: readTime(state.last_updated),
  };
}

/** Gives the same entity for the same state, which HA never changes, and finds the state again. */
export function createEntityCache() {
  const entities = new WeakMap<HassEntityState, Entity>();
  const origins = new WeakMap<Entity, HassEntityState>();
  return {
    toEntity(state: HassEntityState): Entity {
      const known = entities.get(state);
      if (known) return known;
      const entity = toEntity(state);
      entities.set(state, entity);
      origins.set(entity, state);
      return entity;
    },
    stateOf: (entity: Entity) => origins.get(entity),
  };
}

/** HA's own display of an entity: translated, with the user's number, date and time settings. */
export function entityFormatter(
  stateOf: (entity: Entity) => HassEntityState | undefined,
  format?: (state: HassEntityState) => string,
) {
  return (
    format &&
    ((entity: Entity) => {
      const state = stateOf(entity);
      return state && format(state);
    })
  );
}

export interface RecordedState {
  time: number;
  state: string | number;
}

export function bindHistory(
  samples: readonly RecordedState[],
  metadata: EntityMetadata = entityMetadata(),
): HistorySample[] {
  return samples.map(({ time, state }) => ({ time, reading: readValue(state, metadata, true) }));
}

/** Undefined for other entities and for an automation HA only remembers. */
export function toAutomation(state: HassEntityState): Automation | undefined {
  if (entityMetadata(state).domain !== "automation" || state.attributes.restored === true)
    return undefined;
  const { id, name } = toEntity(state);
  const raw = state.attributes.last_triggered;
  const on = onOff(state.state);
  return {
    id,
    name,
    status: on === undefined ? "broken" : on ? "enabled" : "disabled",
    // HA reports null for one that never ran, and nothing for one it could not load.
    lastTriggered: raw === null ? null : readTime(raw),
  };
}

/** An available update's facts; undefined for other entities and when nothing is to install. */
export function updateState(state: HassEntityState) {
  if (entityMetadata(state).domain !== "update" || state.state !== "on") return undefined;
  const { title, installed_version, latest_version } = state.attributes;
  return {
    title: textAttribute(title),
    installed: textAttribute(installed_version),
    latest: textAttribute(latest_version),
  };
}

/** A timestamp entity's time in milliseconds; null when HA has none, undefined when unreadable. */
export function timeState(state?: HassEntityState) {
  return readTime(state?.state) ?? (state?.state === "unknown" ? null : undefined);
}

/** Whether only the state value may differ, so names and attributes are the same. */
export function sameAttributes(next: HassEntityState, previous: HassEntityState) {
  return next.attributes === previous.attributes;
}
