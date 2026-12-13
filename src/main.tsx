import { type ReactNode, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { type Panel, type Route, Shell } from "./app/Shell";
import { defineElement } from "./core/elements";
import { PortalContainer } from "./core/portal";
import { HassStoreContext, useDarkMode } from "./data/hass-hooks";
import { createHassStore, type HassSnapshot } from "./data/hass-store";
import theme from "./theme/tokens.css?inline";

function PanelRoot({ children }: { children?: ReactNode }) {
  const dark = useDarkMode();
  const [portal, setPortal] = useState<HTMLDivElement | null>(null);
  return (
    <div className={dark ? "panel-theme dark" : "panel-theme"}>
      <PortalContainer.Provider value={portal}>{children}</PortalContainer.Provider>
      <div ref={setPortal} />
    </div>
  );
}

class MyHomePanel extends HTMLElement {
  private readonly store = createHassStore();
  private readonly mount = document.createElement("div");
  private root?: Root;
  private panelValue?: Panel;
  private routeValue?: Route;
  private narrowValue = false;

  constructor() {
    super();
    const shadow = this.attachShadow({ mode: "open" });
    const stylesheet = new CSSStyleSheet();
    stylesheet.replaceSync(theme);
    shadow.adoptedStyleSheets = [stylesheet];
    this.mount.className = "h-full";
    shadow.append(this.mount);
  }

  set hass(value: HassSnapshot | undefined) {
    this.store.set(value);
  }

  set panel(value: Panel | undefined) {
    if (this.panelValue === value) return;
    this.panelValue = value;
    this.render();
  }

  set route(value: Route | undefined) {
    if (this.routeValue === value) return;
    this.routeValue = value;
    this.render();
  }

  set narrow(value: boolean) {
    if (this.narrowValue === value) return;
    this.narrowValue = value;
    this.render();
  }

  connectedCallback() {
    this.root = createRoot(this.mount);
    this.render();
  }

  disconnectedCallback() {
    this.root?.unmount();
    this.root = undefined;
  }

  private render() {
    this.root?.render(
      <HassStoreContext.Provider value={this.store}>
        <PanelRoot>
          <Shell panel={this.panelValue} route={this.routeValue} narrow={this.narrowValue} />
        </PanelRoot>
      </HassStoreContext.Provider>,
    );
  }
}

defineElement("my-home-panel", MyHomePanel);
