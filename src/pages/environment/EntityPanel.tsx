import { Search, Trash2 } from "lucide-react";
import { fill } from "../../core/text";
import { useAllEntities } from "../../ha/home";
import labels from "./en.json";
import { type EntityRow, type Filter, filters, listEntities, search } from "./entities";
import type { Layout } from "./layout/model";

export const entityDragType = "application/x-ha-panel-entity";
export const memberDragType = "application/x-ha-panel-member";

interface EntityPanelProps {
  layout: Layout;
  query: string;
  filter: Filter;
  selected?: string;
  onQuery: (query: string) => void;
  onFilter: (filter: Filter) => void;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
}

function EntityListRow({
  row,
  selected,
  onSelect,
  onRemove,
}: Pick<EntityPanelProps, "onSelect" | "onRemove"> & {
  row: EntityRow;
  selected: boolean;
}) {
  return (
    <li className="flex items-center gap-1 border-b border-divider/60 py-1 last:border-b-0">
      <button
        className="entity-row flex-1 wrap-anywhere"
        type="button"
        draggable={!row.missing}
        disabled={row.missing}
        aria-pressed={selected}
        onClick={() => onSelect(row.id)}
        onDragStart={(event) => event.dataTransfer.setData(entityDragType, row.id)}
      >
        <span className="flex items-start justify-between gap-2">
          <strong className="min-w-0 text-control leading-snug font-semibold">{row.name}</strong>
          {row.placed && <small className="placed-badge">{labels.placed}</small>}
        </span>
        <small className="mt-0.5 block text-caption leading-snug text-muted">{row.id}</small>
        <span className="mt-1 block text-xs leading-snug font-medium tabular-nums">
          {row.missing ? labels.missing : row.state}
        </span>
      </button>
      {row.placed && (
        <button
          className="panel-control size-8 min-h-8 shrink-0 p-0 text-muted"
          type="button"
          aria-label={fill(labels.remove, { name: row.name })}
          onClick={() => onRemove(row.id)}
        >
          <Trash2 aria-hidden="true" size={14} />
        </button>
      )}
    </li>
  );
}

export function EntityPanel(props: EntityPanelProps) {
  const { layout, selected, query, filter, onQuery, onFilter, onSelect, onRemove } = props;
  const rows = listEntities(useAllEntities(), layout);
  const visible = search(rows, query, filter);

  return (
    <aside className="panel-card flex min-h-0 min-w-0 flex-col" aria-label={labels.entities}>
      <h2 className="mb-2 text-base leading-snug font-semibold tracking-tight">
        {labels.entities}
      </h2>
      <div className="relative">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted"
          size={15}
        />
        <input
          className="entity-search"
          type="search"
          aria-label={labels.searchEntities}
          placeholder={labels.searchEntities}
          value={query}
          onChange={(event) => onQuery(event.currentTarget.value)}
        />
      </div>
      <fieldset
        className="my-2 flex flex-wrap items-center gap-1"
        aria-label={labels.filterEntities}
      >
        {Object.entries(filters).map(([id, { label }]) => {
          const key = id as Filter;
          const count = key === filter ? visible.length : search(rows, query, key).length;
          return (
            <button
              key={id}
              className="panel-control min-h-7 px-2.5 py-0.5 text-xs"
              type="button"
              aria-pressed={key === filter}
              onClick={() => onFilter(key)}
            >
              {label} ({count})
            </button>
          );
        })}
      </fieldset>
      {visible.length === 0 && <p className="px-2 py-3 text-sm text-muted">{labels.noMatches}</p>}
      <ul className="min-h-0 flex-1 overflow-auto pr-1">
        {visible.map((row) => (
          <EntityListRow
            key={row.id}
            row={row}
            selected={row.id === selected}
            onSelect={onSelect}
            onRemove={onRemove}
          />
        ))}
      </ul>
    </aside>
  );
}
