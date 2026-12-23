import { useId } from "react";
import type { DistributionCatalog } from "../../backend/distribution";
import { isRecord, ownEntry } from "../../core/record";
import type { DistributionChoices } from "./choices";
import text from "./en.json";
import { SchemaInput } from "./SchemaInput";

interface Props {
  catalog: DistributionCatalog;
  choices: DistributionChoices;
  value: unknown;
  change(value: unknown): void;
}

function mode(value: unknown) {
  if (!isRecord(value)) return "";
  if (value.match === "all") return "match";
  if (Array.isArray(value.all)) return "all";
  if (Array.isArray(value.any)) return "any";
  return Object.hasOwn(value, "field") ? "field" : "";
}

function initial(kind: string) {
  if (kind === "match") return { match: "all" };
  if (kind === "all" || kind === "any") return { [kind]: [{}] };
  if (kind === "field") return { field: "", op: "" };
  return {};
}

function pointerToken(value: string) {
  return value.replaceAll("~", "~0").replaceAll("/", "~1");
}

function OperatorSelect({
  value,
  operators,
  change,
}: {
  value: string;
  operators: readonly string[];
  change(value: string): void;
}) {
  return (
    <label className="grid gap-1">
      {text.operator}
      <select
        className="panel-control"
        value={value}
        onChange={(event) => change(event.target.value)}
      >
        <option value="">{text.choose}</option>
        {value && !operators.includes(value) && <option value={value}>{value}</option>}
        {operators.map((operator) => (
          <option key={operator} value={operator}>
            {operator}
          </option>
        ))}
      </select>
    </label>
  );
}

function FieldCondition({ catalog, choices, value, change }: Props) {
  const id = useId();
  const condition = isRecord(value) ? value : {};
  const path = typeof condition.field === "string" ? condition.field : "";
  const op = typeof condition.op === "string" ? condition.op : "";
  const field =
    ownEntry(catalog.fields, path) ??
    (path.startsWith(catalog.attributePath.prefix) ? catalog.attributePath : undefined);
  const fieldOptions = [
    ...Object.keys(catalog.fields),
    ...choices.attributeNames.map((name) => catalog.attributePath.prefix + pointerToken(name)),
  ];
  const schema = op === "contains" ? field?.item : field?.value;
  const input = op === "in" && schema ? { type: "array", items: schema } : schema;
  return (
    <div className="grid gap-2">
      <label className="grid gap-1">
        {text.field}
        <input
          className="panel-control"
          list={id}
          value={path}
          onChange={(event) => change({ field: event.target.value, op: "" })}
        />
        <datalist id={id}>
          {fieldOptions.map((option) => (
            <option key={option} value={option} />
          ))}
        </datalist>
      </label>
      <OperatorSelect
        value={op}
        operators={field?.operators ?? []}
        change={(next) => change({ field: path, op: next })}
      />
      {schema && input && op !== "exists" && op && (
        <SchemaInput
          name={text.value}
          root={schema}
          schema={input}
          value={condition.value}
          choices={choices.forField(path)}
          change={(next) =>
            change(next === undefined ? { field: path, op } : { field: path, op, value: next })
          }
        />
      )}
    </div>
  );
}

function GroupCondition(props: Props & { kind: "all" | "any" }) {
  const condition = isRecord(props.value) ? props.value : {};
  const children = condition[props.kind];
  const items = Array.isArray(children) ? children : [];
  return (
    <div className="grid gap-2 border-l border-divider pl-3">
      {items.map((child, index) => (
        <div key={index} className="flex gap-2 items-start">
          <div className="min-w-0 flex-1">
            <ConditionEditor
              {...props}
              value={child}
              change={(next) =>
                props.change({ [props.kind]: items.map((item, i) => (i === index ? next : item)) })
              }
            />
          </div>
          <button
            type="button"
            className="panel-control"
            onClick={() => props.change({ [props.kind]: items.filter((_, i) => i !== index) })}
          >
            {text.remove}
          </button>
        </div>
      ))}
      <button
        type="button"
        className="panel-control w-fit"
        onClick={() => props.change({ [props.kind]: [...items, {}] })}
      >
        {text.add}
      </button>
    </div>
  );
}

export function ConditionEditor(props: Props) {
  const kind = mode(props.value);
  return (
    <div className="grid gap-2">
      <select
        className="panel-control"
        aria-label={text.condition}
        value={kind}
        onChange={(event) => props.change(initial(event.target.value))}
      >
        <option value="">{text.choose}</option>
        <option value="field">{text.field}</option>
        <option value="all">{text.all}</option>
        <option value="any">{text.any}</option>
        <option value="match">{text.matchAll}</option>
      </select>
      {kind === "field" && <FieldCondition {...props} />}
      {(kind === "all" || kind === "any") && <GroupCondition {...props} kind={kind} />}
    </div>
  );
}
