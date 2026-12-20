import { Fragment, useMemo, useState } from "react";
import type { Subpage } from "../../core/subpage";
import type { PublicationStatus } from "../../data/collections/mqtt-status";
import {
  createEntityPolicy,
  type EntityReference,
  type EntityRule,
  type EntitySettings,
  entityPolicyFile,
  entityPolicySource,
  referenceKey,
  updateRules,
} from "../../data/entity-policy";
import { useAllStates } from "../../data/hass-hooks";
import { changeMqttRule } from "../../data/mqtt-export";
import { usePanelFileAccess } from "../../data/panel-data";
import type { RegistryKind, RegistryModel } from "../../data/registry-model";
import { useEntityPolicy } from "../../data/use-entity-policy";
import { useEntityPolicyStatus } from "../../data/use-entity-policy-status";
import { useMqttStatus } from "../../data/use-mqtt-status";
import { useRegistries } from "../../data/use-registries";
import text from "./en.json";
import { MqttSettings } from "./MqttSettings";
import {
  type EntityRow,
  entityRows,
  type Field,
  facetValues,
  fields,
  pendingSettings,
  unresolvedRules,
} from "./model";

const registries: readonly RegistryKind[] = ["entities", "devices", "areas", "labels"];

function Detail({
  row,
  registry,
  rule,
  onChange,
}: {
  row: EntityRow;
  registry: RegistryModel;
  rule?: EntityRule;
  onChange: (change: EntitySettings) => void;
}) {
  const entry = row.entry;
  const settings = rule?.settings;
  const [expanded, setExpanded] = useState(false);
  return (
    <details className="min-w-0" onToggle={(event) => setExpanded(event.currentTarget.open)}>
      <summary className="cursor-pointer font-medium">{row.name}</summary>
      <p className="wrap-anywhere font-mono text-caption text-muted">{row.id}</p>
      {expanded && entry && (
        <div className="grid gap-2 py-2">
          <label>
            {text.name}
            <input
              className="panel-control w-full"
              value={settings?.name === null ? "" : (settings?.name ?? entry.name ?? "")}
              onChange={(event) => onChange({ name: event.target.value || null })}
            />
          </label>
          <label>
            {text.id}
            <input
              className="panel-control w-full"
              value={settings?.new_entity_id ?? row.id}
              onChange={(event) => onChange({ new_entity_id: event.target.value })}
            />
          </label>
          <label>
            {text.icon}
            <input
              className="panel-control w-full"
              value={settings?.icon === null ? "" : (settings?.icon ?? entry.icon ?? "")}
              onChange={(event) => onChange({ icon: event.target.value || null })}
            />
          </label>
          <label>
            {text.area}
            <select
              className="panel-control w-full"
              value={settings?.area_id === null ? "" : (settings?.area_id ?? entry.areaId ?? "")}
              onChange={(e) => onChange({ area_id: e.target.value || null })}
            >
              <option value="">{text.default}</option>
              {registry.areaOptions().map((area) => (
                <option key={area.id} value={area.id}>
                  {area.name}
                </option>
              ))}
            </select>
          </label>
          <fieldset>
            <legend>{text.labels}</legend>
            {registry.labelOptions().map((label) => {
              const active = settings?.labels ?? entry.labels;
              return (
                <label className="block" key={label.id}>
                  <input
                    type="checkbox"
                    checked={active.includes(label.id)}
                    onChange={(e) =>
                      onChange({
                        labels: e.target.checked
                          ? [...active, label.id]
                          : active.filter((id) => id !== label.id),
                      })
                    }
                  />{" "}
                  {label.name}
                </label>
              );
            })}
          </fieldset>
        </div>
      )}
      {expanded && row.details && (
        <>
          <h3>{text.details}</h3>
          <pre className="max-w-80 overflow-auto whitespace-pre-wrap text-caption">
            {JSON.stringify(row.details, null, 2)}
          </pre>
        </>
      )}
    </details>
  );
}

