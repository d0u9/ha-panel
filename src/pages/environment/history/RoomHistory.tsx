import { useEffect, useMemo, useRef, useState } from "react";
import { bindHistory } from "../../../binding/state";
import { type HistoryRange, historyRanges, latestHistoryEnd } from "../../../core/history";
import { useHistorySeries } from "../../../data/use-history";
import { useRegistries } from "../../../data/use-registries";
import { HistoryChart } from "../../../widgets/chart/HistoryChart";
import type { Layout } from "../layout/model";
import groupingLabels from "../list/en.json";
import { groupings, readingGroupContext } from "../list/grouping/registry";
import { useRoomEntities } from "../usePlacedEntities";
import labels from "./en.json";
import { HistoryRangeControl } from "./HistoryRangeControl";
import { type RoomHistoryCard, roomHistoryGroups } from "./room-model";

function RoomHistoryPlot({ card, range }: { card: RoomHistoryCard; range: HistoryRange }) {
  const memberKey = JSON.stringify(card.readings.map(({ id }) => id));
  const ids = useMemo(() => JSON.parse(memberKey) as string[], [memberKey]);
  const histories = useHistorySeries(ids, range);
  const [cursor, setCursor] = useState<number>();
  const end = latestHistoryEnd(histories);
  const start = end - historyRanges[range].duration;
  const ready = useMemo(
    () =>
      card.readings.flatMap(({ id, name, metadata }, index) => {
        const history = histories[index];
        return history.status === "ready"
          ? [{ id, name, samples: bindHistory(history.samples, metadata) }]
          : [];
      }),
    [card.readings, histories],
  );
  return (
    <>
      {card.readings.map(({ id, name }, index) => {
        const status = histories[index].status;
        return (
          status !== "ready" && (
            <p key={id} role="status" className="text-xs text-muted">
              {name} · {status === "loading" ? labels.loading : labels.error}
            </p>
          )
        );
      })}
      {ready.length > 0 && (
        <HistoryChart
          series={ready}
          start={start}
          end={end}
          unit={card.unit}
          cursor={cursor}
          onCursor={setCursor}
          aligned
        />
      )}
    </>
  );
}

function HistoryCard({ card, range }: { card: RoomHistoryCard; range: HistoryRange }) {
  const anchor = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const element = anchor.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {
      rootMargin: "300px",
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <article ref={anchor} className="room-history-card">
      <header className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold wrap-anywhere">{card.name}</h3>
        {card.unit && <span className="text-xs text-muted">{card.unit}</span>}
      </header>
      {visible && <RoomHistoryPlot key={range} card={card} range={range} />}
    </article>
  );
}

export function RoomHistory({
  layout,
  visible,
}: {
  layout: Layout;
  visible: (id: string) => boolean;
}) {
  const [range, setRange] = useState<HistoryRange>("24h");
  const readings = useRoomEntities(visible);
  const registry = useRegistries(groupings.room.registries);
  const rooms = roomHistoryGroups(readings, readingGroupContext(layout, registry.model, readings));
  return (
    <div className="room-history">
      <HistoryRangeControl range={range} onChange={setRange} short />
      {registry.loading && (
        <p role="status" className="text-sm text-muted">
          {groupingLabels.loading}
        </p>
      )}
      {registry.error && (
        <p role="status" className="text-sm text-muted">
          {groupingLabels.error}
        </p>
      )}
      {!rooms.length && <p className="text-sm text-muted">{labels.noEntities}</p>}
      <div className="room-history-grid">
        {rooms.map(({ id, name, cards }) => (
          <section key={id} className="grid min-w-0 content-start gap-3">
            <h2 className="text-sm font-semibold wrap-anywhere">{name}</h2>
            {cards.map((card) => (
              <HistoryCard key={card.id} card={card} range={range} />
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
