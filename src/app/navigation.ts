import type { Panel, PanelRegistry, Route } from "../core/panel";
import type { Subpage } from "../core/subpage";

function mayOpen(page: Subpage<unknown>, admin: boolean) {
  return !page.adminOnly || admin;
}

function matchesMount(page: Subpage<unknown>, panel: Panel) {
  return (
    (!page.adminOnly || panel.require_admin === true) && panel.config?.my_home?.entry === page.id
  );
}

function panelPath(panel?: Panel) {
  return panel?.url_path ? `/${panel.url_path}` : undefined;
}

export function panelNavigation(
  pages: readonly Subpage<unknown>[],
  panel: Panel | undefined,
  route: Route | undefined,
  panels: PanelRegistry,
  admin: boolean,
) {
  const visible = pages.filter((page) => mayOpen(page, admin));
  const inline = visible.filter((page) => !page.standalone);
  const entry = panel?.config?.my_home?.entry;
  const path = route?.path.replace(/^\/+|\/+$/g, "");
  const selected = entry
    ? !path && panel && visible.find((page) => page.standalone && matchesMount(page, panel))
    : path
      ? inline.find(({ id }) => id === path)
      : inline[0];

  const mounts = Object.values(panels).filter((item) => item.config?.my_home);
  const home = entry
    ? panelPath(mounts.find((item) => !item.config?.my_home?.entry))
    : route?.prefix || panelPath(panel);
  const links = visible.flatMap((page) => {
    const href = page.standalone
      ? panelPath(mounts.find((item) => matchesMount(page, item)))
      : home && (page === inline[0] ? home : `${home}/${page.id}`);
    return href ? [{ id: page.id, title: page.title, href }] : [];
  });

  return { selected: selected || undefined, links };
}
