import type { Binding, Entity, EntityMetadata } from "../core/entity";
import text from "./en.json";

const missing: Binding = { ok: false, issue: "missing" };
const unknown: EntityMetadata = { mode: "inferred" };

export function bindEntity(entity?: Entity): Binding {
  return entity?.binding ?? missing;
}

export function metadataOf(entity?: Entity): EntityMetadata {
  return entity?.metadata ?? unknown;
}

/** The value as the home writes it, or why there is none. */
export function valueText(entity?: Entity): string {
  return entity ? (entity.text ?? text.invalid) : text.missing;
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
          ? text.on
          : text.off
        : value;
  return unit ? `${formatted} ${unit}` : formatted;
}

/** A usable value with its unit, else what the entity says instead. */
export function readingText(entity: Entity | undefined, otherwise = valueText(entity)): string {
  const binding = bindEntity(entity);
  return binding.ok ? formatValue(binding.value, binding.metadata.unit) : otherwise;
}

/** The text a reading shows: the home's own formatting where it offers one, else the binding's. */
export function displayText(
  entity: Entity | undefined,
  format?: (entity: Entity) => string | undefined,
): string {
  return (entity && format?.(entity)) ?? readingText(entity);
}
