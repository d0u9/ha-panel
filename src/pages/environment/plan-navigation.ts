import type { LitElement, ReactiveController } from "lit";
import { toFraction } from "./layout";
import { clampZoom, minZoom, wheelZoomFactor } from "./zoom";

const panThreshold = 4;
const zoomChanged = Symbol("planZoom");

export class PlanNavigation implements ReactiveController {
  private scale = minZoom;
  private pan?: { pointer: number; x: number; y: number; left: number; top: number };
  private suppressClick = false;

  constructor(
    private readonly host: LitElement,
    private readonly image: () => HTMLImageElement | null,
  ) {
    host.addController(this);
  }

  get zoom() {
    return this.scale;
  }

  reset() {
    this.scale = minZoom;
    this.hostDisconnected();
  }

  hostDisconnected() {
    this.pan = undefined;
    this.suppressClick = false;
  }

  pointAt(clientX: number, clientY: number) {
    const rect = this.image()?.getBoundingClientRect();
    if (rect?.width && rect.height) return toFraction(rect, clientX, clientY);
  }

  startPan = (event: PointerEvent) => {
    if (!event.isPrimary) return;
    this.pan = undefined;
    this.suppressClick = false;
    if (
      this.zoom === minZoom ||
      event.pointerType === "touch" ||
      event.button !== 0 ||
      (event.target as Element).closest("button")
    )
      return;

    const viewport = event.currentTarget as HTMLElement;
    this.pan = {
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      left: viewport.scrollLeft,
      top: viewport.scrollTop,
    };
  };

  movePan = (event: PointerEvent) => {
    const pan = this.pan;
    if (!pan || event.pointerId !== pan.pointer) return;
    if (event.buttons !== 1) {
      this.endPan(event);
      return;
    }
    const viewport = event.currentTarget as HTMLElement;
    const dx = event.clientX - pan.x;
    const dy = event.clientY - pan.y;
    if (!this.suppressClick) {
      if (Math.hypot(dx, dy) < panThreshold) return;
      this.suppressClick = true;
      viewport.setPointerCapture(event.pointerId);
    }
    viewport.scrollTo(pan.left - dx, pan.top - dy);
  };

  endPan = (event: PointerEvent) => {
    if (this.pan?.pointer === event.pointerId) this.pan = undefined;
  };

  consumePanClick() {
    const suppressed = this.suppressClick;
    this.suppressClick = false;
    return suppressed;
  }

  async zoomTo(requested: number, clientX?: number, clientY?: number) {
    const image = this.image();
    const viewport = image?.closest<HTMLElement>(".plan-viewport");
    const zoom = clampZoom(requested);
    if (!image || !viewport || zoom === this.zoom) return;
    const bounds = viewport.getBoundingClientRect();
    const x = clientX ?? bounds.left + bounds.width / 2;
    const y = clientY ?? bounds.top + bounds.height / 2;
    const anchor = this.pointAt(x, y);
    const previous = this.scale;
    this.scale = zoom;
    this.host.requestUpdate(zoomChanged, previous);
    await this.host.updateComplete;
    if (!anchor || this.zoom !== zoom || !image.isConnected) return;
    const rect = image.getBoundingClientRect();
    viewport.scrollBy(rect.left + rect.width * anchor.x - x, rect.top + rect.height * anchor.y - y);
  }

  wheelZoom = (event: WheelEvent) => {
    // Read the unit before the delta. Some browsers vary units on first access.
    const mode = event.deltaMode;
    const delta = event.deltaY;
    if (!delta) return;
    event.preventDefault();
    const viewport = event.currentTarget as HTMLElement;
    const factor = wheelZoomFactor(delta, mode, viewport.clientHeight);
    void this.zoomTo(this.zoom * factor, event.clientX, event.clientY);
  };
}