function Row({
  row,
  registry,
  rule,
  errors,
  publication,
  selected,
  select,
  change,
}: {
  row: EntityRow;
  registry: RegistryModel;
  rule?: EntityRule;
  errors?: readonly string[];
  publication?: PublicationStatus;
  selected: boolean;
  select: (checked: boolean) => void;
  change: (update: (rule: EntityRule) => EntityRule) => void;
}) {
  const settings = rule?.settings;
  const pending = pendingSettings(row, settings);
  const edit = (patch: EntitySettings) =>
    change((current) => ({ ...current, settings: { ...current.settings, ...patch } }));
  return (
    <tr className="border-t border-divider align-top">
      <td className="p-2">
        <input
          aria-label={row.id}
          type="checkbox"
          checked={selected}
          onChange={(e) => select(e.target.checked)}
        />
      </td>
      <td className="p-2">
        <Detail row={row} registry={registry} rule={rule} onChange={edit} />
        {errors?.map((message) => (
          <p key={message} role="alert" className="text-xs">
            {message}
          </p>
        ))}
        {pending.length > 0 && (
          <p className="text-xs text-muted">
            {text.pending}: {pending.join(", ")}
          </p>
        )}
        {settings && (
          <button
            type="button"
            className="panel-control"
            onClick={() => change((current) => ({ ...current, settings: undefined }))}
          >
            {text.clearSettings}
          </button>
        )}
      </td>
      {fields.slice(1).map((field) => (
        <td className="p-2" key={field}>
          {row[field]}
        </td>
      ))}
      <td className="p-2">{row.state}</td>
      <EntitySwitches {...{ row, rule, change, edit }} />
      <td className="p-2">
        <MqttSettings
          row={row}
          rule={rule?.mqtt}
          publication={publication}
          onChange={(changeMqtt) =>
            change((current) => ({
              ...current,
              mqtt: changeMqttRule(current.mqtt, changeMqtt),
            }))
          }
        />
      </td>
    </tr>
  );
}

function EntitySwitches({
  row,
  rule,
  change,
  edit,
}: {
  row: EntityRow;
  rule?: EntityRule;
  change: (update: (rule: EntityRule) => EntityRule) => void;
  edit: (patch: EntitySettings) => void;
}) {
  const settings = rule?.settings;
  return (
    <>
      <td className="p-2">
        <input
          type="checkbox"
          aria-label={`${row.id} ${text.panel}`}
          checked={!rule?.hidden}
          onChange={(e) =>
            change((current) => ({ ...current, hidden: e.target.checked ? undefined : true }))
          }
        />
      </td>
      <td className="p-2">
        <input
          type="checkbox"
          aria-label={`${row.id} ${text.ha}`}
          disabled={!row.entry}
          checked={
            settings?.hidden_by === null ||
            (settings?.hidden_by === undefined && !row.entry?.hiddenBy)
          }
          onChange={(e) => edit({ hidden_by: e.target.checked ? null : "user" })}
        />
      </td>
      <td className="p-2">
        <input
          type="checkbox"
          aria-label={`${row.id} ${text.enabled}`}
          disabled={!row.entry}
          checked={
            settings?.disabled_by === null ||
            (settings?.disabled_by === undefined && !row.entry?.disabledBy)
          }
          onChange={(e) => edit({ disabled_by: e.target.checked ? null : "user" })}
        />
      </td>
    </>
  );
}

function Controls({
  rows,
  search,
  setSearch,
  group,
  setGroup,
  sort,
  setSort,
  filter,
  setFilter,
}: {
  rows: EntityRow[];
  search: string;
  setSearch: (v: string) => void;
  group: Field | "";
  setGroup: (v: Field | "") => void;
  sort: Field;
  setSort: (v: Field) => void;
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
      <label>
        {text.group}{" "}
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
      <label>
        {text.sort}{" "}
        <select
          className="panel-control"
          value={sort}
          onChange={(e) => setSort(e.target.value as Field)}
        >
          {fields.map((field) => (
            <option key={field} value={field}>
              {text[field]}
            </option>
          ))}
        </select>
      </label>
      <label>
        {text.filter}{" "}
        <select
          className="panel-control"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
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
    </div>
  );
}

