import { type PointerEvent, type RefObject, useCallback, useLayoutEffect, useRef } from "react";
import { useKeptScroll } from "../../core/kept-scroll";
import { useViewState } from "../../core/view-state";
import { type Point, project, toFraction } from "./layout/geometry";
import { clampZoom, isZoom, minZoom, wheelZoomFactor } from "./zoom";

const panThreshold = 4;

function usePlanPan() {
  const pan = useRef<{ pointer: number; x: number; y: number; left: number; top: number }>(null);
  const suppressClick = useRef(false);

  function startPan(event: PointerEvent<HTMLElement>) {
    if (!event.isPrimary) return;
    pan.current = null;
    suppressClick.current = false;
    const viewport = event.currentTarget;
    const canPan = viewport.dataset.zoomed === "true";
    if (
      !canPan ||
      event.pointerType === "touch" ||
      event.button !== 0 ||
      (event.target as Element).closest("button")
    )
      return;
    pan.current = {
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      left: viewport.scrollLeft,
      top: viewport.scrollTop,
    };
  }

  function endPan(event: PointerEvent<HTMLElement>) {
    if (pan.current?.pointer === event.pointerId) pan.current = null;
  }

  function movePan(event: PointerEvent<HTMLElement>) {
    const drag = pan.current;
    if (!drag || event.pointerId !== drag.pointer) return;
    if (event.buttons !== 1) {
      endPan(event);
      return;
    }
    const viewport = event.currentTarget;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!suppressClick.current) {
      if (Math.hypot(dx, dy) < panThreshold) return;
      suppressClick.current = true;
      viewport.setPointerCapture(event.pointerId);
    }
    viewport.scrollTo(drag.left - dx, drag.top - dy);
  }

  function consumePanClick() {
    const suppressed = suppressClick.current;
    suppressClick.current = false;
    return suppressed;
  }

  return { startPan, movePan, endPan, consumePanClick };
}

/** A ref for the viewport that zooms it around the pointer on each wheel turn. */
function useWheelZoom(
  viewport: RefObject<HTMLElement | null>,
  zoomBy: (factor: number, clientX: number, clientY: number) => void,
) {
  const keepScroll = useKeptScroll("environment/floor/plan-scroll");
  return useCallback(
    (element: HTMLElement | null) => {
      viewport.current = element;
      if (!element) return;
      const onWheel = (event: WheelEvent) => {
        const mode = event.deltaMode;
        const delta = event.deltaY;
        if (!delta) return;
        event.preventDefault();
        zoomBy(wheelZoomFactor(delta, mode, element.clientHeight), event.clientX, event.clientY);
      };
      const forget = keepScroll(element);
      element.addEventListener("wheel", onWheel, { passive: false });
      return () => {
        viewport.current = null;
        forget?.();
        element.removeEventListener("wheel", onWheel);
      };
    },
    [viewport, zoomBy, keepScroll],
  );
}

function usePlanZoom(image: RefObject<HTMLImageElement | null>) {
  const viewport = useRef<HTMLElement>(null);
  const pending = useRef<{ x: number; y: number; anchor: Point }>(null);
  const [zoom, setZoom] = useViewState("environment/floor/zoom", minZoom, isZoom);

  const pointAt = useCallback(
    (x: number, y: number) => {
      const rect = image.current?.getBoundingClientRect();
      if (rect?.width && rect.height) return toFraction(rect, x, y);
    },
    [image],
  );

  const zoomBy = useCallback(
    (factor: number, clientX?: number, clientY?: number) => {
      const bounds = viewport.current?.getBoundingClientRect();
      if (!bounds) return;

      const x = clientX ?? bounds.left + bounds.width / 2;
      const y = clientY ?? bounds.top + bounds.height / 2;
      const anchor = pointAt(x, y);
      pending.current = anchor ? { x, y, anchor } : null;
      setZoom((current) => clampZoom(current * factor));
    },
    [pointAt],
  );

  const viewportRef = useWheelZoom(viewport, zoomBy);

  useLayoutEffect(() => {
    const input = pending.current;
    pending.current = null;
    const rect = image.current?.getBoundingClientRect();
    if (!input || !rect) return;
    const { anchor, x, y } = input;
    const target = project(rect, anchor);
    viewport.current?.scrollBy(target.left - x, target.top - y);
  }, [image, zoom]);

  function fit() {
    pending.current = null;
    setZoom(minZoom);
  }

  return { fit, pointAt, viewportRef, zoom, zoomBy };
}

export function usePlanNavigation() {
  const imageRef = useRef<HTMLImageElement>(null);
  return { imageRef, ...usePlanPan(), ...usePlanZoom(imageRef) };
}
