import { useState } from "react";
import type { EntityRule, EntitySettings } from "../../data/entity-policy";
import type { RegistryModel } from "../../data/registry-model";
import text from "./en.json";
import { type EntityRow, fields, pendingSettings } from "./model";

type RegisteredEntity = NonNullable<EntityRow["entry"]>;

function TextSetting({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label>
      {label}
      <input
        className="panel-control w-full"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

function LabelSettings({
  active,
  registry,
  onChange,
}: {
  active: readonly string[];
  registry: RegistryModel;
  onChange: (change: EntitySettings) => void;
}) {
  return (
    <fieldset>
      <legend>{text.labels}</legend>
      {registry.labelOptions().map((label) => (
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
      ))}
    </fieldset>
  );
}

/** The value a field shows: the draft's, where null means none, else the registry's. */
function shown(requested: string | null | undefined, current: string | undefined) {
  return (requested === undefined ? current : requested) ?? "";
}

function SettingsForm({
  id,
  entry,
  settings,
  registry,
  onChange,
}: {
  id: string;
  entry: RegisteredEntity;
  settings?: EntitySettings;
  registry: RegistryModel;
  onChange: (change: EntitySettings) => void;
}) {
  return (
    <div className="grid gap-2 py-2">
      <TextSetting
        label={text.name}
        value={shown(settings?.name, entry.name)}
        onChange={(name) => onChange({ name: name || null })}
      />
      <TextSetting
        label={text.id}
        value={shown(settings?.new_entity_id, id)}
        onChange={(new_entity_id) => onChange({ new_entity_id })}
      />
      <TextSetting
        label={text.icon}
        value={shown(settings?.icon, entry.icon)}
        onChange={(icon) => onChange({ icon: icon || null })}
      />
      <label>
        {text.area}
        <select
          className="panel-control w-full"
          value={shown(settings?.area_id, entry.areaId)}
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
      <LabelSettings
        active={settings?.labels ?? entry.labels}
        registry={registry}
        onChange={onChange}
      />
    </div>
  );
}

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
  const { id, entry } = row;
  const [expanded, setExpanded] = useState(false);
  return (
    <details className="min-w-0" onToggle={(event) => setExpanded(event.currentTarget.open)}>
      <summary className="cursor-pointer font-medium">{row.name}</summary>
      <p className="wrap-anywhere font-mono text-caption text-muted">{id}</p>
      {expanded && entry && (
        <SettingsForm {...{ id, entry, registry, onChange }} settings={rule?.settings} />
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

function RequestedSettings({
  row,
  settings,
  clear,
}: {
  row: EntityRow;
  settings: EntitySettings;
  clear: () => void;
}) {
  const pending = pendingSettings(row, settings);
  return (
    <>
      {pending.length > 0 && (
        <p className="text-xs text-muted">
          {text.pending}: {pending.join(", ")}
        </p>
      )}
      <button type="button" className="panel-control" onClick={clear}>
        {text.clearSettings}
      </button>
    </>
  );
}

export function Row({
  row,
  registry,
  rule,
  errors,
  selected,
  select,
  change,
}: {
  row: EntityRow;
  registry: RegistryModel;
  rule?: EntityRule;
  errors?: readonly string[];
  selected: boolean;
  select: (checked: boolean) => void;
  change: (update: (rule: EntityRule) => EntityRule) => void;
}) {
  const settings = rule?.settings;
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
        {settings && (
          <RequestedSettings
            row={row}
            settings={settings}
            clear={() => change((current) => ({ ...current, settings: undefined }))}
          />
        )}
      </td>
      {fields.slice(1).map((field) => (
        <td className="p-2" key={field}>
          {row[field]}
        </td>
      ))}
      <td className="p-2">{row.state}</td>
      <EntitySwitches {...{ row, rule, change, edit }} />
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
