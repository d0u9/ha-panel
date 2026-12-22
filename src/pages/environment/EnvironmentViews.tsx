import {
  Activity,
  ChartNoAxesCombined,
  DoorOpen,
  Eye,
  EyeOff,
  LayoutGrid,
  List,
  Map as MapIcon,
  Search,
} from "lucide-react";
import { type KeyboardEvent, type ReactNode, useState } from "react";
import { referenceFor } from "../../data/entity-policy";
import type { EntityPolicyEditor } from "../../data/use-entity-policy";
import { useRegistries } from "../../data/use-registries";
import { useAllEntities } from "../../ha/home";
import { SortButton } from "../../theme/SortButton";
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
  type ReadingGroup,
  readingGroupContext,
} from "./list/grouping/registry";
import type { GroupContext } from "./list/grouping/types";
import { readingIcon } from "./markers/registry";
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
type ReadingLayout = "table" | "cards";

function ReadingCards({
  readings,
  visibility,
}: {
  readings: readonly EntityReading[];
  visibility?: EntityVisibility;
}) {
  const history = useHistoryTrigger();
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
              {(binding.ok && readingIcon(binding, 22)) || (
                <Activity className="text-muted" size={20} aria-hidden="true" />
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

function readingValue(reading: EntityReading, column: ReadingColumn) {
  if (column !== "value") return reading[column];
  const { binding } = reading;
  return binding.ok && typeof binding.value === "number" ? binding.value : reading.stateText;
}

function ReadingRows({
  readings,
  visibility,
}: {
  readings: readonly EntityReading[];
  visibility?: EntityVisibility;
}) {
  const history = useHistoryTrigger();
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
            <span className="reading-list__value">{display}</span>
            <ChartNoAxesCombined className="reading-list__history" size={16} aria-hidden="true" />
          </button>
          {visibility && <VisibilityButton id={id} name={name} visibility={visibility} />}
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

export function EnvironmentRoom({
  layout,
  admin,
  policy,
}: {
  layout: Layout;
  admin: boolean;
  policy: EntityPolicyEditor;
}) {
  const [presentation, setPresentation] = useState<ReadingLayout>("cards");
  const [showHidden, setShowHidden] = useState(false);
  const entities = useAllEntities();
  const hiddenCount = policy.source.ready
    ? Object.keys(entities).filter((id) => !policy.visible(id)).length
    : 0;
  return (
    <ReadingList
      visibility={admin && policy.editable ? entityVisibility(policy) : undefined}
      hidden={
        admin && (hiddenCount > 0 || showHidden) ? (
          <button
            type="button"
            className="panel-control"
            aria-pressed={showHidden}
            onClick={() => setShowHidden(!showHidden)}
          >
            <Eye size={15} aria-hidden="true" /> {labels.showHidden} ({hiddenCount})
          </button>
        ) : null
      }
      onPresentationChange={setPresentation}
      readings={useRoomEntities(admin && showHidden ? showAll : policy.visible)}
      layout={layout}
      admin={admin}
      grouping="room"
      presentation={presentation}
      emptyMessage={labels.noEntities}
    />
  );
}

const showAll = () => true;

interface EntityVisibility {
  hidden(id: string): boolean;
  toggle(id: string): void;
}

/** Hiding writes the entity policy draft, the same rule Entity Manager edits. */
function entityVisibility(policy: EntityPolicyEditor): EntityVisibility {
  return {
    hidden: (id) => !policy.visible(id),
    toggle: (id) =>
      policy.change([referenceFor(id, policy.source.registry)], ({ hidden, ...rule }) =>
        hidden ? rule : { ...rule, hidden: true },
      ),
  };
}

/** Each group lists its readings by device, so a device's entities stay together. */
function ReadingCardGroups({
  groups,
  context,
  visibility,
  order,
}: {
  groups: readonly ReadingGroup[];
  context: GroupContext;
  visibility?: EntityVisibility;
  order: (readings: readonly EntityReading[]) => readonly EntityReading[];
}) {
  return (
    <div className="reading-cards">
      {groups.map((group) => (
        <section key={group.id} className="reading-cards__group">
          {group.name && <h2 className="reading-cards__heading">{group.name}</h2>}
          <div className="reading-cards__devices">
            {groupReadings(group.readings, groupings.device, context, "").map((device) => (
              <section key={device.id} className="reading-cards__device">
                <h3 className="reading-cards__device-name">{device.name}</h3>
                <ReadingCards readings={order(device.readings)} visibility={visibility} />
              </section>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

const presentations = [
  { id: "cards", title: labels.cards, Icon: LayoutGrid },
  { id: "table", title: labels.table, Icon: List },
] as const;

function PresentationToggle({
  value,
  onChange,
}: {
  value: ReadingLayout;
  onChange: (value: ReadingLayout) => void;
}) {
  return (
    <fieldset className="environment-tabs" aria-label={labels.presentation}>
      {presentations.map(({ id, title, Icon }) => (
        <button
          type="button"
          className="panel-control"
          key={id}
          aria-pressed={id === value}
          title={title}
          onClick={() => onChange(id)}
        >
          <Icon aria-hidden="true" size={15} />
          {title}
        </button>
      ))}
    </fieldset>
  );
}

function ReadingToolbar({
  grouping,
  onGroupingChange,
  presentation,
  onPresentationChange,
  extra,
  search,
  onSearch,
}: {
  extra?: ReactNode;
  presentation: ReadingLayout;
  onPresentationChange?: (value: ReadingLayout) => void;
  grouping: GroupingId;
  onGroupingChange?: (grouping: GroupingId) => void;
  search: string;
  onSearch: (search: string) => void;
}) {
  return (
    <div className="reading-list__toolbar">
      {onPresentationChange && (
        <PresentationToggle value={presentation} onChange={onPresentationChange} />
      )}
      {extra}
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
          onChange={(event) => onSearch(event.currentTarget.value)}
        />
      </label>
    </div>
  );
}

const readingColumns = [
  { column: "name", label: labels.entity, className: undefined },
  { column: "id", label: labels.entityId, className: "reading-list__entity-id" },
  { column: "value", label: labels.currentValue, className: "reading-list__value" },
] as const;

function ReadingHeader({
  sort,
  onSort,
}: {
  sort: SortState<ReadingColumn>;
  onSort: (next: SortState<ReadingColumn>) => void;
}) {
  return (
    <div className="reading-list__columns reading-list__header">
      {readingColumns.map(({ column, label, className }) => (
        <span key={column} className={className}>
          <SortButton label={label} column={column} sort={sort} onSort={onSort} announce />
        </span>
      ))}
    </div>
  );
}

function ReadingList({
  readings,
  layout,
  admin,
  grouping,
  onGroupingChange,
  presentation = "table",
  onPresentationChange,
  visibility,
  hidden,
  emptyMessage,
}: {
  visibility?: EntityVisibility;
  hidden?: ReactNode;
  presentation?: ReadingLayout;
  onPresentationChange?: (value: ReadingLayout) => void;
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
  const context = readingGroupContext(layout, registry.model, readings);
  const groups = groupReadings(entities, strategy, context, search);
  return (
    <div className="reading-list">
      <ReadingToolbar
        grouping={grouping}
        onGroupingChange={onGroupingChange}
        presentation={presentation}
        onPresentationChange={onPresentationChange}
        extra={hidden}
        search={search}
        onSearch={setSearch}
      />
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
      ) : presentation === "cards" ? (
        <ReadingCardGroups
          groups={groups}
          context={context}
          visibility={visibility}
          order={(readings) => sortBy(readings, sort, readingValue)}
        />
      ) : (
        <div className="reading-list__table">
          <ReadingHeader sort={sort} onSort={setSort} />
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
              <ReadingRows
                readings={sortBy(group.readings, sort, readingValue)}
                visibility={visibility}
              />
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
