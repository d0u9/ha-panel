import type { HassEntityStates } from "home-assistant-js-websocket";
import { html, LitElement, type PropertyValues } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { styleMap } from "lit/directives/style-map.js";
import { bind, changedEntities } from "../../binding/state";
import { defineElement } from "../../core/elements";
import type { PageData, Subpage } from "../../core/subpage";
import { renderEditor } from "./editor";
import { entityName, type Filter, listEntities } from "./entities";
import {
  exportLayout,
  type Layout,
  layoutFile,
  type Marker,
  place,
  remove,
  roundedFraction,
  validate,
} from "./layout";
import { renderMarker } from "./markers/registry";
import { PlanNavigation } from "./plan-navigation";
import { styles } from "./styles";
import { copyLayout, downloadLayout } from "./transfer";
import { maxZoom, minZoom, zoomStep } from "./zoom";

export const environment: Subpage<Layout> = {
  id: "environment",
  title: "Environment",
  element: "my-home-environment",
  dataFiles: [layoutFile],
  validate: (files) => validate(files[layoutFile]),
};

interface HomeAssistant {
  states: HassEntityStates;
  user: { is_admin: boolean };
}

const emptyStates: HassEntityStates = {};
const dragType = "application/x-my-home-entity";
const arrowMoves: Readonly<Record<string, Marker>> = {
  ArrowLeft: { x: -0.005, y: 0 },
  ArrowRight: { x: 0.005, y: 0 },
  ArrowUp: { x: 0, y: -0.005 },
  ArrowDown: { x: 0, y: 0.005 },
};

class MyHomeEnvironment extends LitElement {
  static styles = styles;
  static properties = {
    hass: { attribute: false },
    data: { attribute: false },
    narrow: { attribute: false },
    editing: { state: true },
    draft: { state: true },
    query: { state: true },
    filter: { state: true },
    selected: { state: true },
    imageFailed: { state: true },
    imageAspect: { state: true },
    notice: { state: true },
  };

  declare hass?: HomeAssistant;
  declare narrow?: boolean;
  data: PageData<Layout> = { status: "loading" };
  private editing = false;
  private draft?: Layout;
  private query = "";
  private filter: Filter = "all";
  private selected?: string;
  private imageFailed = false;
  private imageAspect = 1;
  private readonly navigation = new PlanNavigation(this, () => this.planImage);
  private notice = "";
  private drag?: { id: string; pointer: number; dx: number; dy: number };

  private get states() {
    return this.hass?.states ?? emptyStates;
  }

  private get admin() {
    return this.hass?.user.is_admin === true;
  }

  private get layout() {
    return this.data.status === "ready"
      ? ((this.admin ? this.draft : undefined) ?? this.data.value)
      : undefined;
  }

  private get dirty() {
    return (
      this.admin &&
      this.draft !== undefined &&
      this.data.status === "ready" &&
      exportLayout(this.draft) !== exportLayout(this.data.value)
    );
  }

  private get planImage() {
    return this.renderRoot.querySelector("img");
  }

  protected shouldUpdate(changed: PropertyValues<this>) {
    if (changed.size !== 1 || !changed.has("hass")) return true;
    const previous = changed.get("hass");
    if (previous?.user.is_admin !== this.hass?.user.is_admin) return true;
    const states = previous?.states ?? emptyStates;
    if (states === this.states) return false;
    const ids =
      this.admin && this.editing
        ? [...new Set([...Object.keys(states), ...Object.keys(this.states)])]
        : Object.keys(this.layout?.markers ?? {});
    return changedEntities(states, this.states, ids);
  }

  protected willUpdate(changed: PropertyValues<this>) {
    if (changed.has("data") || (changed.has("hass") && !this.admin)) {
      this.reset();
      this.editing = false;
      this.drag = undefined;
    }
    if (changed.has("data")) {
      this.imageFailed = false;
      this.navigation.reset();
    }
  }

  protected updated() {
    if (this.dirty) window.addEventListener("beforeunload", this.warnDirty);
    else window.removeEventListener("beforeunload", this.warnDirty);
  }

  connectedCallback() {
    super.connectedCallback();
    if (this.dirty) window.addEventListener("beforeunload", this.warnDirty);
  }

  disconnectedCallback() {
    window.removeEventListener("beforeunload", this.warnDirty);
    this.drag = undefined;
    super.disconnectedCallback();
  }

