import { LayoutGrid, List, Search } from "lucide-react";
import type { ReactNode } from "react";
import { isText, oneOf } from "../../../core/record";
import { useViewState } from "../../../core/view-state";
import { useRegistries } from "../../../data/use-registries";
import { SortButton } from "../../../theme/SortButton";
import { type SortState, sortBy, useSort } from "../../../theme/sort";
import type { Layout } from "../layout/model";
import { canShowEntity, type EntityReading } from "../usePlacedEntities";
import labels from "./en.json";
import {
  type GroupingId,
  groupings,
  groupReadings,
  type ReadingGroup,
  readingGroupContext,
} from "./grouping/registry";
import type { GroupContext } from "./grouping/types";
import {
  type EntityVisibility,
  ReadingCards,
  type ReadingColumn,
  ReadingRows,
  readingValue,
} from "./Readings";
import { RegistryNotice } from "./RegistryNotice";

export type ReadingLayout = "table" | "cards";
export const isReadingLayout = oneOf<ReadingLayout>(["table", "cards"]);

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
        <label className="panel-label">
          {labels.groupBy}
          <select
            className="panel-control min-w-28"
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

function ReadingTable({
  groups,
  visibility,
  sort,
  onSort,
}: {
  groups: readonly ReadingGroup[];
  visibility?: EntityVisibility;
  sort: SortState<ReadingColumn>;
  onSort: (next: SortState<ReadingColumn>) => void;
}) {
  return (
    <div className="reading-list__table">
      <ReadingHeader sort={sort} onSort={onSort} />
      {groups.map((group) => (
        <section key={group.id} className="reading-list__group" data-grouped={Boolean(group.name)}>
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
  );
}

interface ReadingListProps {
  /** Under which going back finds its search and sorting again. */
  name: string;
  visibility?: EntityVisibility;
  hidden?: ReactNode;
  presentation?: ReadingLayout;
  onPresentationChange?: (value: ReadingLayout) => void;
  readings: readonly EntityReading[];
  layout: Layout;
  admin: boolean;
  grouping: GroupingId;
  onGroupingChange?: (grouping: GroupingId) => void;
  /** What stands here when there is no reading at all. */
  empty: ReactNode;
}

export function ReadingList({
  name,
  readings,
  layout,
  admin,
  grouping,
  onGroupingChange,
  presentation = "table",
  onPresentationChange,
  visibility,
  hidden,
  empty,
}: ReadingListProps) {
  const [search, setSearch] = useViewState(`${name}/search`, "", isText);
  const [sort, setSort] = useSort<ReadingColumn>(name, ["name", "id", "value"]);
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
      <RegistryNotice loading={registry.loading} error={registry.error} />
      {groups.length === 0 ? (
        !registry.loading &&
        (entities.length ? <p className="reading-list__empty">{labels.noMatches}</p> : empty)
      ) : presentation === "cards" ? (
        <ReadingCardGroups
          groups={groups}
          context={context}
          visibility={visibility}
          order={(readings) => sortBy(readings, sort, readingValue)}
        />
      ) : (
        <ReadingTable {...{ groups, visibility, sort, onSort: setSort }} />
      )}
    </div>
  );
}