function useEditor() {
  const source = useEntityPolicy();
  const access = usePanelFileAccess();
  const [draft, setDraft] = useState<{ rules: EntityRule[]; version?: string }>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const data = source.data.status === "ready" ? source.data : undefined;
  const rules = draft?.rules ?? data?.value ?? [];
  const version = draft?.version ?? data?.versions?.[entityPolicyFile];
  function change(refs: readonly EntityReference[], update: (rule: EntityRule) => EntityRule) {
    if (data) setDraft({ rules: updateRules(rules, refs, update), version });
  }
  async function save() {
    if (!draft?.version || !data || saving) return;
    setSaving(true);
    setError("");
    try {
      entityPolicySource.validate({ [entityPolicyFile]: draft.rules });
      await access.save(data.folder, entityPolicyFile, JSON.stringify(draft.rules), draft.version);
      await source.reload();
      setDraft(undefined);
    } catch (error) {
      setError(error instanceof Error ? error.message : text.error);
    } finally {
      setSaving(false);
    }
  }
  return {
    source,
    rules,
    change,
    save,
    error,
    saving,
    dirty: !!draft,
    editable: !!data,
    canSave: !!version,
    discard: () => {
      setDraft(undefined);
      setError("");
    },
  };
}

function Entities({ registry, rows }: { registry: RegistryModel; rows: EntityRow[] }) {
  const editor = useEditor();
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<Field>("name");
  const [group, setGroup] = useState<Field | "">("");
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const matches = rows
    .filter((row) => {
      const query = search.toLowerCase();
      return (
        [row.id, ...fields.map((field) => row[field]), row.state].some((value) =>
          value.toLowerCase().includes(query),
        ) &&
        (!filter ||
          fields.some((field) =>
            facetValues(row, field).some((value) => JSON.stringify([field, value]) === filter),
          ))
      );
    })
    .sort(
      (a, b) =>
        (group ? a[group].localeCompare(b[group]) : 0) ||
        a[sort].localeCompare(b[sort]) ||
        a.id.localeCompare(b.id),
    );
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
      <Controls
        {...{ rows, search, setSearch, group, setGroup, sort, setSort, filter, setFilter }}
      />
      {editor.source.loading && <p role="status">{text.loading}</p>}
      {editor.source.error && <p role="alert">{text.error}</p>}
      {editor.error && <p role="alert">{editor.error}</p>}
      {!editor.canSave && !editor.source.loading && <p>{text.readOnly}</p>}
      <fieldset
        disabled={!editor.editable || editor.saving || editor.source.loading || editor.source.error}
        className="grid gap-2 min-w-0"
      >
        <div className="flex gap-2 flex-wrap items-center">
          <button
            type="button"
            className="panel-control"
            disabled={!editor.dirty || !editor.canSave}
            onClick={() => void editor.save()}
          >
            {text.save}
          </button>
          <button
            type="button"
            className="panel-control"
            disabled={!editor.dirty}
            onClick={editor.discard}
          >
            {text.discard}
          </button>
          <span>
            {text.selected}: {selection.length}
          </span>
          <BulkControls {...{ bulk, patch, registry }} disabled={!selection.length} />
          <BulkLabels {...{ registry, selection, editor }} />
          <BulkMqtt {...{ selection, editor }} />
        </div>
        <EntityTable {...{ matches, registry, indexed, selected, setSelected, editor, group }} />
        <Unresolved {...{ rows, editor, selection }} />
      </fieldset>
    </div>
  );
}

function EntityTable({
  matches,
  registry,
  indexed,
  selected,
  setSelected,
  editor,
  group,
}: {
  matches: EntityRow[];
  registry: RegistryModel;
  indexed: ReturnType<typeof createEntityPolicy>;
  selected: string[];
  setSelected: React.Dispatch<React.SetStateAction<string[]>>;
  editor: ReturnType<typeof useEditor>;
  group: Field | "";
}) {
  const status = useEntityPolicyStatus();
  const mqttStatus = useMqttStatus();
  const publications = new Map(
    mqttStatus.publications.map((publication) => [referenceKey(publication.ref), publication]),
  );
  const publicationFor = (row: EntityRow) => {
    const status = publications.get(referenceKey(row.ref));
    return status?.topic === indexed.rule(row.id)?.mqtt?.topic ? status : undefined;
  };
  return (
    <div className="overflow-auto rounded-surface border border-divider bg-surface">
      {status.error && <p role="alert">{status.error}</p>}
      {mqttStatus.error && <p role="status">{mqttStatus.error}</p>}
      <table className="w-full text-control text-left">
        <EntityTableHeader {...{ matches, selected, setSelected }} />
        <tbody>
          {matches.map((row, index) => (
            <Fragment key={referenceKey(row.ref)}>
              {group && (index === 0 || matches[index - 1][group] !== row[group]) && (
                <tr className="border-t border-divider bg-background">
                  <th className="p-2" colSpan={12}>
                    {row[group]}
                  </th>
                </tr>
              )}
              <Row
                key={referenceKey(row.ref)}
                {...{ row, registry }}
                rule={indexed.rule(row.id)}
                errors={status.failures[referenceKey(row.ref)]}
                publication={publicationFor(row)}
                selected={selected.includes(referenceKey(row.ref))}
                select={(checked) =>
                  setSelected((current) =>
                    checked
                      ? [...current, referenceKey(row.ref)]
                      : current.filter((key) => key !== referenceKey(row.ref)),
                  )
                }
                change={(update) => editor.change([row.ref], update)}
              />
            </Fragment>
          ))}
        </tbody>
      </table>
      {!matches.length && <p className="p-4">{text.noResults}</p>}
    </div>
  );
}

