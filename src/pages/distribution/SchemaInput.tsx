import type { Schema } from "../../backend/distribution";
import { isRecord } from "../../core/record";
import { resolveSchema, schemaInitial, schemaProperties, schemaVariants } from "../../data/schema";
import type { Choice } from "./choices";
import text from "./en.json";

interface Props {
  root: Schema;
  schema: Schema;
  value: unknown;
  change(value: unknown): void;
  name?: string;
  choices?: readonly Choice[];
  optionsFor?(name: string): readonly Choice[];
}

function jsonText(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value ?? "", null, 2);
}

function jsonValue(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    // Not JSON yet while it is typed: the text itself is the draft, and validation reports it.
    return value;
  }
}

function ChoicePicker({ value, change, choices }: Pick<Props, "value" | "change" | "choices">) {
  if (!choices?.length) return null;
  const encoded = JSON.stringify(value);
  return (
    <select
      className="panel-control w-full"
      aria-label={text.live}
      value={choices.some((choice) => JSON.stringify(choice.value) === encoded) ? encoded : ""}
      onChange={(event) => {
        const choice = choices.find((item) => JSON.stringify(item.value) === event.target.value);
        if (choice) change(choice.value);
      }}
    >
      <option value="">{text.custom}</option>
      {choices.map((item) => (
        <option key={JSON.stringify(item.value)} value={JSON.stringify(item.value)}>
          {item.label}
        </option>
      ))}
    </select>
  );
}

function objectChange(value: unknown, name: string, next: unknown) {
  const object = isRecord(value) ? value : {};
  if (next === undefined) {
    const { [name]: _, ...remaining } = object;
    return remaining;
  }
  return { ...object, [name]: next };
}

function ObjectInput(props: Props) {
  return (
    <div className="grid gap-2">
      {Object.entries(schemaProperties(props.schema)).map(([name, schema]) => (
        <SchemaInput
          key={name}
          {...props}
          name={name}
          schema={schema}
          value={isRecord(props.value) ? props.value[name] : undefined}
          choices={props.optionsFor?.(name)}
          change={(next) => props.change(objectChange(props.value, name, next))}
        />
      ))}
    </div>
  );
}

function ArrayInput(props: Props) {
  const values = Array.isArray(props.value) ? props.value : [];
  const item = isRecord(props.schema.items) ? props.schema.items : {};
  return (
    <div className="grid gap-2">
      {values.map((value, index) => (
        // Array positions are the native authored order.
        <div className="flex gap-2 items-start" key={index}>
          <div className="flex-1 min-w-0">
            <SchemaInput
              {...props}
              name={undefined}
              schema={item}
              value={value}
              change={(next) =>
                props.change(values.map((entry, position) => (position === index ? next : entry)))
              }
            />
          </div>
          <button
            className="panel-control"
            type="button"
            onClick={() => props.change(values.filter((_, position) => position !== index))}
          >
            {text.remove}
          </button>
        </div>
      ))}
      <button
        className="panel-control w-fit"
        type="button"
        onClick={() => props.change([...values, schemaInitial(props.root, item) ?? null])}
      >
        {text.add}
      </button>
    </div>
  );
}

function constantChoices(variants: Schema[]) {
  return variants.every((variant) => Object.hasOwn(variant, "const"))
    ? variants.map((variant) => variant.const)
    : undefined;
}

function discriminant(variants: Schema[]) {
  const names = Object.keys(schemaProperties(variants[0] ?? {}));
  return names.find((name) =>
    variants.every((variant) => Object.hasOwn(schemaProperties(variant)[name] ?? {}, "const")),
  );
}

function VariantInput(props: Props, variants: Schema[]) {
  const literals = constantChoices(variants);
  if (literals) return <LiteralInput value={props.value} values={literals} change={props.change} />;
  const key = discriminant(variants);
  if (!key) return <PrimitiveInput {...props} />;
  const selected = isRecord(props.value) ? props.value[key] : undefined;
  const variant = variants.find((item) => schemaProperties(item)[key]?.const === selected);
  return (
    <div className="grid gap-2">
      <LiteralInput
        value={selected}
        values={variants.map((item) => schemaProperties(item)[key].const)}
        change={(next) => {
          const picked = variants.find((item) => schemaProperties(item)[key].const === next);
          if (picked) props.change(schemaInitial(props.root, picked));
        }}
      />
      {variant && <ObjectInput {...props} schema={variant} />}
    </div>
  );
}

function LiteralInput({
  value,
  values,
  change,
}: {
  value: unknown;
  values: unknown[];
  change(value: unknown): void;
}) {
  const encoded = JSON.stringify(value);
  return (
    <select
      className="panel-control w-full"
      value={encoded ?? ""}
      onChange={(event) => {
        if (event.target.value) change(JSON.parse(event.target.value));
      }}
    >
      <option value="">{text.choose}</option>
      {values.map((item) => (
        <option key={JSON.stringify(item)} value={JSON.stringify(item)}>
          {String(item)}
        </option>
      ))}
    </select>
  );
}

function PrimitiveInput({ schema, value, change }: Props) {
  const types = Array.isArray(schema.type) ? schema.type : [schema.type];
  const type = types.find((entry) => entry !== "null");
  if (type === "boolean" && types.length === 1)
    return <LiteralInput value={value} values={[true, false]} change={change} />;
  if (type === "string" || type === "number" || type === "integer")
    return (
      <div className="flex gap-2">
        <input
          className="panel-control flex-1 min-w-0"
          type={type === "string" ? "text" : "number"}
          step={type === "number" ? "any" : undefined}
          value={typeof value === "string" || typeof value === "number" ? value : ""}
          onChange={(event) =>
            change(
              type === "string"
                ? event.target.value
                : event.target.value === ""
                  ? undefined
                  : event.target.valueAsNumber,
            )
          }
        />
        {types.includes("null") && (
          <button type="button" className="panel-control" onClick={() => change(null)}>
            {text.null}
          </button>
        )}
      </div>
    );
  return (
    <textarea
      className="panel-control w-full font-mono"
      rows={2}
      value={jsonText(value)}
      onChange={(event) => change(jsonValue(event.target.value))}
    />
  );
}

export function SchemaInput(props: Props) {
  const schema = resolveSchema(props.root, props.schema);
  const variants = schemaVariants(schema).map((item) => resolveSchema(props.root, item));
  const current = { ...props, schema };
  const content = Object.hasOwn(schema, "const") ? (
    <span>{String(schema.const)}</span>
  ) : Array.isArray(schema.enum) ? (
    <LiteralInput value={props.value} values={schema.enum} change={props.change} />
  ) : variants.length ? (
    VariantInput(current, variants)
  ) : schema.type === "object" && Object.keys(schemaProperties(schema)).length ? (
    <ObjectInput {...current} />
  ) : schema.type === "array" ? (
    <ArrayInput {...current} />
  ) : (
    <PrimitiveInput {...current} />
  );
  return (
    <div className="grid gap-1">
      {props.name && <span className="text-xs font-medium">{props.name}</span>}
      {schema.type !== "array" && <ChoicePicker {...props} />}
      {content}
    </div>
  );
}
