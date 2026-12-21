import { useState } from "react";
import type { Subpage } from "../../core/subpage";
import { panelVersion } from "../../core/version";
import { usePanelFileAccess } from "../../data/panel-data";
import text from "./en.json";

function useExport() {
  const access = usePanelFileAccess();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function run() {
    setBusy(true);
    setError(undefined);
    try {
      const url = URL.createObjectURL(await access.exportPackage());
      const link = document.createElement("a");
      link.href = url;
      link.download = "ha-panel-config.zip";
      link.click();
      // Revoke after the browser has started the download.
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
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
  title: "Settings",
  adminOnly: true,
  standalone: true,
  Component: Settings,
};
