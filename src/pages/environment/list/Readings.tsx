import { Activity, ChartNoAxesCombined, Eye, EyeOff, Unplug } from "lucide-react";
import { useEntityTrigger } from "../detail/EntityInteractions";
import { readingIcon } from "../markers/registry";
import type { EntityReading } from "../usePlacedEntities";
import labels from "./en.json";

export type ReadingColumn = "name" | "id" | "value";

export interface EntityVisibility {
  hidden(id: string): boolean;
  toggle(id: string): void;
}

export function ReadingCards({
  readings,
  visibility,
}: {
  readings: readonly EntityReading[];
  visibility?: EntityVisibility;
}) {
  const history = useEntityTrigger();
  return (
    <ul className="reading-cards__grid">
      {readings.map(({ id, name, binding, display }) => (
        <li key={id} data-hidden={visibility?.hidden(id) || undefined}>
          <button
            className="reading-card"
            type="button"
            title={id}
            data-issue={binding.ok ? undefined : binding.issue}
            {...history({ ids: [id], name })}
          >
            <span className="reading-card__icon">
              {binding.ok ? (
                (readingIcon(binding, 22) ?? (
                  <Activity className="text-muted" size={20} aria-hidden="true" />
                ))
              ) : (
                <span className="alert-chip size-9 p-0">
                  <Unplug size={20} aria-hidden="true" />
                </span>
              )}
            </span>
            <span className="reading-card__name">{name}</span>
            <span className="reading-card__value" title={display}>
              {display}
            </span>
          </button>
          {visibility && <VisibilityButton id={id} name={name} visibility={visibility} />}
        </li>
      ))}
    </ul>
  );
}

/** Hides one entity from every panel view through the entity policy. */
function VisibilityButton({
  id,
  name,
  visibility,
}: {
  id: string;
  name: string;
  visibility: EntityVisibility;
}) {
  const hidden = visibility.hidden(id);
  const label = hidden ? labels.showEntity : labels.hideEntity;
  const Icon = hidden ? Eye : EyeOff;
  return (
    <button
      type="button"
      className="reading-hide"
      aria-label={`${label} ${name}`}
      title={label}
      onClick={() => visibility.toggle(id)}
    >
      <Icon size={15} aria-hidden="true" />
    </button>
  );
}

export function readingValue(reading: EntityReading, column: ReadingColumn) {
  if (column !== "value") return reading[column];
  const { binding } = reading;
  return binding.ok && typeof binding.value === "number" ? binding.value : reading.stateText;
}

export function ReadingRows({
  readings,
  visibility,
}: {
  readings: readonly EntityReading[];
  visibility?: EntityVisibility;
}) {
  const history = useEntityTrigger();
  return (
    <ul className="reading-list__rows">
      {readings.map(({ id, name, binding, display }) => (
        <li key={id} data-hidden={visibility?.hidden(id) || undefined}>
          <button
            className="reading-list__row reading-list__columns"
            type="button"
            data-issue={binding.ok ? undefined : binding.issue}
            {...history({ ids: [id], name })}
          >
            <span className="reading-list__name">{name}</span>
            <span className="reading-list__entity-id">{id}</span>
            <span className="reading-list__value">
              {binding.ok ? (
                display
              ) : (
                <span className="alert-chip">
                  <Unplug size={14} aria-hidden="true" /> {display}
                </span>
              )}
            </span>
            <ChartNoAxesCombined className="reading-list__history" size={16} aria-hidden="true" />
          </button>
          {visibility && <VisibilityButton id={id} name={name} visibility={visibility} />}
        </li>
      ))}
    </ul>
  );
}
