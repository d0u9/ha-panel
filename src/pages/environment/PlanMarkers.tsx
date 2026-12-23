import { type PointerEvent, useRef } from "react";
import { fill } from "../../core/text";
import labels from "./en.json";
import { useHistoryTrigger } from "./history/HistoryInteractions";
import { type Point, roundedFraction } from "./layout/geometry";
import type { Layout } from "./layout/model";
import { renderReadings } from "./markers/registry";
import { useFloorPins } from "./usePlacedEntities";

const arrowMoves: Readonly<Record<string, Point>> = {
  ArrowLeft: { x: -0.005, y: 0 },
  ArrowRight: { x: 0.005, y: 0 },
  ArrowUp: { x: 0, y: -0.005 },
  ArrowDown: { x: 0, y: 0.005 },
};

interface PlanMarkersProps {
  layout: Layout;
  admin: boolean;
  editing: boolean;
  selected?: string;
  pointAt: (x: number, y: number) => Point | undefined;
  select: (id: string) => void;
  move: (id: string, point: Point, gesture?: object) => void;
  remove: (id: string) => void;
}

function useMarkerDrag({ editing, select, move, pointAt }: PlanMarkersProps) {
  const drag = useRef<{ id: string; pointer: number; dx: number; dy: number }>(null);

  function start(event: PointerEvent<HTMLButtonElement>, id: string) {
    if (!editing || event.button !== 0 || drag.current) return;
    const target = event.currentTarget;
    const rect = target.getBoundingClientRect();
    select(id);
    drag.current = {
      id,
      pointer: event.pointerId,
      dx: event.clientX - rect.left - rect.width / 2,
      dy: event.clientY - rect.top - rect.height / 2,
    };
    target.setPointerCapture(event.pointerId);
  }

  function update(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (!current || current.pointer !== event.pointerId) return;
    const point = pointAt(event.clientX - current.dx, event.clientY - current.dy);
    if (point) move(current.id, point, current);
  }

  function end(event: PointerEvent<HTMLButtonElement>) {
    if (drag.current?.pointer === event.pointerId) drag.current = null;
  }

  return { start, update, end };
}

export function PlanMarkers(props: PlanMarkersProps) {
  const { layout, admin, editing, selected, move, remove, select } = props;
  const pins = useFloorPins(layout, admin, editing);
  const drag = useMarkerDrag(props);
  const history = useHistoryTrigger();

  function onKey(event: React.KeyboardEvent<HTMLButtonElement>, id: string, point: Point) {
    if (!editing) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      select(id);
      return;
    }
    if (event.key === "Delete") {
      event.preventDefault();
      remove(id);
      return;
    }
    if (!Object.hasOwn(arrowMoves, event.key)) return;
    const offset = arrowMoves[event.key];
    event.preventDefault();
    select(id);
    move(id, { x: roundedFraction(point.x + offset.x), y: roundedFraction(point.y + offset.y) });
  }

  return pins.map(({ id, point, name, readings, members, reading }) => {
    const { binding, stateText } = reading;
    const label = `${name} · ${stateText}${members.length > 1 ? ` · ${fill(labels.readings, { count: members.length })}` : ""}`;
    return (
      <button
        key={id}
        data-marker={id}
        type="button"
        aria-label={label}
        aria-pressed={editing ? selected === id : undefined}
        className={`marker ${readings.length > 1 ? "marker-group" : ""} group absolute z-1 -translate-1/2 whitespace-nowrap hover:z-2 focus:z-2 ${editing ? "enabled:cursor-grab touch-none" : ""} ${binding.ok ? "" : "text-muted"}`}
        style={{ left: `${point.x * 100}%`, top: `${point.y * 100}%` }}
        {...(!editing && history({ ids: members, name }))}
        onPointerDown={(event) => drag.start(event, id)}
        onPointerMove={drag.update}
        onLostPointerCapture={drag.end}
        onPointerCancel={drag.end}
        onKeyDown={(event) => onKey(event, id, point)}
      >
        {renderReadings(readings, admin)}
        {editing && (
          <span
            aria-hidden="true"
            className="marker-tooltip pointer-events-none hidden group-hover:block group-focus:block"
          >
            <span className="block font-semibold">{name}</span>
            <span className="mt-0.5 block font-normal text-muted">{stateText}</span>
          </span>
        )}
      </button>
    );
  });
}
