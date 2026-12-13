import { Minus, Plus } from "lucide-react";
import type { CSSProperties, DragEvent } from "react";
import { entityDragType } from "./EntityPanel";
import type { Layout, Marker } from "./layout";
import { PlanMarkers } from "./PlanMarkers";
import type { usePlanNavigation } from "./usePlanNavigation";
import { maxZoom, minZoom, zoomStep } from "./zoom";

type Navigation = ReturnType<typeof usePlanNavigation>;

interface FloorPlanProps {
  imageUrl: URL;
  layout: Layout;
  navigation: Navigation;
  onError: () => void;
  onImageSize: (width: number, height: number) => void;
  admin: boolean;
  editing: boolean;
  selected?: string;
  select: (id: string) => void;
  placeAt: (id: string | undefined, x: number, y: number) => void;
  move: (id: string, point: Marker) => void;
  remove: (id: string) => void;
}

function acceptsEntity(event: DragEvent, editing: boolean) {
  return editing && event.dataTransfer.types.includes(entityDragType);
}

export function FloorPlan({
  imageUrl,
  layout,
  navigation,
  onError,
  onImageSize,
  admin,
  editing,
  selected,
  select,
  placeAt,
  move,
  remove,
}: FloorPlanProps) {
  // The declared size places markers, as homedash.layout says, so they
  // land where homedash-glance shows them even before the image loads.
  const aspect = layout.floorplan.width / layout.floorplan.height;
  const { zoom, startPan, movePan, endPan, viewportRef, imageRef, consumePanClick, pointAt } =
    navigation;
  const zoomed = zoom > minZoom;

  return (
    <section
      className="floor-plan-canvas grid size-full min-h-0 min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] overflow-clip [container-type:size] [place-items:safe_center] data-[zoomed=true]:cursor-grab data-[zoomed=true]:overflow-auto data-[zoomed=true]:overscroll-contain data-[zoomed=true]:select-none data-[zoomed=true]:[scrollbar-width:none] data-[zoomed=true]:active:cursor-grabbing"
      data-zoomed={zoomed}
      aria-label="Floor plan"
      tabIndex={zoomed ? 0 : -1}
      ref={viewportRef}
      onPointerDown={startPan}
      onPointerMove={movePan}
      onPointerUp={endPan}
      onPointerCancel={endPan}
      onLostPointerCapture={endPan}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: Dropping uses the coordinates within the image. */}
      <div
        className="relative w-[calc(min(100cqw,100cqh*var(--plan-aspect))*var(--plan-zoom))]"
        style={{ "--plan-aspect": aspect, "--plan-zoom": zoom } as CSSProperties}
        onDragOver={(event) => {
          if (acceptsEntity(event, editing)) event.preventDefault();
        }}
        onDrop={(event) => {
          if (!acceptsEntity(event, editing)) return;
          event.preventDefault();
          placeAt(event.dataTransfer.getData(entityDragType), event.clientX, event.clientY);
        }}
      >
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: Placing a new marker uses the clicked position. Placed markers support arrow keys. */}
        <img
          src={imageUrl.href}
          alt="Floor plan"
          draggable={false}
          ref={imageRef}
          className={`floor-plan-image block h-auto w-full ${editing && selected ? "cursor-crosshair" : ""}`}
          onClick={(event) => {
            if (!consumePanClick()) placeAt(selected, event.clientX, event.clientY);
          }}
          onLoad={(event) => {
            const { naturalWidth, naturalHeight } = event.currentTarget;
            if (naturalWidth && naturalHeight) onImageSize(naturalWidth, naturalHeight);
          }}
          onError={onError}
        />
        <PlanMarkers
          layout={layout}
          admin={admin}
          editing={editing}
          selected={selected}
          pointAt={pointAt}
          select={select}
          move={move}
          remove={remove}
        />
      </div>
    </section>
  );
}

export function PlanZoom({ navigation }: { navigation: Navigation }) {
  const { zoom, fit, zoomBy } = navigation;

  return (
    <fieldset className="zoom-controls" aria-label="Floor plan zoom">
      <button
        className="panel-control"
        type="button"
        aria-label="Zoom out"
        disabled={zoom === minZoom}
        onClick={() => zoomBy(1 / zoomStep)}
      >
        <Minus aria-hidden="true" size={16} />
      </button>
      <button
        className="panel-control tabular-nums"
        type="button"
        aria-label="Fit to view"
        onClick={fit}
      >
        {zoom === minZoom ? "Fit" : `${Math.round(zoom * 100)}%`}
      </button>
      <button
        className="panel-control"
        type="button"
        aria-label="Zoom in"
        disabled={zoom === maxZoom}
        onClick={() => zoomBy(zoomStep)}
      >
        <Plus aria-hidden="true" size={16} />
      </button>
    </fieldset>
  );
}
