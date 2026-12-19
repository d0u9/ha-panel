import { type ReactNode, useMemo } from "react";
import {
  bindHistory,
  bindState,
  type EntityMetadata,
  entityMetadata,
  entityName,
  formatValue,
  stateText,
} from "../../../binding/state";
import type { HistoryResult } from "../../../core/history";
import { useEntities } from "../../../data/hass-hooks";
import { HistoryChart } from "../../../widgets/chart/HistoryChart";

import labels from "./en.json";

export interface HistoryTarget {
  ids: readonly string[];
  name: string;
}

export function useHistoryReadings(ids: readonly string[]) {
  const states = useEntities(ids);
  return useMemo(
    () =>
      ids.map((id, index) => {
        const state = states[index];
        const binding = bindState(state);
        const metadata = binding.ok ? binding.metadata : entityMetadata(state);
        return {
          id,
          name: entityName(id, state),
          metadata,
          value: binding.ok
            ? formatValue(binding.value, metadata.unit)
            : (stateText(state?.state) ?? (state ? "Invalid" : "Missing")),
        };
      }),
    [ids, states],
  );
}

export function HistoryReadouts({
  readings,
  plot,
}: {
  readings: ReturnType<typeof useHistoryReadings>;
  plot?: (index: number) => ReactNode;
}) {
  return (
    <dl className="mb-3 grid grid-cols-[repeat(auto-fit,minmax(72px,1fr))] gap-2">
      {readings.map(({ id, name, value }, index) => (
        <div key={id} className="min-w-0 rounded-control bg-panel px-2.5 py-2">
          <dt className="wrap-anywhere text-xs leading-snug text-muted">{name}</dt>
          <dd className="mt-0.5 text-sm font-semibold tabular-nums">{value}</dd>
          {plot && <dd className="mt-1">{plot(index)}</dd>}
        </div>
      ))}
    </dl>
  );
}

export function HistoryContent({
  history,
  metadata,
  ...plot
}: {
  history: HistoryResult;
  metadata: EntityMetadata;
} & Omit<Parameters<typeof HistoryChart>[0], "series">) {
  const samples = history.status === "ready" ? history.samples : undefined;
  const series = useMemo(
    () => [{ id: "", name: "", samples: samples ? bindHistory(samples, metadata) : [] }],
    [samples, metadata],
  );
  switch (history.status) {
    case "loading":
      return (
        <p role="status" className="px-1 py-4 text-sm text-muted">
          {labels.loading}
        </p>
      );
    case "error":
      return (
        <p role="alert" className="px-1 py-4 text-sm text-muted">
          {labels.error}
        </p>
      );
    case "ready":
      return <HistoryChart series={series} {...plot} />;
  }
}
