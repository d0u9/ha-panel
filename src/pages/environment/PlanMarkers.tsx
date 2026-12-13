import { type PointerEvent, useMemo, useRef } from "react";
import { bindState } from "../../binding/state";
import { useEntities } from "../../data/hass-hooks";
import { entityName } from "./entities";
import { type Layout, type Marker, roundedFraction } from "./layout";
import { renderMarker } from "./markers/registry";

const arrowMoves: Readonly<Record<string, Marker>> = {
  ArrowLeft: { x: -0.005, y: 0 },
  ArrowRight: { x: 0.005, y: 0 },
  ArrowUp: { x: 0, y: -0.005 },
  ArrowDown: { x: 0, y: 0.005 },
};

interface PlanMarkersProps {
  markers: Layout["markers"];
  admin: boolean;
  editing: boolean;
  selected?: string;
  pointAt: (x: number, y: number) => Marker | undefined;
  select: (id: string) => void;
  move: (id: string, point: Marker) => void;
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
    if (point) move(current.id, point);
  }

  function end(event: PointerEvent<HTMLButtonElement>) {
    if (drag.current?.pointer === event.pointerId) drag.current = null;
  }

  return { start, update, end };
}

export function PlanMarkers(props: PlanMarkersProps) {
  const { markers, admin, editing, selected, move, remove, select } = props;
  const ids = useMemo(() => Object.keys(markers), [markers]);
  const states = useEntities(ids);
  const drag = useMarkerDrag(props);

  function onKey(event: React.KeyboardEvent<HTMLButtonElement>, id: string, point: Marker) {
    if (!editing) return;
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

  return ids.map((id, index) => {
    const state = states[index];
    const binding = bindState(state);
    if (!binding.ok && binding.issue === "missing" && !admin) return null;
    const point = markers[id];
    const label = `${entityName(id, state)} · ${state?.state ?? "Missing"}`;
    return (
      <button
        key={id}
        type="button"
        aria-label={label}
        aria-pressed={editing ? selected === id : undefined}
        className={`panel-control marker group absolute z-1 -translate-1/2 whitespace-nowrap border-accent hover:z-2 focus:z-2 ${editing ? "enabled:cursor-grab touch-none" : ""} ${binding.ok ? "" : "text-muted"}`}
        style={{ left: `${point.x * 100}%`, top: `${point.y * 100}%` }}
        onClick={(event) => event.currentTarget.focus()}
        onPointerDown={(event) => drag.start(event, id)}
        onPointerMove={drag.update}
        onLostPointerCapture={drag.end}
        onPointerCancel={drag.end}
        onKeyDown={(event) => onKey(event, id, point)}
      >
        {binding.ok || admin ? renderMarker(binding, id) : state?.state}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-full left-1/2 hidden -translate-x-1/2 border border-divider bg-panel p-2 group-hover:block group-focus:block"
        >
          {label}
        </span>
      </button>
    );
  });
}