  private warnDirty = (event: BeforeUnloadEvent) => {
    if (!this.dirty) return;
    event.preventDefault();
    event.returnValue = true;
  };

  private reset() {
    this.draft = undefined;
    this.selected = undefined;
    this.notice = "";
  }

  private updatePoint(id: string, point: Marker) {
    const layout = this.layout;
    if (!layout || !this.admin || !this.editing) return;
    this.draft = place(layout, id, point);
    this.notice = "";
  }

  private removeMarker(id: string) {
    const layout = this.layout;
    if (!layout || !this.admin || !this.editing) return;
    this.draft = remove(layout, id);
    if (this.selected === id) this.selected = undefined;
    this.notice = "";
  }

  private placeAt(id: string | undefined, clientX: number, clientY: number) {
    if (!id || !Object.hasOwn(this.states, id)) return;
    const point = this.navigation.pointAt(clientX, clientY);
    if (point) this.updatePoint(id, point);
  }

  private onPlanClick(event: MouseEvent) {
    if (this.navigation.consumePanClick()) return;
    this.placeAt(this.selected, event.clientX, event.clientY);
  }

  private onDrop(event: DragEvent) {
    if (!this.editing || !this.admin || !event.dataTransfer?.types.includes(dragType)) return;
    event.preventDefault();
    this.placeAt(event.dataTransfer.getData(dragType), event.clientX, event.clientY);
  }

  private startDrag(event: PointerEvent, id: string) {
    if (!this.editing || !this.admin || event.button !== 0 || this.drag) return;
    const target = event.currentTarget as HTMLButtonElement;
    const rect = target.getBoundingClientRect();
    this.selected = id;
    this.drag = {
      id,
      pointer: event.pointerId,
      dx: event.clientX - rect.left - rect.width / 2,
      dy: event.clientY - rect.top - rect.height / 2,
    };
    target.setPointerCapture(event.pointerId);
  }

  private moveDrag(event: PointerEvent) {
    const drag = this.drag;
    if (!drag || drag.pointer !== event.pointerId) return;
    const point = this.navigation.pointAt(event.clientX - drag.dx, event.clientY - drag.dy);
    if (point) this.updatePoint(drag.id, point);
  }

  private stopDrag(event: PointerEvent) {
    if (this.drag?.pointer === event.pointerId) this.drag = undefined;
  }

  private onMarkerKey(event: KeyboardEvent, id: string, point: Marker) {
    if (!this.editing || !this.admin) return;
    if (event.key === "Delete") {
      event.preventDefault();
      this.removeMarker(id);
      return;
    }
    const offset = Object.hasOwn(arrowMoves, event.key) ? arrowMoves[event.key] : undefined;
    if (!offset) return;
    event.preventDefault();
    this.selected = id;
    this.updatePoint(id, {
      x: roundedFraction(point.x + offset.x),
      y: roundedFraction(point.y + offset.y),
    });
  }

  private async copy(layout: Layout) {
    try {
      await copyLayout(exportLayout(layout));
      this.notice = "Copied.";
    } catch {
      this.notice = "Could not copy. Use Export to download the layout.";
    }
  }

  private marker(id: string, point: Marker) {
    const binding = bind(this.states, id);
    if (!binding.ok && binding.issue === "missing" && !this.admin) return;
    const state = this.states[id];
    const label = `${entityName(id, state)} · ${state?.state ?? "Missing"}`;
    return html`
      <button class=${binding.ok ? "marker" : "marker muted"} type="button" aria-label=${label}
        aria-pressed=${this.admin && this.editing ? String(this.selected === id) : undefined}
        style=${styleMap({ left: `${point.x * 100}%`, top: `${point.y * 100}%` })}
        @click=${(event: MouseEvent) => (event.currentTarget as HTMLButtonElement).focus()}
        @pointerdown=${(event: PointerEvent) => this.startDrag(event, id)}
        @pointermove=${this.moveDrag} @lostpointercapture=${this.stopDrag}
        @keydown=${(event: KeyboardEvent) => this.onMarkerKey(event, id, point)}>
        ${binding.ok || this.admin ? renderMarker(binding, id) : state?.state}<span class="tooltip" aria-hidden="true">${label}</span>
      </button>
    `;
  }

  private onImageLoad(event: Event) {
    const { naturalWidth, naturalHeight } = event.currentTarget as HTMLImageElement;
    if (naturalHeight) this.imageAspect = naturalWidth / naturalHeight;
  }

