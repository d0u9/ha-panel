import {
  type Panel,
  type PanelRegistry,
  type PanelUser,
  panelPath,
  type Route,
} from "../core/panel";
import type { Subpage } from "../core/subpage";

function mayOpen(page: Subpage<unknown>, admin: boolean) {
  return !page.adminOnly || admin;
}

function matchesMount(page: Subpage<unknown>, panel: Panel) {
  return (
    (!page.adminOnly || panel.require_admin === true) && panel.config?.ha_panel?.entry === page.id
  );
}

export function panelNavigation(
  pages: readonly Subpage<unknown>[],
  panel: Panel | undefined,
  route: Route | undefined,
  panels: PanelRegistry,
  user: PanelUser | undefined,
) {
  const entry = panel?.config?.ha_panel?.entry;
  const mounts = Object.values(panels).filter((item) => item.config?.ha_panel);
  const main = mounts.find((item) => !item.config?.ha_panel?.entry);
  const users = (entry ? main : panel)?.config?.ha_panel?.users;
  const assigned = user && users && Object.hasOwn(users, user.id) ? users[user.id] : [];
  const visible = pages.filter(
    (page) => assigned.includes(page.id) && mayOpen(page, user?.is_admin === true),
  );
  const inline = visible.filter((page) => !page.standalone);
  const path = route?.path.replace(/^\/+|\/+$/g, "");
  const selected = entry
    ? !path && panel && visible.find((page) => page.standalone && matchesMount(page, panel))
    : path
      ? inline.find(({ id }) => id === path)
      : inline[0];

  const home = entry ? panelPath(main) : route?.prefix || panelPath(panel);
  const links = visible.flatMap((page) => {
    const href = page.standalone
      ? panelPath(mounts.find((item) => matchesMount(page, item)))
      : home && (page === inline[0] ? home : `${home}/${page.id}`);
    return href ? [{ id: page.id, title: page.title, href }] : [];
  });

  return { selected: selected || undefined, links };
}
