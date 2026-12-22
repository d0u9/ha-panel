import type { Mount, Route, User } from "../core/session";
import type { Subpage } from "../core/subpage";

function mayOpen(page: Subpage<unknown>, admin: boolean) {
  return !page.adminOnly || admin;
}

function matchesMount(page: Subpage<unknown>, mount: Mount) {
  return (!page.adminOnly || mount.admin) && mount.entry === page.id;
}

export function panelNavigation(
  pages: readonly Subpage<unknown>[],
  mount: Mount | undefined,
  route: Route | undefined,
  mounts: readonly Mount[],
  user: User | undefined,
) {
  const entry = mount?.entry;
  const main = mounts.find((item) => !item.entry);
  const users = (entry ? main : mount)?.users;
  const assigned = user && users && Object.hasOwn(users, user.id) ? users[user.id] : [];
  const visible = pages.filter(
    (page) => assigned.includes(page.id) && mayOpen(page, user?.admin === true),
  );
  const inline = visible.filter((page) => !page.standalone);
  const path = route?.path.replace(/^\/+|\/+$/g, "");
  const selected = entry
    ? !path && visible.find((page) => page.standalone && matchesMount(page, mount))
    : path
      ? inline.find(({ id }) => id === path)
      : inline[0];

  const home = entry ? main?.path : route?.prefix || mount?.path;
  const links = visible.flatMap((page) => {
    const href = page.standalone
      ? mounts.find((item) => matchesMount(page, item))?.path
      : home && (page === inline[0] ? home : `${home}/${page.id}`);
    return href ? [{ id: page.id, title: page.title, href }] : [];
  });

  return { selected: selected || undefined, links };
}
