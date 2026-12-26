import { useMemo, useState } from "react";
import { isText, oneOf } from "../../core/record";
import type { RegistryKind } from "../../core/registry";
import type { Subpage } from "../../core/subpage";
import { useViewState } from "../../core/view-state";
import { createEntityPolicy, type EntitySettings, referenceKey } from "../../data/entity-policy";
import type { RegistryModel } from "../../data/registry-model";
import { useEntityPolicyEditor } from "../../data/use-entity-policy";
import { useRegistries } from "../../data/use-registries";
import { useAllEntities, useEntityFormatter } from "../../ha/home";
import { PageScroll } from "../../theme/PageScroll";
import { SaveActions } from "../../theme/SaveActions";
import { sortBy, useSort } from "../../theme/sort";
import { BulkControls, BulkLabels } from "./BulkEdit";
import { type Column, columns, EntityTable } from "./EntityTable";
import text from "./en.json";
import { type EntityRow, entityRows, type Field, facetValues, fields, matchingRows } from "./model";
import { Unresolved } from "./Unresolved";

const registries: readonly RegistryKind[] = ["entities", "devices", "areas", "floors", "labels"];

function FacetFilter({
  rows,
  filter,
  setFilter,
}: {
  rows: EntityRow[];
  filter: string;
  setFilter: (v: string) => void;
}) {
  return (
    <label className="panel-label">
      {text.filter}
      <select className="panel-control" value={filter} onChange={(e) => setFilter(e.target.value)}>
        <option value="">{text.all}</option>
        {fields.slice(1).map((field) => (
          <optgroup key={field} label={text[field]}>
            {Array.from(new Set(rows.flatMap((row) => facetValues(row, field))))
              .sort()
              .map((value) => (
                <option key={value} value={JSON.stringify([field, value])}>
                  {value}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

function Controls({
  rows,
  search,
  setSearch,
  group,
  setGroup,
  filter,
  setFilter,
}: {
  rows: EntityRow[];
  search: string;
  setSearch: (v: string) => void;
  group: Field | "";
  setGroup: (v: Field | "") => void;
  filter: string;
  setFilter: (v: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2 items-center">
      <input
        className="panel-control"
        type="search"
        placeholder={text.search}
        aria-label={text.search}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <label className="panel-label">
        {text.group}
        <select
          className="panel-control"
          value={group}
          onChange={(e) => setGroup(e.target.value as Field | "")}
        >
          <option value="">{text.none}</option>
          {fields.map((field) => (
            <option key={field} value={field}>
              {text[field]}
            </option>
          ))}
        </select>
      </label>
      <FacetFilter {...{ rows, filter, setFilter }} />
    </div>
  );
}

const isGroup = oneOf<Field | "">(["", ...fields]);

function Entities({ registry, rows }: { registry: RegistryModel; rows: EntityRow[] }) {
  const editor = useEntityPolicyEditor(text.error);
  const [search, setSearch] = useViewState("entity-manager/search", "", isText);
  const [sort, setSort] = useSort<Column>("entity-manager", columns);
  const [group, setGroup] = useViewState<Field | "">("entity-manager/group", "", isGroup);
  const [filter, setFilter] = useViewState("entity-manager/filter", "", isText);
  const [selected, setSelected] = useState<string[]>([]);
  const found = matchingRows(rows, search, filter);
  // Grouped rows keep their groups together; the clicked column orders rows inside each group.
  const sorted = sortBy(found, sort, (row, key) => row[key]);
  const matches = group
    ? sortBy(sorted, { key: group, direction: "ascending" }, (row, key) => row[key])
    : sorted;
  const indexed = createEntityPolicy(editor.rules, registry);
  const selection = rows.filter((row) => selected.includes(referenceKey(row.ref)));
  const bulk = (hidden: boolean) =>
    editor.change(
      selection.map((row) => row.ref),
      (rule) => ({ ...rule, hidden: hidden ? true : undefined }),
    );
  const patch = (settings: EntitySettings) =>
    editor.change(
      selection.filter((row) => row.entry).map((row) => row.ref),
      (rule) => ({ ...rule, settings: { ...rule.settings, ...settings } }),
    );
  return (
    <div className="grid gap-3">
      <Controls {...{ rows, search, setSearch, group, setGroup, filter, setFilter }} />
      {editor.source.loading && <p role="status">{text.loading}</p>}
      {editor.source.error && <p role="alert">{text.error}</p>}
      {editor.error && <p role="alert">{editor.error}</p>}
      {!editor.canSave && !editor.source.loading && <p>{text.readOnly}</p>}
      <fieldset
        disabled={!editor.editable || editor.saving || editor.source.loading || editor.source.error}
        className="grid gap-2 min-w-0"
      >
        <div className="flex gap-2 flex-wrap items-center">
          <SaveActions
            dirty={editor.dirty}
            saveDisabled={!editor.dirty || !editor.canSave}
            onSave={() => void editor.save()}
            onDiscard={editor.discard}
          />
          <span className="panel-label tabular-nums">
            {text.selected}: {selection.length}
          </span>
          <BulkControls {...{ bulk, patch, registry }} disabled={!selection.length} />
          <BulkLabels {...{ registry, selection, editor }} />
        </div>
        <EntityTable
          {...{ matches, registry, indexed, selected, setSelected, editor, group, sort, setSort }}
        />
        <Unresolved {...{ rows, editor, selection }} />
      </fieldset>
    </div>
  );
}

function EntityManager() {
  const { model, loading, error } = useRegistries(registries);
  const entities = useAllEntities();
  const format = useEntityFormatter();
  const rows = useMemo(() => entityRows(entities, model, format), [entities, model, format]);
  return (
    <PageScroll page="entity-manager">
      <h1 className="mb-4 text-2xl font-semibold">{text.title}</h1>
      {loading && <p role="status">{text.loading}</p>}
      {error && <p role="alert">{text.error}</p>}
      <Entities registry={model} rows={rows} />
    </PageScroll>
  );
}

export const entityManager: Subpage<never> = {
  id: "entity-manager",
  title: text.title,
  adminOnly: true,
  standalone: true,
  Component: EntityManager,
};
