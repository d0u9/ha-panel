import { type HassSnapshot, type PanelRegistry, panelPath } from "../../src/ha/host";

/** The only data taken from the official demo at the host boundary. */
export type PreviewData = Pick<HassSnapshot, "states" | "connection">;

export function previewSnapshot(
  data: PreviewData,
  context: Pick<HassSnapshot, "panels" | "user" | "themes">,
): HassSnapshot {
  return {
    states: data.states,
    connection: data.connection,
    fetchWithAuth: previewFetch,
    panels: context.panels,
    user: context.user,
    themes: context.themes,
  };
}

export function previewMount(panels: PanelRegistry, pathname: string) {
  const entries = Object.values(panels);
  const home = entries.find((panel) => panel.config?.ha_panel && !panel.config.ha_panel.entry);
  const path = pathname === "/" ? (panelPath(home) ?? pathname) : pathname;
  const panel = entries.find((entry) => {
    const prefix = panelPath(entry);
    return prefix && (path === prefix || path.startsWith(`${prefix}/`));
  });
  const prefix = panelPath(panel) ?? "";
  return { panel, route: { prefix, path: path.slice(prefix.length) } };
}

// Preview reads invented fixtures through the same host contract. It never saves.
const previewFetch: typeof fetch = async (input, init) => {
  const url = new URL(String(input), location.origin);
  const response = await fetch(
    url.pathname.replace(
      /^\/api\/ha_panel\/(environment|entity-manager|registry|views)\//,
      "/examples/data/",
    ),
    init,
  );
  const headers = new Headers(response.headers);
  headers.delete("ETag");
  return new Response(response.body, { status: response.status, headers });
};
