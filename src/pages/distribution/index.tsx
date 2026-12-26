import { RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";
import type {
  DistributionCatalog,
  NativeDistribution,
  ValidationResult,
} from "../../backend/distribution";
import { distributionError, useDistribution } from "../../backend/use-distribution";
import type { Subpage } from "../../core/subpage";
import { useRegistries } from "../../data/use-registries";
import { useEntityDetails } from "../../ha/home";
import { Facts } from "../../theme/Facts";
import { FileButton } from "../../theme/FileButton";
import { PageScroll } from "../../theme/PageScroll";
import { createDistributionChoices, type DistributionChoices } from "./choices";
import { EntryEditor } from "./EntryEditor";
import text from "./en.json";
import { type Collection, createDistributionModel, entryAt } from "./model";
import { Publication } from "./Publication";
import {
  exportDistribution,
  exportProvenance,
  type ImportedDistribution,
  importDistribution,
} from "./transfer";

const registries = ["entities", "devices", "areas", "labels"] as const;
const collections = ["selections", "outputs", "rules"] as const;

function NewEntry({ taken, add }: { taken(id: string): boolean; add(id: string): void }) {
  const [draft, setDraft] = useState("");
  const id = draft.trim();
  return (
    <div className="flex gap-2">
      <input
        className="panel-control min-w-0 flex-1"
        aria-label={text.newId}
        placeholder={text.newId}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
      />
      <button
        className="panel-control"
        type="button"
        disabled={!id || taken(id)}
        onClick={() => {
          add(id);
          setDraft("");
        }}
      >
        {text.add}
      </button>
    </div>
  );
}

/** Applies an operation to the block, or keeps the block and says why it was refused. */
function useBlockUpdate(change: (block: NativeDistribution) => void) {
  const [error, setError] = useState("");
  function update(operation: () => NativeDistribution) {
    try {
      change(operation());
      setError("");
    } catch (failure) {
      setError(distributionError(failure));
    }
  }
  return { error, update };
}

function SelectedEntry({
  id,
  update,
  ...entry
}: Omit<Parameters<typeof EntryEditor>[0], "change"> & {
  id: string;
  update(operation: () => NativeDistribution): void;
}) {
  const { kind, model } = entry;
  const editable = model.editable(kind, id);
  const affected = kind === "rules" ? [] : model.affected(kind, id);
  return (
    <>
      {!editable && <p>{text.locked}</p>}
      {affected.length > 0 && (
        <p className="text-sm">
          {text.affected}: {affected.join(", ")}
        </p>
      )}
      {editable && (
        <>
          <EntryEditor {...entry} change={(next) => update(() => model.set(kind, id, next))} />
          <button
            className="panel-control w-fit"
            type="button"
            disabled={affected.length > 0}
            onClick={() => update(() => model.remove(kind, id))}
          >
            {text.remove}
          </button>
        </>
      )}
    </>
  );
}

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
  const { error, update } = useBlockUpdate(change);
  const value = entryAt(block[kind], selected);
  return (
    <section className="panel-card grid content-start gap-3">
      <h2 className="text-base font-semibold">{text[kind]}</h2>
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
      <NewEntry
        taken={(id) => Object.hasOwn(block[kind], id)}
        add={(id) =>
          update(() => {
            const next = model.add(kind, id);
            select(id);
            return next;
          })
        }
      />
      {value && (
        <SelectedEntry
          key={selected}
          {...{ kind, model, block, catalog, choices, value }}
          id={selected}
          update={update}
        />
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

interface Draft extends ImportedDistribution {
  original: NativeDistribution;
  revision: string;
}

/** The answer of the validator for exactly this block and catalog; an edit makes it void. */
function useValidation(
  block: NativeDistribution,
  catalog: DistributionCatalog,
  n8n: ReturnType<typeof useDistribution>,
) {
  const [result, setResult] = useState<{
    block: NativeDistribution;
    catalog: DistributionCatalog;
    value: ValidationResult;
  }>();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  async function validate() {
    setWorking(true);
    setError("");
    setResult(undefined);
    try {
      const value = await n8n.validate(block);
      if (value.scope !== catalog.scope) throw new Error(text.invalid);
      setResult({ block, catalog, value });
    } catch (failure) {
      setError(distributionError(failure));
    } finally {
      setWorking(false);
    }
  }
  const validation =
    result?.block === block && result.catalog === catalog ? result.value : undefined;
  return { validation, working, error, validate };
}

function DraftActions({
  draft,
  working,
  canExport,
  validate,
}: {
  draft: Draft;
  working: boolean;
  canExport: boolean;
  validate: () => Promise<void>;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      <button
        className="panel-control"
        type="button"
        disabled={working}
        onClick={() => void validate()}
      >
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
  );
}

function ValidationReport({ validation }: { validation?: ValidationResult }) {
  return (
    <>
      <p role="status">
        {validation ? (validation.valid ? text.valid : text.invalid) : text.unvalidated}
      </p>
      {validation && <Facts facts={{ [text.draftRevision]: validation.revision }} />}
      {validation?.errors.map((issue, index) => (
        <p key={`${issue.path.join("/")}-${issue.code}-${index}`} role="alert">
          {issue.path.join("/")}: {issue.message}
        </p>
      ))}
    </>
  );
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
  const entities = useEntityDetails();
  const { model } = useRegistries(registries);
  const choices = useMemo(() => createDistributionChoices(entities, model), [entities, model]);
  const { validation, working, error, validate } = useValidation(draft.block, catalog, n8n);
  const canExport = !!validation?.valid && !!draft.instance.trim() && !!draft.revision;
  return (
    <div className="grid gap-4">
      <section className="panel-card grid gap-3">
        <h2 className="text-base font-semibold">{text.draft}</h2>
        <label className="grid max-w-md gap-1 text-control text-muted">
          {text.instance}
          <input
            className="panel-control justify-start text-content"
            value={draft.instance}
            onChange={(event) => change({ ...draft, instance: event.target.value })}
          />
        </label>
        <Facts
          facts={{
            [text.sourceFile]: draft.sourceFile,
            [text.revision]: draft.revision || text.unavailable,
          }}
        />
        <p className="text-control text-muted">{text.readOnly}</p>
      </section>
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
      <DraftActions {...{ draft, working, canExport, validate }} />
      <ValidationReport validation={validation} />
      {error && <p role="alert">{error}</p>}
      {!canExport && <p className="text-muted">{text.sourceRevisionRequired}</p>}
    </div>
  );
}

/** The imported block, its edits and the revision n8n gives the imported version. */
function useDraft(n8n: ReturnType<typeof useDistribution>) {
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
  async function retryRevision() {
    if (!draft) return;
    setBusy(true);
    setError("");
    await resolveRevision(draft.original);
    setBusy(false);
  }
  return { draft, setDraft, error, busy, load, retryRevision };
}

/** Editing needs the schema n8n gives: without n8n, or with an answer the panel cannot read, it stops. */
function Unusable({ message }: { message: string }) {
  return (
    <section className="panel-card max-w-2xl" role="alert">
      <h2 className="mb-2 text-base font-semibold">{text.unusable}</h2>
      <p className="wrap-anywhere">{message}</p>
    </section>
  );
}

function DistributionActions({
  n8n,
  state: { draft, busy, load, retryRevision },
}: {
  n8n: ReturnType<typeof useDistribution>;
  state: ReturnType<typeof useDraft>;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <FileButton
        label={text.import}
        accept=".yaml,.yml,.json"
        disabled={busy || n8n.data.status !== "ready"}
        onFile={(file) => void load(file)}
      />
      <button className="panel-control" type="button" onClick={() => n8n.refresh()}>
        <RefreshCw size={15} aria-hidden="true" /> {text.refresh}
      </button>
      {draft && !draft.revision && (
        <button
          className="panel-control"
          type="button"
          disabled={busy}
          onClick={() => void retryRevision()}
        >
          {text.retryRevision}
        </button>
      )}
    </div>
  );
}

function Distribution() {
  const n8n = useDistribution();
  const state = useDraft(n8n);
  const { draft, setDraft, error } = state;
  const { data } = n8n;
  return (
    <PageScroll page="distribution">
      <h1 className="mb-4 text-2xl font-semibold">{text.title}</h1>
      <div className="grid gap-4">
        <DistributionActions n8n={n8n} state={state} />
        {error && <p role="alert">{error}</p>}
        {data.status === "loading" && <p role="status">{text.loading}</p>}
        {data.status === "error" && <Unusable message={data.message} />}
        {data.status === "ready" &&
          (draft ? (
            <DraftEditor
              key={draft.sourceFile}
              draft={draft}
              change={setDraft}
              catalog={data.catalog}
              n8n={n8n}
            />
          ) : (
            <p className="text-muted">{text.start}</p>
          ))}
        {/* When both fail, n8n is away and the notice above has said so. */}
        {(data.status !== "error" || n8n.publication.status !== "error") && (
          <Publication publication={n8n.publication} />
        )}
      </div>
    </PageScroll>
  );
}

export const distribution: Subpage<never> = {
  id: "distribution",
  title: text.title,
  adminOnly: true,
  standalone: true,
  Component: Distribution,
};
