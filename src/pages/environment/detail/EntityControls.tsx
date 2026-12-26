import { useId, useState } from "react";
import { useSwitches } from "../../../backend/use-switches";
import { displayText, entityOn } from "../../../binding/state";
import type { Entity } from "../../../core/entity";
import { messageOf } from "../../../core/error";
import { useEntities, useEntityFormatter } from "../../../ha/home";
import { DateTime } from "../../../theme/DateTime";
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

function EntitySwitch({
  entity,
  named,
  onSwitch,
}: {
  entity: Entity;
  named: boolean;
  onSwitch: (id: string, on: boolean) => Promise<void>;
}) {
  const on = entityOn(entity);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function change(on: boolean) {
    if (pending) return;
    setPending(true);
    setError(undefined);
    try {
      await onSwitch(entity.id, on);
    } catch (reason) {
      setError(messageOf(reason, labels.failed));
    } finally {
      setPending(false);
    }
  }

  return (
    <li>
      <label className="flex items-center justify-between gap-4 text-sm">
        <EntityState entity={entity} named={named} />
        {/* It shows the entity's own state, so it moves once Home Assistant reports the change. */}
        <input
          type="checkbox"
          role="switch"
          className="panel-switch"
          aria-label={entity.name}
          checked={on === true}
          aria-checked={on === true}
          disabled={on === undefined}
          aria-busy={pending}
          onChange={(event) => void change(event.currentTarget.checked)}
        />
      </label>
      {error && (
        <p role="alert" className="mt-1 text-sm">
          {error}
        </p>
      )}
    </li>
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
              <EntitySwitch
                key={entity.id}
                entity={entity}
                named={ids.length > 1}
                onSwitch={onSwitch}
              />
            ),
        )}
      </ul>
    </section>
  );
}
