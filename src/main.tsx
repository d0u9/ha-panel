import { type ReactNode, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { consoleLogger } from "./app/console-logger";
import { Shell } from "./app/Shell";
import { defineElement } from "./core/elements";
import { LoggerContext } from "./core/log";
import { PortalContainer } from "./core/portal";
import type { Route } from "./core/session";
import { createViewState, ViewStateContext } from "./core/view-state";
import { HassStoreContext } from "./ha/context";
import { createHassStore } from "./ha/hass-store";
import { type HassSnapshot, type Panel, type PanelHost, toMount } from "./ha/host";
import { useDarkMode } from "./ha/session";
import { ThemeModeContext } from "./theme/mode";
import { mountTheme } from "./theme/mount";

function PanelRoot({ children }: { children?: ReactNode }) {
  const dark = useDarkMode();
  const [portal, setPortal] = useState<HTMLDivElement | null>(null);
  return (
    <div className={dark ? "panel-theme dark" : "panel-theme"}>
      <ThemeModeContext.Provider value={dark ? "dark" : "light"}>
        <PortalContainer.Provider value={portal}>{children}</PortalContainer.Provider>
      </ThemeModeContext.Provider>
      <div ref={setPortal} />
    </div>
  );
}

class HaPanelRoot extends HTMLElement implements PanelHost {
  private readonly store = createHassStore();
  private readonly view = createViewState(window);
  private readonly mount = document.createElement("div");
  private root?: Root;
  private panelValue?: Panel;
  private routeValue?: Route;
  private narrowValue = false;

  constructor() {
    super();
    const shadow = this.attachShadow({ mode: "open" });
    mountTheme(shadow);
    this.mount.className = "h-full";
    shadow.append(this.mount);
    // Before a link leaves the history entry that the view belongs to.
    this.addEventListener("click", () => this.view.flush(), { capture: true });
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
    if (value) this.view.arrive(value.prefix);
    this.render();
  }

  set narrow(value: boolean) {
    if (this.narrowValue === value) return;
    this.narrowValue = value;
    this.render();
  }

  connectedCallback() {
    this.root = createRoot(this.mount, {
      onCaughtError: (error) =>
        consoleLogger.warning("Part of the panel failed and shows its error", { error }),
    });
    this.render();
  }

  disconnectedCallback() {
    this.root?.unmount();
    this.root = undefined;
    this.view.stop();
  }

  private render() {
    this.root?.render(
      <LoggerContext.Provider value={consoleLogger}>
        <HassStoreContext.Provider value={this.store}>
          <ViewStateContext.Provider value={this.view}>
            <PanelRoot>
              <Shell
                mount={toMount(this.panelValue)}
                route={this.routeValue}
                narrow={this.narrowValue}
              />
            </PanelRoot>
          </ViewStateContext.Provider>
        </HassStoreContext.Provider>
      </LoggerContext.Provider>,
    );
  }
}

defineElement("hapanel-root", HaPanelRoot);
