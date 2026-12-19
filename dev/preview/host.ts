import { type HassSnapshot, type PanelRegistry, panelPath } from "../../src/core/panel";

/** The only data taken from the official demo at the host boundary. */
export type PreviewData = Pick<HassSnapshot, "states" | "connection">;

export function previewSnapshot(
  data: PreviewData,
  context: Pick<HassSnapshot, "panels" | "user" | "themes">,
): HassSnapshot {
  return {
    states: data.states,
    connection: data.connection,
    panels: context.panels,
    user: context.user,
    themes: context.themes,
  };
}

export function previewMount(panels: PanelRegistry, pathname: string) {
  const entries = Object.values(panels);
  const home = entries.find((panel) => panel.config?.my_home && !panel.config.my_home.entry);
  const path = pathname === "/" ? (panelPath(home) ?? pathname) : pathname;
  const panel = entries.find((entry) => {
    const prefix = panelPath(entry);
    return prefix && (path === prefix || path.startsWith(`${prefix}/`));
  });
  const prefix = panelPath(panel) ?? "";
  return { panel, route: { prefix, path: path.slice(prefix.length) } };
}
