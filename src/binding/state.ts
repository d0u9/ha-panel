import type { HassEntityState, HassEntityStates } from "home-assistant-js-websocket";

export type Binding =
  | { ok: true; state: HassEntityState; value: string | number; unit?: string }
  | { ok: false; issue: "missing" | "invalid" };

const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
// Scientific notation is numeric input but is outside the decimal grammar.
const exponent = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)[eE][+-]?\d+$/;

export function numericState(raw: string): number | undefined {
  if (!decimal.test(raw)) return undefined;
  const value = +raw;
  return Number.isFinite(value) ? value : undefined;
}

export function unavailableState(raw: string): boolean {
  return raw === "unknown" || raw === "unavailable";
}

export function bind(states: HassEntityStates, entityId: string): Binding {
  return bindState(states[entityId]);
}

export function bindState(state: HassEntityState | undefined): Binding {
  if (!state) return { ok: false, issue: "missing" };

  const raw = state.state;
  const attribute = state.attributes.unit_of_measurement;
  const unit = typeof attribute === "string" ? attribute : undefined;
  if (unavailableState(raw)) return { ok: false, issue: "invalid" };
  const value = numericState(raw);
  if (value !== undefined) return { ok: true, state, value, unit };
  if (!unit && !decimal.test(raw) && !exponent.test(raw)) {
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
