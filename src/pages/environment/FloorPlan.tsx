import { Minus, Plus } from "lucide-react";
import { type DragEvent, useCallback, useState } from "react";
import { entityDragType, memberDragType } from "./EntityPanel";
import labels from "./en.json";
import { imageRect, type Point, type Size } from "./layout/geometry";
import type { Layout } from "./layout/model";
import type { LabelSize } from "./markers/display";
import { PlanMarkers } from "./PlanMarkers";
import type { usePlanNavigation } from "./usePlanNavigation";
import { maxZoom, minZoom, zoomStep } from "./zoom";

type Navigation = ReturnType<typeof usePlanNavigation>;

interface FloorPlanProps {
  labelSize: LabelSize;
  imageUrl: URL;
  layout: Layout;
  navigation: Navigation;
  onError: () => void;
  onImageSize: (width: number, height: number) => void;
  admin: boolean;
  editing: boolean;
  selected?: string;
  select: (id: string) => void;
  drop: (id: string | undefined, x: number, y: number, target?: string, split?: boolean) => void;
  move: (id: string, point: Point, gesture?: object) => void;
  remove: (id: string) => void;
}

function acceptsEntity(event: DragEvent, editing: boolean) {
  return (
    editing &&
    (event.dataTransfer.types.includes(entityDragType) ||
      event.dataTransfer.types.includes(memberDragType))
  );
}

function useViewport(ref: Navigation["viewportRef"], setBox: (box: Size) => void) {
  return useCallback(
    (element: HTMLElement | null) => {
      const cleanup = ref(element);
      if (!element) return;
      setBox({ width: element.clientWidth, height: element.clientHeight });
      const observer = new ResizeObserver(([entry]) => setBox(entry.contentRect));
      observer.observe(element);
      return () => {
        observer.disconnect();
        cleanup?.();
      };
    },
    [ref, setBox],
  );
}

export function FloorPlan({
  labelSize,
  imageUrl,
  layout,
  navigation,
  onError,
  onImageSize,
  admin,
  editing,
  selected,
  select,
  drop,
  move,
  remove,
}: FloorPlanProps) {
  const [box, setBox] = useState<Size>();
  const { zoom, startPan, movePan, endPan, viewportRef, imageRef, consumePanClick, pointAt } =
    navigation;
  const rect = box && imageRect(layout.image, box);
  const zoomed = zoom > minZoom;

  return (
    <section
      className="floor-plan-canvas grid size-full min-h-0 min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] overflow-clip [container-type:size] [place-items:safe_center] data-[zoomed=true]:cursor-grab data-[zoomed=true]:overflow-auto data-[zoomed=true]:overscroll-contain data-[zoomed=true]:select-none data-[zoomed=true]:[scrollbar-width:none] data-[zoomed=true]:active:cursor-grabbing"
      data-zoomed={zoomed}
      data-label-size={labelSize}
      aria-label={labels.floorPlan}
      tabIndex={zoomed ? 0 : -1}
      ref={useViewport(viewportRef, setBox)}
      onPointerDown={startPan}
      onPointerMove={movePan}
      onPointerUp={endPan}
      onPointerCancel={endPan}
      onLostPointerCapture={endPan}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: Dropping uses the coordinates within the image. */}
      <div
        className="relative"
        style={{ width: (rect?.width ?? 0) * zoom, height: (rect?.height ?? 0) * zoom }}
        onDragOver={(event) => {
          if (acceptsEntity(event, editing)) event.preventDefault();
        }}
        onDrop={(event) => {
          if (!acceptsEntity(event, editing)) return;
          event.preventDefault();
          const member = event.dataTransfer.getData(memberDragType);
          const target = (event.target as Element).closest<HTMLElement>("[data-marker]")?.dataset
            .marker;
          drop(
            member || event.dataTransfer.getData(entityDragType),
            event.clientX,
            event.clientY,
            target,
            !!member,
          );
        }}
      >
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: Placing a new marker uses the clicked position. Placed markers support arrow keys. */}
        <img
          src={imageUrl.href}
          alt={labels.floorPlan}
          draggable={false}
          ref={imageRef}
          className={`floor-plan-image block size-full ${editing && selected ? "cursor-crosshair" : ""}`}
          onClick={(event) => {
            if (!consumePanClick()) drop(undefined, event.clientX, event.clientY);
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
    <fieldset className="zoom-controls" aria-label={labels.zoom}>
      <button
        className="panel-control"
        type="button"
        aria-label={labels.zoomOut}
        disabled={zoom === minZoom}
        onClick={() => zoomBy(1 / zoomStep)}
      >
        <Minus aria-hidden="true" size={16} />
      </button>
      <button
        className="panel-control tabular-nums"
        type="button"
        aria-label={labels.fitToView}
        onClick={fit}
      >
        {zoom === minZoom ? labels.fit : `${Math.round(zoom * 100)}%`}
      </button>
      <button
        className="panel-control"
        type="button"
        aria-label={labels.zoomIn}
        disabled={zoom === maxZoom}
        onClick={() => zoomBy(zoomStep)}
      >
        <Plus aria-hidden="true" size={16} />
      </button>
    </fieldset>
  );
}