function EntityTableHeader({
  matches,
  selected,
  setSelected,
}: {
  matches: EntityRow[];
  selected: string[];
  setSelected: React.Dispatch<React.SetStateAction<string[]>>;
}) {
  return (
    <thead>
      <tr>
        <th className="p-2">
          <input
            type="checkbox"
            aria-label={text.selectAll}
            checked={
              matches.length > 0 && matches.every((row) => selected.includes(referenceKey(row.ref)))
            }
            onChange={(e) =>
              setSelected(e.target.checked ? matches.map((row) => referenceKey(row.ref)) : [])
            }
          />
        </th>
        {[
          text.entity,
          ...fields.slice(1).map((field) => text[field]),
          text.state,
          text.panel,
          text.ha,
          text.enabled,
          text.mqttExport,
        ].map((label) => (
          <th className="p-2" key={label}>
            {label}
          </th>
        ))}
      </tr>
    </thead>
  );
}

function BulkControls({
  bulk,
  patch,
  registry,
  disabled,
}: {
  bulk: (hidden: boolean) => void;
  patch: (value: EntitySettings) => void;
  registry: RegistryModel;
  disabled: boolean;
}) {
  return (
    <fieldset className="flex flex-wrap gap-2 items-center" disabled={disabled}>
      <button type="button" className="panel-control" onClick={() => bulk(false)}>
        {text.panel}: {text.show}
      </button>
      <button type="button" className="panel-control" onClick={() => bulk(true)}>
        {text.panel}: {text.hide}
      </button>
      <button type="button" className="panel-control" onClick={() => patch({ hidden_by: null })}>
        {text.ha}: {text.show}
      </button>
      <button type="button" className="panel-control" onClick={() => patch({ hidden_by: "user" })}>
        {text.ha}: {text.hide}
      </button>
      <button type="button" className="panel-control" onClick={() => patch({ disabled_by: null })}>
        {text.enable}
      </button>
      <button
        type="button"
        className="panel-control"
        onClick={() => patch({ disabled_by: "user" })}
      >
        {text.disable}
      </button>
      <select
        className="panel-control"
        aria-label={text.area}
        value=""
        onChange={(e) => patch({ area_id: e.target.value === "null" ? null : e.target.value })}
      >
        <option value="" disabled>
          {text.area}
        </option>
        <option value="null">{text.default}</option>
        {registry.areaOptions().map((area) => (
          <option key={area.id} value={area.id}>
            {area.name}
          </option>
        ))}
      </select>
    </fieldset>
  );
}

function BulkLabels({
  registry,
  selection,
  editor,
}: {
  registry: RegistryModel;
  selection: EntityRow[];
  editor: ReturnType<typeof useEditor>;
}) {
  const [label, setLabel] = useState("");
  const registered = selection.filter((row) => row.entry);
  function apply(add: boolean) {
    const byReference = new Map(registered.map((row) => [referenceKey(row.ref), row]));
    editor.change(
      registered.map((row) => row.ref),
      (rule) => {
        const current =
          rule.settings?.labels ?? byReference.get(referenceKey(rule.ref))?.entry?.labels ?? [];
        const labels = add
          ? Array.from(new Set([...current, label]))
          : current.filter((id) => id !== label);
        return { ...rule, settings: { ...rule.settings, labels } };
      },
    );
  }
  return (
    <fieldset className="flex gap-2 items-center" disabled={!registered.length}>
      <select
        className="panel-control"
        aria-label={text.labels}
        value={label}
        onChange={(event) => setLabel(event.target.value)}
      >
        <option value="">{text.labels}</option>
        {registry.labelOptions().map((label) => (
          <option key={label.id} value={label.id}>
            {label.name}
          </option>
        ))}
      </select>
      <button className="panel-control" type="button" disabled={!label} onClick={() => apply(true)}>
        {text.addLabel}
      </button>
      <button
        className="panel-control"
        type="button"
        disabled={!label}
        onClick={() => apply(false)}
      >
        {text.removeLabel}
      </button>
    </fieldset>
  );
}

