export interface PanelConfig {
  my_home?: { entry?: string };
  [section: string]: { data?: string; entry?: string } | undefined;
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
