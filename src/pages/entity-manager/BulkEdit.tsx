import { useState } from "react";
import { type EntitySettings, referenceKey } from "../../data/entity-policy";
import type { RegistryModel } from "../../data/registry-model";
import type { EntityPolicyEditor } from "../../data/use-entity-policy";
import text from "./en.json";

import type { EntityRow } from "./model";

export function BulkControls({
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

export function BulkLabels({
  registry,
  selection,
  editor,
}: {
  registry: RegistryModel;
  selection: EntityRow[];
  editor: EntityPolicyEditor;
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