function BulkMqtt({
  selection,
  editor,
}: {
  selection: EntityRow[];
  editor: ReturnType<typeof useEditor>;
}) {
  const [prefix, setPrefix] = useState("");
  const byReference = new Map(selection.map((row) => [referenceKey(row.ref), row]));
  function change(enabled: boolean) {
    const chosen = enabled
      ? selection
      : selection.filter((row) =>
          editor.rules.some(
            (rule) => referenceKey(rule.ref) === referenceKey(row.ref) && rule.mqtt,
          ),
        );
    editor.change(
      chosen.map((row) => row.ref),
      (rule) => {
        const row = byReference.get(referenceKey(rule.ref));
        const topic = prefix && row ? `${prefix.replace(/\/+$/, "")}/${row.id}` : "";
        return {
          ...rule,
          mqtt: changeMqttRule(rule.mqtt, {
            enabled,
            ...(enabled && !rule.mqtt?.topic ? { topic } : {}),
          }),
        };
      },
    );
  }
  return (
    <fieldset className="flex flex-wrap gap-2 items-center" disabled={!selection.length}>
      <input
        className="panel-control"
        value={prefix}
        aria-label={text.mqttPrefix}
        placeholder={text.mqttPrefix}
        onChange={(event) => setPrefix(event.target.value)}
      />
      <button
        className="panel-control"
        type="button"
        disabled={
          !prefix &&
          selection.some(
            (row) =>
              !editor.rules.some(
                (rule) => referenceKey(rule.ref) === referenceKey(row.ref) && rule.mqtt?.topic,
              ),
          )
        }
        onClick={() => change(true)}
      >
        {text.mqttEnable}
      </button>
      <button className="panel-control" type="button" onClick={() => change(false)}>
        {text.mqttDisable}
      </button>
    </fieldset>
  );
}

function Unresolved({
  rows,
  editor,
  selection,
}: {
  rows: EntityRow[];
  editor: ReturnType<typeof useEditor>;
  selection: EntityRow[];
}) {
  const unresolved = unresolvedRules(editor.rules, rows);
  return (
    unresolved.length > 0 && (
      <section>
        <h2 className="text-base font-semibold">{text.unresolved}</h2>
        {unresolved.map((rule) => (
          <div key={referenceKey(rule.ref)} className="flex flex-wrap gap-2 items-center">
            <span>{referenceKey(rule.ref)}</span>
            <button
              type="button"
              className="panel-control"
              onClick={() => editor.change([rule.ref], () => ({ ref: rule.ref }))}
            >
              {text.remove}
            </button>
            <button
              type="button"
              className="panel-control"
              disabled={
                selection.length !== 1 ||
                editor.rules.some(
                  (existing) =>
                    referenceKey(existing.ref) === referenceKey(selection[0]?.ref ?? rule.ref),
                ) ||
                (!!rule.settings &&
                  (!selection[0]?.entry ||
                    (!!rule.settings.new_entity_id && selection[0].ref.domain !== rule.ref.domain)))
              }
              onClick={() =>
                editor.change([rule.ref, selection[0].ref], (current) =>
                  referenceKey(current.ref) === referenceKey(rule.ref)
                    ? { ref: current.ref }
                    : { ...rule, ref: current.ref },
                )
              }
            >
              {text.reassign}
            </button>
          </div>
        ))}
      </section>
    )
  );
}

function EntityManager() {
  const { model, loading, error } = useRegistries(registries);
  const states = useAllStates();
  const rows = useMemo(() => entityRows(states, model), [states, model]);
  return (
    <section className="min-h-0 min-w-0 flex-1 overflow-auto">
      <h1 className="mb-4 text-2xl font-semibold">{text.title}</h1>
      {loading && <p role="status">{text.loading}</p>}
      {error && <p role="alert">{text.error}</p>}
      <Entities registry={model} rows={rows} />
    </section>
  );
}

export const entityManager: Subpage<never> = {
  id: "entity-manager",
  title: text.title,
  adminOnly: true,
  standalone: true,
  Component: EntityManager,
};