  private renderPlan(layout: Layout, folder: URL) {
    if (this.imageFailed) return html`<p role="alert">Could not load ${layout.floorplan}.</p>`;
    const imageUrl = new URL(encodeURIComponent(layout.floorplan), folder);
    const { zoom } = this.navigation;
    return html`
      <div class="plan-viewport" data-zoomed=${zoom > minZoom}
        role="region" aria-label="Floor plan" tabindex=${zoom > minZoom ? 0 : -1}
        @wheel=${this.navigation.wheelZoom}
        @pointerdown=${this.navigation.startPan} @pointermove=${this.navigation.movePan}
        @pointerup=${this.navigation.endPan} @pointercancel=${this.navigation.endPan} @lostpointercapture=${this.navigation.endPan}
        style=${styleMap({ "--plan-aspect": String(this.imageAspect), "--plan-zoom": String(zoom) })}>
      <div class=${this.admin && this.editing && this.selected ? "plan placing" : "plan"}
        @dragover=${(event: DragEvent) => {
          if (this.admin && this.editing && event.dataTransfer?.types.includes(dragType))
            event.preventDefault();
        }}
        @drop=${this.onDrop}>
        <img src=${imageUrl.href} alt="Floor plan" draggable="false" @click=${this.onPlanClick}
          @load=${this.onImageLoad} @error=${() => {
            this.imageFailed = true;
          }}>
        ${repeat(
          Object.entries(layout.markers),
          ([id]) => id,
          ([id, point]) => this.marker(id, point),
        )}
      </div>
      </div>
    `;
  }

  private renderZoom() {
    if (this.imageFailed) return;
    const { zoom } = this.navigation;
    return html`
      <div class="actions" role="group" aria-label="Floor plan zoom">
        <button type="button" aria-label="Zoom out" ?disabled=${zoom === minZoom}
          @click=${() => void this.navigation.zoomTo(zoom / zoomStep)}>−</button>
        <button type="button" aria-label="Fit to view" @click=${() => void this.navigation.zoomTo(minZoom)}>
          ${zoom === minZoom ? "Fit" : `${Math.round(zoom * 100)}%`}
        </button>
        <button type="button" aria-label="Zoom in" ?disabled=${zoom === maxZoom}
          @click=${() => void this.navigation.zoomTo(zoom * zoomStep)}>+</button>
      </div>
    `;
  }

  private renderActions(layout: Layout) {
    if (!this.admin) return;
    return html`
      <div class="actions">
        <button type="button" aria-pressed=${this.editing}
          @click=${() => {
            this.editing = !this.editing;
          }}>${this.editing ? "Done" : "Edit"}</button>
        ${
          this.editing
            ? html`
          <button type="button" @click=${() => downloadLayout(exportLayout(layout))}>Export</button>
          <button type="button" @click=${() => void this.copy(layout)}>Copy</button>
          <button type="button" ?disabled=${!this.dirty} @click=${this.reset}>Reset</button>
        `
            : ""
        }
      </div>
    `;
  }

  private renderWorkspace(layout: Layout, folder: URL) {
    const editing = this.admin && this.editing;
    return html`
      <header><h1>Environment</h1><div class="actions">${this.renderZoom()}${this.renderActions(layout)}</div></header>
      ${this.notice ? html`<p role="status">${this.notice}</p>` : ""}
      <div class="workspace ${editing ? "editing" : ""} ${this.narrow ? "narrow" : ""}">
        ${this.renderPlan(layout, folder)}
        ${
          editing
            ? renderEditor(
                listEntities(this.states, layout),
                this.query,
                this.filter,
                this.selected,
                {
                  query: (event) => {
                    this.query = (event.currentTarget as HTMLInputElement).value;
                  },
                  filter: (filter) => {
                    this.filter = filter;
                  },
                  select: (id) => {
                    this.selected = id;
                  },
                  drag: (event, id) => {
                    event.dataTransfer?.setData(dragType, id);
                  },
                  remove: (id) => this.removeMarker(id),
                },
              )
            : ""
        }
      </div>
    `;
  }

  render() {
    switch (this.data.status) {
      case "loading":
        return html`<p role="status">Loading…</p>`;
      case "error":
        return html`<p role="alert">${this.data.message}</p>`;
      case "ready":
        return this.renderWorkspace(this.layout ?? this.data.value, this.data.folder);
    }
  }
}

defineElement(environment.element, MyHomeEnvironment);
