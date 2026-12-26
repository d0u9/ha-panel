import { useEffect, useState } from "react";
import type { SectionStatus } from "../../backend/api";
import { usePanelFileAccess } from "../../backend/panel-data";
import { downloadBlob, exportName } from "../../core/download";
import { messageOf } from "../../core/error";
import { useLogger } from "../../core/log";
import type { Subpage } from "../../core/subpage";
import { fill } from "../../core/text";
import { panelVersion } from "../../core/version";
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
  async function handle(section: string, version: string, resolve: boolean) {
    if (resolve && !window.confirm(text.confirmResolve)) return;
    try {
      const blob = await access.conflict(section, version, resolve);
      if (!resolve) downloadBlob(blob, `${section}-${version}.zip`);
      setSections(await access.configurationStatus());
      setError(undefined);
    } catch (reason) {
      logger.warning("Conflict version not handled", { section, error: messageOf(reason) });
      setError(text.conflictError);
    }
  }
  return { sections, error, handle };
}

function SectionState({
  section,
  state,
  handle,
}: {
  section: string;
  state: SectionStatus;
  handle: ReturnType<typeof useSections>["handle"];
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
      {state.conflicts.length > 0 && (
        <p className="text-sm text-muted">
          {fill(text.pendingConflicts, { count: state.conflicts.length })}
        </p>
      )}
      {state.conflicts.map((version) => (
        <div key={version} className="flex items-center justify-between gap-2 py-1">
          <span className="text-sm text-muted">{version.slice(0, 12)}</span>
          <button
            type="button"
            className="panel-control"
            onClick={() => void handle(section, version, false)}
          >
            {text.export}
          </button>
          <button
            type="button"
            className="panel-control"
            onClick={() => void handle(section, version, true)}
          >
            {text.resolve}
          </button>
        </div>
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
