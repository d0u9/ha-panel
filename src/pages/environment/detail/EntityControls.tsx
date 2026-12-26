import { useId } from "react";
import { useSwitches } from "../../../backend/use-switches";
import { displayText, entityOn } from "../../../binding/state";
import type { Entity } from "../../../core/entity";
import { useEntities, useEntityFormatter } from "../../../ha/home";
import { DateTime } from "../../../theme/DateTime";
import { Switch } from "../../../theme/Switch";
import labels from "./en.json";

function EntityState({ entity, named }: { entity: Entity; named: boolean }) {
  const format = useEntityFormatter();
  return (
    <span className="min-w-0">
      {named && <span className="wrap-anywhere font-semibold">{entity.name}</span>}
      <span className="block text-xs text-muted">
        <span
          className={`text-base font-semibold ${entityOn(entity) ? "text-accent" : "text-muted"}`}
        >
          {displayText(entity, format)}
        </span>
        {entity.changedAt !== undefined && (
          <>
            {" · "}
            <DateTime value={entity.changedAt} />
          </>
        )}
      </span>
    </span>
  );
}

/** Nothing at all for entities that cannot be operated, or not by this user. */
export function EntityControls({ ids }: { ids: readonly string[] }) {
  const present = useEntities(ids).flatMap((entity) =>
    !entity || entity.unavailable ? [] : entity.id,
  );
  const { switchable, onSwitch } = useSwitches(ids, present.join());
  const entities = useEntities(switchable);
  const heading = useId();
  if (!switchable.length) return null;
  return (
    <section aria-labelledby={heading} className="entity-dialog__controls mb-5">
      <h3 id={heading} className="mb-2 text-sm font-semibold">
        {labels.controls}
      </h3>
      <ul className="grid gap-3">
        {entities.map(
          (entity) =>
            entity && (
              <li key={entity.id} className="text-sm">
                <Switch
                  name={entity.name}
                  on={entityOn(entity)}
                  onSwitch={(on) => onSwitch(entity.id, on)}
                >
                  <EntityState entity={entity} named={ids.length > 1} />
                </Switch>
              </li>
            ),
        )}
      </ul>
    </section>
  );
}
