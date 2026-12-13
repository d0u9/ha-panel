import type { ReactNode } from "react";
import { bindState, formatValue } from "../../../binding/state";
import type { HistoryResult } from "../../../core/history";
import { useEntities } from "../../../data/hass-hooks";
import { HistoryChart } from "../../../widgets/chart/HistoryChart";
import { entityName } from "../entities";

export interface HistoryTarget {
  ids: readonly string[];
  name: string;
}

export function useHistoryReadings(ids: readonly string[]) {
  const states = useEntities(ids);
  return ids.map((id, index) => {
    const state = states[index];
    const binding = bindState(state);
    return {
      id,
      name: entityName(id, state),
      unit: binding.ok ? binding.unit : undefined,
      value: binding.ok ? formatValue(binding.value, binding.unit) : (state?.state ?? "Missing"),
    };
  });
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
        <div key={id} className="min-w-0 rounded-xl bg-panel px-2.5 py-2">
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
} & Omit<Parameters<typeof HistoryChart>[0], "samples">) {
  switch (history.status) {
    case "loading":
      return (
        <p role="status" className="px-1 py-4 text-sm text-muted">
          Loading history…
        </p>
      );
    case "error":
      return (
        <p role="alert" className="px-1 py-4 text-sm text-muted">
          Could not load history.
        </p>
      );
    case "ready":
      return <HistoryChart samples={history.samples} {...plot} />;
  }
}
