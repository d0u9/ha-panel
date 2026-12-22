import { type ReactNode, useMemo } from "react";
import { metadataOf, readingText } from "../../../binding/state";
import type { HistoryResult } from "../../../core/history";
import { useEntities } from "../../../ha/home";
import { HistoryChart } from "../../../widgets/chart/HistoryChart";

import labels from "./en.json";

export interface HistoryTarget {
  ids: readonly string[];
  name: string;
}

export function useHistoryReadings(ids: readonly string[]) {
  const entities = useEntities(ids);
  return useMemo(
    () =>
      ids.map((id, index) => {
        const entity = entities[index];
        return {
          id,
          name: entity?.name ?? id,
          metadata: metadataOf(entity),
          value: readingText(entity),
        };
      }),
    [ids, entities],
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
  ...plot
}: {
  history: HistoryResult;
} & Omit<Parameters<typeof HistoryChart>[0], "series">) {
  const samples = history.status === "ready" ? history.samples : undefined;
  const series = useMemo(() => [{ id: "", name: "", samples: samples ?? [] }], [samples]);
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
