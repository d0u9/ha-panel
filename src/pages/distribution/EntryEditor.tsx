import type {
  DistributionCatalog,
  NativeDistribution,
  OutputContract,
} from "../../backend/distribution";
import { isRecord, ownEntry } from "../../core/record";
import { schemaInitial } from "../../data/schema";
import { ConditionEditor } from "./ConditionEditor";
import type { DistributionChoices } from "./choices";
import text from "./en.json";
import {
  type Collection,
  type DistributionModel,
  type Entry,
  entryAt,
  usableContracts,
} from "./model";
import { SchemaInput } from "./SchemaInput";

interface Props {
  catalog: DistributionCatalog;
  choices: DistributionChoices;
  value: Entry;
  change(value: Entry): void;
}

function asText(value: unknown) {
  return typeof value === "string" ? value : "";
}

function SelectionEditor(props: Props) {
  return (
    <div className="grid gap-4">
      <section className="grid gap-2">
        <h3 className="font-medium">{text.include}</h3>
        <ConditionEditor
          {...props}
          value={props.value.include}
          change={(include) => props.change({ ...props.value, include })}
        />
      </section>
      {Object.hasOwn(props.value, "exclude") ? (
        <section className="grid gap-2">
          <h3 className="font-medium">{text.exclude}</h3>
          <ConditionEditor
            {...props}
            value={props.value.exclude}
            change={(exclude) => props.change({ ...props.value, exclude })}
          />
          <button
            className="panel-control w-fit"
            type="button"
            onClick={() => {
              const { exclude: _, ...next } = props.value;
              props.change(next);
            }}
          >
            {text.remove}
          </button>
        </section>
      ) : (
        <button
          className="panel-control w-fit"
          type="button"
          onClick={() => props.change({ ...props.value, exclude: {} })}
        >
          {text.addExclusion}
        </button>
      )}
    </div>
  );
}

function OutputEditor({ catalog, value, change }: Props) {
  const type = asText(value.type);
  const definition = ownEntry(catalog.outputs, type);
  return (
    <div className="grid gap-2">
      <label className="grid gap-1">
        {text.output}
        <select
          className="panel-control"
          value={type}
          onChange={(event) => {
            const next = catalog.outputs[event.target.value];
            const initial = next && schemaInitial(next.declaration, next.declaration);
            if (next) change({ ...(isRecord(initial) ? initial : {}), type: event.target.value });
          }}
        >
          <option value="">{text.choose}</option>
          {Object.keys(catalog.outputs)
            .filter((kind) => usableContracts(catalog, kind).length)
            .map((kind) => (
              <option key={kind}>{kind}</option>
            ))}
        </select>
      </label>
      {definition && (
        <SchemaInput
          root={definition.declaration}
          schema={definition.declaration}
          value={value}
          optionsFor={(name) =>
            name === "dial"
              ? (definition.dials?.map((dial) => ({ value: dial, label: dial })) ?? [])
              : []
          }
          change={(next) => {
            if (isRecord(next)) change(next);
          }}
        />
      )}
    </div>
  );
}

function ReferenceSelect({
  label,
  value,
  values,
  change,
}: {
  label: string;
  value: unknown;
  values: readonly string[];
  change(value: string): void;
}) {
  const selected = asText(value);
  return (
    <label className="grid gap-1">
      {label}
      <select
        className="panel-control"
        value={selected}
        onChange={(event) => change(event.target.value)}
      >
        <option value="">{text.choose}</option>
        {selected && !values.includes(selected) && <option value={selected}>{selected}</option>}
        {values.map((item) => (
          <option key={item}>{item}</option>
        ))}
      </select>
    </label>
  );
}

function ContractEditor({
  contracts,
  available,
  choices,
  value,
  change,
}: {
  contracts: Readonly<Record<string, OutputContract>>;
  available: readonly string[];
  choices: DistributionChoices;
  value: Entry;
  change(value: Entry): void;
}) {
  const contract = ownEntry(contracts, asText(value.contract));
  return (
    <>
      <ReferenceSelect
        label={text.contract}
        value={value.contract}
        values={available}
        change={(id) => {
          const schema = contracts[id]?.settings;
          if (schema) {
            const initial = schemaInitial(schema, schema);
            change({ ...(isRecord(initial) ? initial : {}), contract: id });
          }
        }}
      />
      {contract && (
        <SchemaInput
          root={contract.settings}
          schema={contract.settings}
          value={value}
          optionsFor={(name) => (name === "attributes" ? choices.attributeChoices : [])}
          change={(next) => {
            if (isRecord(next)) change(next);
          }}
        />
      )}
    </>
  );
}

function RuleEditor({
  catalog,
  choices,
  value,
  change,
  model,
  block,
}: Props & { model: DistributionModel; block: NativeDistribution }) {
  const output = entryAt(block.outputs, value.output);
  const definition = ownEntry(catalog.outputs, asText(output?.type));
  return (
    <div className="grid gap-3">
      <label className="flex gap-2 items-center">
        <input
          type="checkbox"
          checked={value.enabled === true}
          onChange={(event) => change({ ...value, enabled: event.target.checked })}
        />
        {text.enabled}
      </label>
      <ReferenceSelect
        label={text.selection}
        value={value.selection}
        values={model.entries("selections")}
        change={(selection) => {
          if (selection) change({ ...value, selection });
        }}
      />
      <ReferenceSelect
        label={text.output}
        value={value.output}
        values={model.entries("outputs")}
        change={(output) => change({ ...value, output })}
      />
      <ContractEditor
        contracts={definition?.contracts ?? {}}
        available={usableContracts(catalog, output?.type)}
        choices={choices}
        value={isRecord(value.settings) ? value.settings : {}}
        change={(settings) => change({ ...value, settings })}
      />
    </div>
  );
}

export function EntryEditor(
  props: Props & { kind: Collection; model: DistributionModel; block: NativeDistribution },
) {
  if (props.kind === "selections") return <SelectionEditor {...props} />;
  if (props.kind === "outputs") return <OutputEditor {...props} />;
  return <RuleEditor {...props} />;
}
