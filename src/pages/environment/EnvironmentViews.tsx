import { ChartNoAxesCombined, DoorOpen, List, Map as MapIcon, Search } from "lucide-react";
import { type KeyboardEvent, useState } from "react";
import { formatValue } from "../../binding/state";
import { useRegistries } from "../../data/use-registries";
import { ariaSort, SortButton } from "../../theme/SortButton";
import { type SortState, sortBy } from "../../theme/sort";
import historyLabels from "./history/en.json";
import { useHistoryTrigger } from "./history/HistoryInteractions";
import type { Layout } from "./layout/model";
import labels from "./list/en.json";
import {
  defaultGrouping,
  type GroupingId,
  groupings,
  groupReadings,
  readingGroupContext,
} from "./list/grouping/registry";
import {
  canShowEntity,
  type EntityReading,
  usePlacedEntities,
  useRoomEntities,
} from "./usePlacedEntities";

const views = [
  { id: "floor", title: "Floor plan", Icon: MapIcon },
  { id: "room", title: labels.room, Icon: DoorOpen },
  { id: "room-history", title: historyLabels.roomHistory, Icon: ChartNoAxesCombined },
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
      className="environment-tabs max-w-full flex-wrap"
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

type ReadingColumn = "name" | "id" | "value";

function readingValue(reading: EntityReading, column: ReadingColumn) {
  if (column !== "value") return reading[column];
  const { binding } = reading;
  return binding.ok && typeof binding.value === "number" ? binding.value : reading.stateText;
}

function ReadingRows({ readings }: { readings: readonly EntityReading[] }) {
  const history = useHistoryTrigger();
  return (
    <ul className="reading-list__rows">
      {readings.map(({ id, name, binding, stateText }) => (
        <li key={id}>
          <button
            className="reading-list__row reading-list__columns"
            type="button"
            data-issue={binding.ok ? undefined : binding.issue}
            {...history({ ids: [id], name })}
          >
            <span className="reading-list__name">{name}</span>
            <span className="reading-list__entity-id">{id}</span>
            <span className="reading-list__value">
              {binding.ok ? formatValue(binding.value, binding.metadata.unit) : stateText}
            </span>
            <ChartNoAxesCombined className="reading-list__history" size={16} aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}

export function EnvironmentList({ layout, admin }: { layout: Layout; admin: boolean }) {
  const [grouping, setGrouping] = useState<GroupingId>(defaultGrouping);
  return (
    <ReadingList
      readings={usePlacedEntities(layout)}
      layout={layout}
      admin={admin}
      grouping={grouping}
      onGroupingChange={setGrouping}
      emptyMessage={labels.empty}
    />
  );
}

export function EnvironmentRoom({ layout, admin }: { layout: Layout; admin: boolean }) {
  return (
    <ReadingList
      readings={useRoomEntities()}
      layout={layout}
      admin={admin}
      grouping="room"
      emptyMessage={labels.noEntities}
    />
  );
}

function ReadingList({
  readings,
  layout,
  admin,
  grouping,
  onGroupingChange,
  emptyMessage,
}: {
  readings: readonly EntityReading[];
  layout: Layout;
  admin: boolean;
  grouping: GroupingId;
  onGroupingChange?: (grouping: GroupingId) => void;
  emptyMessage: string;
}) {
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SortState<ReadingColumn>>({
    key: "name",
    direction: "ascending",
  });
  const strategy = groupings[grouping];
  const registry = useRegistries(strategy.registries);
  const entities = readings.filter((entity) => canShowEntity(entity, admin));
  const groups = groupReadings(
    entities,
    strategy,
    readingGroupContext(layout, registry.model, readings),
    search,
  );
  return (
    <div className="reading-list">
      <div className="reading-list__toolbar">
        {onGroupingChange && (
          <label className="reading-list__group-select">
            {labels.groupBy}
            <select
              className="panel-control"
              value={grouping}
              onChange={(event) => {
                const value = event.currentTarget.value;
                if (Object.hasOwn(groupings, value)) onGroupingChange(value as GroupingId);
              }}
            >
              {Object.entries(groupings).map(([id, strategy]) => (
                <option key={id} value={id}>
                  {strategy.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="reading-list__search">
          <Search aria-hidden="true" size={16} />
          <input
            type="search"
            aria-label={labels.search}
            placeholder={labels.search}
            value={search}
            onChange={(event) => setSearch(event.currentTarget.value)}
          />
        </label>
      </div>
      {registry.loading && (
        <p role="status" className="text-sm text-muted">
          {labels.loading}
        </p>
      )}
      {registry.error && (
        <p role="status" className="text-sm text-muted">
          {labels.error}
        </p>
      )}
      {groups.length === 0 ? (
        <p className="reading-list__empty">{entities.length ? labels.noMatches : emptyMessage}</p>
      ) : (
        <div className="reading-list__table">
          <div className="reading-list__columns reading-list__header">
            <span>
              <SortButton label={labels.entity} column="name" sort={sort} onSort={setSort} />
            </span>
            <span className="reading-list__entity-id">
              <SortButton label={labels.entityId} column="id" sort={sort} onSort={setSort} />
            </span>
            <span className="reading-list__value">
              <SortButton label={labels.currentValue} column="value" sort={sort} onSort={setSort} />
            </span>
          </div>
          {groups.map((group) => (
            <section
              key={group.id}
              className="reading-list__group"
              data-grouped={Boolean(group.name)}
            >
              {group.name && (
                <h2 className="reading-list__group-heading">
                  {group.name}
                  <span>{group.readings.length}</span>
                </h2>
              )}
              <ReadingRows readings={sortBy(group.readings, sort, readingValue)} />
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
