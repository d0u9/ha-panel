import type { HassEntityState, HassEntityStates } from "home-assistant-js-websocket";

export type Binding =
  | { ok: true; state: HassEntityState; value: string | number; unit?: string }
  | { ok: false; issue: "missing" | "invalid" };

const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
// Scientific notation is numeric input but is outside the decimal grammar.
const exponent = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)[eE][+-]?\d+$/;

export function bind(states: HassEntityStates, entityId: string): Binding {
  const state = states[entityId];
  if (!state) return { ok: false, issue: "missing" };

  const raw = state.state;
  const attribute = state.attributes.unit_of_measurement;
  const unit = typeof attribute === "string" ? attribute : undefined;
  if (raw === "unknown" || raw === "unavailable") return { ok: false, issue: "invalid" };
  if (decimal.test(raw)) {
    const value = +raw;
    if (Number.isFinite(value)) return { ok: true, state, value, unit };
  } else if (!unit && !exponent.test(raw)) {
    return { ok: true, state, value: raw };
  }
  return { ok: false, issue: "invalid" };
}

export function formatValue(value: string | number, unit?: string, locale?: string): string {
  const formatted =
    typeof value === "number"
      ? new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value)
      : value;
  return unit ? `${formatted} ${unit}` : formatted;
}

export function changedEntities(
  previous: HassEntityStates,
  next: HassEntityStates,
  ids: readonly string[],
): boolean {
  return ids.some((id) => previous[id] !== next[id]);
}
