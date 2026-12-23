import { useLayoutEffect, useRef } from "react";
import { defaultHistoryRange, historyRanges, latestHistoryEnd } from "../../../core/history";
import { useHistorySeries } from "../../../ha/history";
import labels from "./en.json";
import {
  HistoryContent,
  HistoryReadouts,
  type HistoryTarget,
  useHistoryReadings,
} from "./HistoryContent";

function usePreviewPosition(anchor: HTMLElement) {
  const card = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = card.current;
    if (!element) return;

    function position() {
      if (!element) return;
      const rect = anchor.getBoundingClientRect();
      const width = element.offsetWidth;
      const height = element.offsetHeight;
      const margin = 12;
      const gap = 8;
      const x = Math.min(
        window.innerWidth - width - margin,
        Math.max(margin, rect.left + (rect.width - width) / 2),
      );
      const y =
        rect.top >= height + gap + margin
          ? rect.top - height - gap
          : Math.min(window.innerHeight - height - margin, rect.bottom + gap);
      element.style.left = `${x}px`;
      element.style.top = `${Math.max(margin, y)}px`;
    }

    const root = anchor.getRootNode();
    const resize = new ResizeObserver(position);
    resize.observe(element);
    position();
    root.addEventListener("scroll", position, true);
    window.addEventListener("resize", position);
    return () => {
      resize.disconnect();
      root.removeEventListener("scroll", position, true);
      window.removeEventListener("resize", position);
    };
  }, [anchor]);
  return card;
}

export function HistoryPreview({
  id,
  anchor,
  target,
}: {
  id: string;
  anchor: HTMLElement;
  target: HistoryTarget;
}) {
  const card = usePreviewPosition(anchor);
  const readings = useHistoryReadings(target.ids);
  const histories = useHistorySeries(target.ids, defaultHistoryRange);
  const end = latestHistoryEnd(histories);
  const start = end - historyRanges[defaultHistoryRange].duration;

  const plot = (index: number, sparkline = false) => (
    <HistoryContent
      history={histories[index]}
      start={start}
      end={end}
      unit={readings[index].metadata.unit}
      compact
      sparkline={sparkline}
    />
  );

  return (
    <div
      ref={card}
      id={id}
      role="tooltip"
      className="history-preview pointer-events-none fixed z-40 w-[min(360px,calc(100vw-24px))] border border-divider bg-surface p-3 text-content"
    >
      <p className="truncate text-sm font-semibold">{target.name}</p>
      <p className="mb-1 text-xs text-muted">{labels.lastDay}</p>
      {readings.length > 1 ? (
        <HistoryReadouts readings={readings} plot={(index) => plot(index, true)} />
      ) : (
        plot(0)
      )}
    </div>
  );
}
