import type { Connection, HassEntityState, HassEntityStates } from "home-assistant-js-websocket";

export interface PanelConfig {
  ha_panel?: {
    entry?: string;
    title?: string;
    users?: Readonly<Record<string, readonly string[]>>;
  };
}

export interface Panel {
  config?: PanelConfig | null;
  require_admin?: boolean;
  url_path?: string;
}

export interface Route {
  prefix: string;
  path: string;
}

export type PanelRegistry = Readonly<Record<string, Panel>>;

export interface PanelUser {
  id: string;
  is_admin: boolean;
}

export function panelPath(panel?: Panel) {
  return panel?.url_path ? `/${panel.url_path}` : undefined;
}

/** The subset of HA's frontend object accepted at the panel boundary. */
export interface HassSnapshot {
  states: HassEntityStates;
  connection?: Connection;
  fetchWithAuth?: (path: string, init?: RequestInit) => Promise<Response>;
  panels?: PanelRegistry;
  user: PanelUser;
  themes?: { darkMode?: boolean };
  /** HA's own display of a state: translated, with the user's number, date and time settings. */
  formatEntityState?: (state: HassEntityState) => string;
}

/** HA and the development host mount the same custom element with these properties. */
export interface PanelHost extends HTMLElement {
  set hass(value: HassSnapshot | undefined);
  set panel(value: Panel | undefined);
  set route(value: Route | undefined);
  set narrow(value: boolean);
}
