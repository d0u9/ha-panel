import { Tag } from "lucide-react";
import { fill } from "../../core/text";
import type { EntitySettings } from "../../data/entity-policy";
import text from "./en.json";
import { ItemLabels } from "./ItemLabels";
import type { Manager } from "./use-manager";
import type { TableView } from "./use-table-view";

function OnOff({
  name,
  on,
  off,
  onChange,
}: {
  name: string;
  on: string;
  off: string;
  onChange: (on: boolean) => void;
}) {
  return (
    <fieldset className="panel-label">
      <span aria-hidden="true">{name}</span>
      {[true, false].map((value) => (
        <button
          key={String(value)}
          type="button"
          className="panel-control"
          aria-label={`${name}: ${value ? on : off}`}
          onClick={() => onChange(value)}
        >
          {value ? on : off}
        </button>
      ))}
    </fieldset>
  );
}

/** Changes all selected rows; it is there only while something is selected. */
export function BulkEdit({ manager, view }: { manager: Manager; view: TableView }) {
  const { selection } = view;
  const { devices, entities } = selection;
  const patch = (settings: EntitySettings) => manager.setEntities(entities, () => settings);
  return (
    <div className="selection-bar">
      <span className="text-control font-semibold tabular-nums" role="status">
        {fill(text.selectedCount, { devices: devices.length, entities: entities.length })}
      </span>
      <ItemLabels {...{ manager }} targets={selection} className="panel-control">
        <Tag size={15} aria-hidden="true" /> {text.labels}
      </ItemLabels>
      <select
        className="panel-control"
        aria-label={text.area}
        value=""
        onChange={(event) =>
          manager.setArea(selection, event.target.value === "null" ? null : event.target.value)
        }
      >
        <option value="" disabled>
          {text.area}
        </option>
        <option value="null">{text.default}</option>
        {manager.registry.areaOptions().map((area) => (
          <option key={area.id} value={area.id}>
            {area.name}
          </option>
        ))}
      </select>
      {entities.length > 0 && (
        <>
          <OnOff
            name={text.enabled}
            on={text.enable}
            off={text.disable}
            onChange={(on) => patch({ disabled_by: on ? null : "user" })}
          />
          <OnOff
            name={text.ha}
            on={text.show}
            off={text.hide}
            onChange={(on) => patch({ hidden_by: on ? null : "user" })}
          />
          <OnOff
            name={text.panel}
            on={text.show}
            off={text.hide}
            onChange={(on) =>
              manager.changeRules(entities, (rule) => ({ ...rule, hidden: on ? undefined : true }))
            }
          />
        </>
      )}
      <button type="button" className="panel-control ml-auto" onClick={() => view.selectAll(false)}>
        {text.clearSelection}
      </button>
    </div>
  );
}
