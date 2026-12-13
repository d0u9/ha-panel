import { html, LitElement, type PropertyValues } from "lit";
import { defineElement } from "../../core/elements";
import type { PageData, Subpage } from "../../core/subpage";

interface EnvironmentData {
  floorplan: string;
  markers: Record<string, unknown>;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype
  );
}

const layoutFile = "environment.json";

export const environment: Subpage<EnvironmentData> = {
  id: "environment",
  title: "Environment",
  element: "my-home-environment",
  dataFiles: [layoutFile],
  validate(files) {
    const layout = files[layoutFile];
    if (
      !isPlainObject(layout) ||
      typeof layout.floorplan !== "string" ||
      !layout.floorplan.trim()
    ) {
      throw new Error("floorplan must be a non-empty string.");
    }
    if (!isPlainObject(layout.markers))
      throw new Error("markers must be an object keyed by entity ID.");
    return { floorplan: layout.floorplan, markers: layout.markers };
  },
};

class MyHomeEnvironment extends LitElement {
  static properties = { data: { attribute: false } };
  data: PageData<EnvironmentData> = { status: "loading" };

  protected shouldUpdate(changed: PropertyValues<this>) {
    return changed.has("data");
  }

  render() {
    switch (this.data.status) {
      case "loading":
        return html`<p role="status">Loading…</p>`;
      case "error":
        return html`<p role="alert">${this.data.message}</p>`;
      case "ready":
        return html`<p>Loaded ${Object.keys(this.data.value.markers).length} markers.</p>`;
    }
  }
}

defineElement(environment.element, MyHomeEnvironment);
