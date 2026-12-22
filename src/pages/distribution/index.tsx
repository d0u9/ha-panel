import { useMemo, useState } from "react";
import { sameAttributes } from "../../binding/state";
import type { Subpage } from "../../core/subpage";
import { distributionError } from "../../data/collections/distribution";
import {
  activePublicationRules,
  type DistributionCatalog,
  type NativeDistribution,
  type ValidationResult,
} from "../../data/distribution";
import { useStatesBy } from "../../data/hass-hooks";
import { useDistribution } from "../../data/use-distribution";
import { useRegistries } from "../../data/use-registries";
import { createDistributionChoices, type DistributionChoices } from "./choices";
import { EntryEditor } from "./EntryEditor";
import text from "./en.json";
import { type Collection, createDistributionModel, entryAt } from "./model";
import {
  exportDistribution,
  exportProvenance,
  type ImportedDistribution,
  importDistribution,
} from "./transfer";

const registries = ["entities", "devices", "areas", "labels"] as const;
const collections = ["selections", "outputs", "rules"] as const;

function CollectionEditor({
  kind,
  block,
  catalog,
  choices,
  change,
}: {
  kind: Collection;
  block: NativeDistribution;
  catalog: DistributionCatalog;
  choices: DistributionChoices;
  change(block: NativeDistribution): void;
}) {
  const model = createDistributionModel(block, catalog);
  const [selected, select] = useState("");
  const [newId, setNewId] = useState("");
  const [error, setError] = useState("");
  const value = entryAt(block[kind], selected);
  const editable = !!value && model.editable(kind, selected);
  const affected = kind === "rules" ? [] : model.affected(kind, selected);
  function update(operation: () => NativeDistribution) {
    try {
      change(operation());
      setError("");
    } catch (failure) {
      setError(distributionError(failure));
    }
  }
  return (
    <section className="grid gap-3 rounded-surface border border-divider p-4">
      <h2 className="text-base font-medium">{text[kind]}</h2>
      <select
        className="panel-control"
        aria-label={text[kind]}
        value={selected}
        onChange={(event) => select(event.target.value)}
      >
        <option value="">{text.choose}</option>
        {model.entries(kind).map((id) => (
          <option key={id}>{id}</option>
        ))}
      </select>
      <div className="flex gap-2">
        <input
          className="panel-control min-w-0 flex-1"
          aria-label={text.newId}
          placeholder={text.newId}
          value={newId}
          onChange={(event) => setNewId(event.target.value)}
        />
        <button
          className="panel-control"
          type="button"
          disabled={!newId.trim() || Object.hasOwn(block[kind], newId.trim())}
          onClick={() =>
            update(() => {
              const id = newId.trim();
              const next = model.add(kind, id);
              select(id);
              setNewId("");
              return next;
            })
          }
        >
          {text.add}
        </button>
      </div>
      {value && !editable && <p>{text.locked}</p>}
      {affected.length > 0 && (
        <p className="text-sm">
          {text.affected}: {affected.join(", ")}
        </p>
      )}
      {value && editable && (
        <>
          <EntryEditor
            kind={kind}
            model={model}
            block={block}
            catalog={catalog}
            choices={choices}
            value={value}
            change={(next) => update(() => model.set(kind, selected, next))}
          />
          <button
            className="panel-control w-fit"
            type="button"
            disabled={affected.length > 0}
            onClick={() => update(() => model.remove(kind, selected))}
          >
            {text.remove}
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

interface Draft extends ImportedDistribution {
  original: NativeDistribution;
  revision: string;
}

function DraftEditor({
  draft,
  change,
  catalog,
  n8n,
}: {
  draft: Draft;
  change(draft: Draft): void;
  catalog: DistributionCatalog;
  n8n: ReturnType<typeof useDistribution>;
}) {
  const states = useStatesBy(sameAttributes);
  const { model } = useRegistries(registries);
  const choices = useMemo(() => createDistributionChoices(states, model), [states, model]);
  const [result, setResult] = useState<{
    block: NativeDistribution;
    catalog: DistributionCatalog;
    value: ValidationResult;
  }>();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const validation =
    result?.block === draft.block && result.catalog === catalog ? result.value : undefined;
  const canExport = validation?.valid && !!draft.instance.trim() && !!draft.revision;
  async function validate() {
    setWorking(true);
    setError("");
    setResult(undefined);
    try {
      const value = await n8n.validate(draft.block);
      if (value.scope !== catalog.scope) throw new Error(text.invalid);
      setResult({ block: draft.block, catalog, value });
    } catch (failure) {
      setError(distributionError(failure));
    } finally {
      setWorking(false);
    }
  }
  return (
    <div className="grid gap-4">
      <label className="grid gap-1">
        {text.instance}
        <input
          className="panel-control"
          value={draft.instance}
          onChange={(event) => change({ ...draft, instance: event.target.value })}
        />
      </label>
      <p>
        {text.sourceFile}: {draft.sourceFile}
      </p>
      <p className="break-all">
        {text.revision}: {draft.revision}
      </p>
      <p>{text.readOnly}</p>
      <div className="grid gap-4 xl:grid-cols-3">
        {collections.map((kind) => (
          <CollectionEditor
            key={kind}
            kind={kind}
            block={draft.block}
            catalog={catalog}
            choices={choices}
            change={(block) => change({ ...draft, block })}
          />
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="panel-control" type="button" disabled={working} onClick={validate}>
          {working ? text.working : text.validate}
        </button>
        <button
          className="panel-control"
          type="button"
          disabled={!canExport}
          onClick={() => exportDistribution(draft.block, draft.format)}
        >
          {text.export}
        </button>
        <button
          className="panel-control"
          type="button"
          disabled={!canExport}
          onClick={() =>
            exportProvenance({
              instance: draft.instance,
              sourceFile: draft.sourceFile,
              importedRevision: draft.revision,
            })
          }
        >
          {text.exportMetadata}
        </button>
      </div>
      <p role="status">
        {validation ? (validation.valid ? text.valid : text.invalid) : text.unvalidated}
      </p>
      {validation && (
        <p className="break-all">
          {text.draftRevision}: {validation.revision}
        </p>
      )}
      {validation?.errors.map((issue, index) => (
        <p key={`${issue.path.join("/")}-${issue.code}-${index}`} role="alert">
          {issue.path.join("/")}: {issue.message}
        </p>
      ))}
      {error && <p role="alert">{error}</p>}
      {!canExport && <p>{text.sourceRevisionRequired}</p>}
    </div>
  );
}

function PublicationOverview({
  publication,
}: {
  publication: ReturnType<typeof useDistribution>["publication"];
}) {
  if (publication.status === "loading") return <p role="status">{text.loadingPublication}</p>;
  if (publication.status === "error")
    return (
      <p role="alert">
        {text.publication}: {publication.message}
      </p>
    );
  const value = publication.publication;
  return (
    <section className="mb-4 grid gap-2 rounded-surface border border-divider p-3">
      <h2 className="font-medium">{text.publication}</h2>
      <p>
        {text.status}: {value.status}
      </p>
      <p className="break-all">
        {text.activeRevision}: {value.activeRevision ?? text.unavailable}
      </p>
      <p className="break-all">
        {text.attemptedRevision}: {value.configuration ?? text.unavailable}
      </p>
      {value.observedAt && (
        <p>
          {text.observedAt}: {new Date(value.observedAt).toLocaleString()}
        </p>
      )}
      {value.errors.map((error, index) => (
        <p key={`${error}-${index}`} role="alert">
          {error}
        </p>
      ))}
      {activePublicationRules(value).map((rule) => (
        <div className="grid gap-1 border-t border-divider pt-2" key={rule.rule}>
          <p className="font-medium">
            {rule.rule}: {rule.status}
          </p>
          <p className="break-all">
            {text.publishedRevision}: {rule.publishedRevision ?? text.unavailable}
          </p>
          {rule.publishedAt !== null && (
            <p>
              {text.publishedAt}: {new Date(rule.publishedAt).toLocaleString()}
            </p>
          )}
          {rule.count !== undefined && (
            <p>
              {text.matched}: {rule.count} · {text.unresolved}: {rule.unresolved ?? 0}
            </p>
          )}
          {rule.error && <p role="alert">{rule.error}</p>}
        </div>
      ))}
    </section>
  );
}

function Distribution() {
  const n8n = useDistribution();
  const [draft, setDraft] = useState<Draft>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function resolveRevision(original: NativeDistribution) {
    try {
      const { revision } = await n8n.validate(original);
      setDraft((current) => (current?.original === original ? { ...current, revision } : current));
    } catch (failure) {
      setError(distributionError(failure));
    }
  }
  async function load(file: File) {
    if (draft && !window.confirm(text.replace)) return;
    setBusy(true);
    setError("");
    try {
      const imported = importDistribution(await file.text(), file.name);
      setDraft({ ...imported, original: imported.block, revision: "" });
      await resolveRevision(imported.block);
    } catch (failure) {
      setError(distributionError(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="min-h-0 min-w-0 flex-1 overflow-auto">
      <h1 className="mb-4 text-2xl font-semibold">{text.title}</h1>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <label className="grid gap-1">
          {text.import}
          <input
            className="panel-file text-sm"
            type="file"
            accept=".yaml,.yml,.json"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void load(file);
            }}
          />
        </label>
        <button className="panel-control" type="button" onClick={() => n8n.refresh()}>
          {text.refresh}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {draft && !draft.revision && (
        <button
          className="panel-control mb-4"
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError("");
            await resolveRevision(draft.original);
            setBusy(false);
          }}
        >
          {text.retryRevision}
        </button>
      )}
      <PublicationOverview publication={n8n.publication} />
      {n8n.data.status === "loading" && <p role="status">{text.loading}</p>}
      {n8n.data.status === "error" && <p role="alert">{n8n.data.message}</p>}
      {n8n.data.status === "ready" && draft && (
        <DraftEditor
          key={draft.sourceFile}
          draft={draft}
          change={setDraft}
          catalog={n8n.data.catalog}
          n8n={n8n}
        />
      )}
    </section>
  );
}

export const distribution: Subpage<never> = {
  id: "distribution",
  title: text.title,
  adminOnly: true,
  standalone: true,
  Component: Distribution,
};
