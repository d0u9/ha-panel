import { useEffect, useState } from "react";
import type { KeptCopy, SectionStatus } from "../../backend/api";
import { usePanelFileAccess } from "../../backend/panel-data";
import { downloadBlob, exportName } from "../../core/download";
import { messageOf } from "../../core/error";
import { useLogger } from "../../core/log";
import type { Subpage } from "../../core/subpage";
import { fill } from "../../core/text";
import { panelVersion } from "../../core/version";
import { DateTime } from "../../theme/DateTime";
import text from "./en.json";

const statusRefresh = 5_000;

function useExport() {
  const access = usePanelFileAccess();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function run() {
    setBusy(true);
    setError(undefined);
    try {
      downloadBlob(await access.exportPackage(), exportName("config", panelVersion, new Date()));
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}

function useSections() {
  const access = usePanelFileAccess();
  const logger = useLogger();
  const [sections, setSections] = useState<Readonly<Record<string, SectionStatus>>>({});
  const [error, setError] = useState<string>();
  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const status = await access.configurationStatus();
        if (active) {
          setSections(status);
          setError(undefined);
        }
      } catch (reason) {
        logger.warning("Configuration status not loaded", { error: messageOf(reason) });
        if (active) setError(text.statusError);
      }
    }
    void refresh();
    const interval = setInterval(() => void refresh(), statusRefresh);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [access, logger]);
  async function handle(section: string, copy: KeptCopy, resolve: boolean) {
    if (resolve && !window.confirm(text.confirmResolve)) return;
    try {
      const blob = await access.conflict(section, copy.version, resolve);
      if (!resolve)
        downloadBlob(blob, exportName(`${section}-replaced`, panelVersion, new Date(copy.keptAt)));
      setSections(await access.configurationStatus());
      setError(undefined);
    } catch (reason) {
      logger.warning("Conflict version not handled", { section, error: messageOf(reason) });
      setError(text.conflictError);
    }
  }
  return { sections, error, handle };
}

const shownDifferences = 10;

type Handle = ReturnType<typeof useSections>["handle"];

function Differences({ differences }: Pick<KeptCopy, "differences">) {
  if (!differences) return <p>{text.notComparable}</p>;
  if (!differences.length) return <p>{text.noDifference}</p>;
  const more = differences.length - shownDifferences;
  return (
    <ul className="list-disc pl-5">
      {differences.slice(0, shownDifferences).map(({ what, kept, now }) => (
        <li key={what}>{fill(text.difference, { what, kept, now })}</li>
      ))}
      {more > 0 && <li>{fill(text.moreDifferences, { count: more })}</li>}
    </ul>
  );
}

function Copy({ section, copy, handle }: { section: string; copy: KeptCopy; handle: Handle }) {
  return (
    <div className="space-y-1 py-2 text-sm text-muted">
      <p>
        {text.keptAt} <DateTime value={copy.keptAt} />. {copy.reason}
      </p>
      <Differences differences={copy.differences} />
      <p>{text.whatToDo}</p>
      <div className="flex gap-2">
        <button
          type="button"
          className="panel-control"
          onClick={() => void handle(section, copy, false)}
        >
          {text.download}
        </button>
        <button
          type="button"
          className="panel-control"
          onClick={() => void handle(section, copy, true)}
        >
          {text.deleteCopy}
        </button>
      </div>
    </div>
  );
}

function SectionState({
  section,
  state,
  handle,
}: {
  section: string;
  state: SectionStatus;
  handle: Handle;
}) {
  return (
    <div className="py-2">
      <div className="flex justify-between gap-4">
        <span>{section}</span>
        <span className="text-sm text-muted">{text[state.status]}</span>
      </div>
      {state.error && (
        <p role="alert" className="text-sm">
          {state.error}
        </p>
      )}
      {state.notExported.length > 0 && (
        <div role="alert" className="text-sm">
          <p>{text.notExported}</p>
          <ul className="list-disc pl-5">
            {state.notExported.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}
      {state.conflicts.map((copy) => (
        <Copy key={copy.version} {...{ section, copy, handle }} />
      ))}
    </div>
  );
}

function ConfigurationSections() {
  const { sections, error, handle } = useSections();
  return (
    <section className="panel-card mt-4 max-w-lg">
      <h2 className="mb-2 font-semibold">{text.sections}</h2>
      {Object.entries(sections).map(([section, state]) => (
        <SectionState key={section} {...{ section, state, handle }} />
      ))}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

function Settings() {
  const exporter = useExport();
  return (
    <section>
      <h1 className="mb-4 text-2xl leading-tight font-semibold">{text.title}</h1>
      <dl className="panel-card max-w-lg">
        <div className="flex items-baseline justify-between gap-4 px-1 py-1.5">
          <dt className="text-sm font-medium">{text.version}</dt>
          <dd className="text-sm font-medium text-muted tabular-nums">{panelVersion}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-4 px-1 py-1.5">
          <dt className="text-sm font-medium">{text.configuration}</dt>
          <dd>
            <button
              type="button"
              className="panel-control"
              disabled={exporter.busy}
              onClick={() => void exporter.run()}
            >
              {exporter.busy ? text.exporting : text.export}
            </button>
          </dd>
        </div>
      </dl>
      <ConfigurationSections />
      {exporter.error && (
        <p role="alert" className="mt-2 text-sm">
          {exporter.error}
        </p>
      )}
    </section>
  );
}

export const settings: Subpage<never> = {
  id: "settings",
  title: text.title,
  adminOnly: true,
  standalone: true,
  Component: Settings,
};
