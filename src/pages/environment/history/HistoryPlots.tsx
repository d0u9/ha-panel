import { useState } from "react";
import { type HistoryRange, historyRanges, latestHistoryEnd } from "../../../core/history";
import { useHistorySeries } from "../../../data/use-history";
import {
  HistoryContent,
  HistoryReadouts,
  type HistoryTarget,
  useHistoryReadings,
} from "./HistoryContent";

export function HistoryPlots({ target, range }: { target: HistoryTarget; range: HistoryRange }) {
  const readings = useHistoryReadings(target.ids);
  const histories = useHistorySeries(target.ids, range);
  const [cursor, setCursor] = useState<number>();
  const end = latestHistoryEnd(histories);
  const start = end - historyRanges[range].duration;
  const grouped = readings.length > 1;

  return (
    <>
      {grouped && <HistoryReadouts readings={readings} />}
      <div className={grouped ? "grid gap-2" : undefined}>
        {readings.map(({ id, name, metadata }, index) => (
          <section
            key={id}
            aria-label={name}
            className={grouped ? "rounded-control border border-divider px-2 pt-2" : undefined}
          >
            {grouped && <h3 className="px-2 text-xs font-semibold">{name}</h3>}
            <HistoryContent
              history={histories[index]}
              start={start}
              end={end}
              unit={metadata.unit}
              metadata={metadata}
              cursor={cursor}
              onCursor={setCursor}
              aligned={grouped}
              timeLabels={!grouped || index === readings.length - 1}
            />
          </section>
        ))}
      </div>
    </>
  );
}
