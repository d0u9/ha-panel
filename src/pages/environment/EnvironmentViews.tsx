import { List, Map as MapIcon } from "lucide-react";
import type { KeyboardEvent } from "react";
import { formatValue } from "../../binding/state";
import { useHistoryTrigger } from "./history/HistoryInteractions";
import type { Layout } from "./layout/model";
import { canShowEntity, usePlacedEntities } from "./usePlacedEntities";

const views = [
  { id: "floor", title: "Floor plan", Icon: MapIcon },
  { id: "list", title: "List", Icon: List },
] as const;

export type EnvironmentView = (typeof views)[number]["id"];

export function EnvironmentTabs({
  prefix,
  view,
  onSelect,
}: {
  prefix: string;
  view: EnvironmentView;
  onSelect: (view: EnvironmentView) => void;
}) {
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = views.findIndex(({ id }) => id === view);
    const last = views.length - 1;
    const next = {
      ArrowLeft: index === 0 ? last : index - 1,
      ArrowRight: index === last ? 0 : index + 1,
      Home: 0,
      End: last,
    }[event.key];
    if (next === undefined) return;

    event.preventDefault();
    event.currentTarget.querySelectorAll("button")[next]?.focus();
    onSelect(views[next].id);
  }

  return (
    <div
      className="environment-tabs"
      role="tablist"
      aria-label="Environment views"
      onKeyDown={onKeyDown}
    >
      {views.map(({ id, title, Icon }) => (
        <button
          type="button"
          className="panel-control"
          role="tab"
          key={id}
          id={`${prefix}-${id}-tab`}
          aria-selected={id === view}
          aria-controls={`${prefix}-${id}-view`}
          tabIndex={id === view ? 0 : -1}
          onClick={() => onSelect(id)}
        >
          <Icon aria-hidden="true" size={15} />
          {title}
        </button>
      ))}
    </div>
  );
}

export function EnvironmentList({ layout, admin }: { layout: Layout; admin: boolean }) {
  const entities = usePlacedEntities(layout).filter((entity) => canShowEntity(entity, admin));
  const history = useHistoryTrigger();
  return (
    <div className="panel-card max-w-3xl">
      {entities.length === 0 ? (
        <p className="px-2 py-3 text-sm text-muted">No markers on the floor plan.</p>
      ) : (
        <ul>
          {entities.map(({ id, name, binding, stateText }) => (
            <li key={id} className="border-b border-divider/60 last:border-b-0">
              <button
                className="entity-row flex items-center justify-between gap-4"
                type="button"
                {...history({ ids: [id], name })}
              >
                <span className="min-w-0 wrap-anywhere">
                  <span className="block text-sm leading-snug font-semibold">{name}</span>
                  <span className="mt-0.5 block text-xs text-muted">{id}</span>
                </span>
                <span className="inline-flex shrink-0 items-center gap-1.5 text-sm font-medium tabular-nums">
                  {binding.ok ? formatValue(binding.value, binding.unit) : stateText}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
