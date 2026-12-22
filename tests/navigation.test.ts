import { expect, it } from "vitest";
import { panelNavigation as navigate } from "../src/app/navigation";
import type { Route, User } from "../src/core/session";
import type { Subpage } from "../src/core/subpage";
import { type Panel, type PanelRegistry, toMount, toMounts } from "../src/ha/host";

const panelNavigation = (
  pages: Subpage<unknown>[],
  panel: Panel,
  route: Route,
  registry: PanelRegistry,
  user?: User,
) => navigate(pages, toMount(panel), route, toMounts(registry), user);

const overview = { id: "overview", title: "Overview", Component: () => null };
const readings = { id: "readings", title: "Readings", Component: () => null };
const adminPage = {
  id: "admin",
  title: "Admin",
  Component: () => null,
  adminOnly: true,
  standalone: true,
};
const pages = [overview, readings, adminPage] satisfies Subpage<unknown>[];
const alice = { id: "alice-id", admin: true };
const bob = { id: "bob-id", admin: false };
const panels = {
  example: {
    url_path: "example",
    config: {
      ha_panel: {
        users: { [alice.id]: ["overview", "readings", "admin"], [bob.id]: ["readings", "admin"] },
      },
    },
  },
  "example-admin": {
    url_path: "example-admin",
    require_admin: true,
    config: { ha_panel: { entry: "admin" } },
  },
} satisfies PanelRegistry;

const home: Route = { prefix: "/example", path: "" };
const adminRoute: Route = { prefix: "/example-admin", path: "" };

it("uses HA's route and panel paths to build application navigation", () => {
  const initial = panelNavigation(pages, panels.example, home, panels, alice);
  expect(initial.selected).toBe(overview);
  expect(initial.links.map(({ href }) => href)).toEqual([
    "/example",
    "/example/readings",
    "/example-admin",
  ]);

  const nested = panelNavigation(
    pages,
    panels.example,
    { ...home, path: "/readings" },
    panels,
    alice,
  );
  expect(nested.selected).toBe(readings);

  const standalone = panelNavigation(pages, panels["example-admin"], adminRoute, panels, alice);
  expect(standalone.selected).toBe(adminPage);
  expect(standalone.links[0].href).toBe("/example");
});

it("hides administrator links and refuses to render an administrator entry for non-admin users", () => {
  const guest = panelNavigation(pages, panels.example, home, panels, bob);
  expect(guest.links.map(({ id }) => id)).toEqual(["readings"]);
  expect(guest.selected).toBe(readings);
  expect(
    panelNavigation(pages, panels["example-admin"], adminRoute, panels, bob).selected,
  ).toBeUndefined();
  expect(
    panelNavigation(pages, panels.example, { ...home, path: "/overview" }, panels, bob).selected,
  ).toBeUndefined();
});

it("does not mount a privileged page through an unprotected entry or a nested route", () => {
  const unprotected = { ...panels["example-admin"], require_admin: false };
  const registry = { ...panels, "example-admin": unprotected };
  const admin = panelNavigation(pages, unprotected, adminRoute, registry, alice);
  expect(admin.selected).toBeUndefined();
  expect(admin.links.some(({ id }) => id === "admin")).toBe(false);
  expect(
    panelNavigation(pages, panels.example, { ...home, path: "/admin" }, panels, alice).selected,
  ).toBeUndefined();
});

it("provides no links or page to an unassigned user even if they are an administrator", () => {
  const unknown = { id: "unknown-id", name: "alice", admin: true };
  expect(panelNavigation(pages, panels.example, home, panels, unknown)).toEqual({
    selected: undefined,
    links: [],
  });
  expect(panelNavigation(pages, panels["example-admin"], adminRoute, panels, unknown)).toEqual({
    selected: undefined,
    links: [],
  });
  expect(panelNavigation(pages, panels.example, home, panels, undefined)).toEqual({
    selected: undefined,
    links: [],
  });
});

it("does not grant an assigned administrator access to an unassigned standalone page", () => {
  const assignedAdmin = { ...bob, admin: true };
  const main = { ...panels.example, config: { ha_panel: { users: { [bob.id]: ["readings"] } } } };
  const registry = { ...panels, example: main };
  expect(
    panelNavigation(pages, panels["example-admin"], adminRoute, registry, assignedAdmin).selected,
  ).toBeUndefined();
});
