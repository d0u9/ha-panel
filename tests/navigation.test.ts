import { expect, it } from "vitest";
import { panelNavigation } from "../src/app/navigation";
import type { PanelRegistry, Route } from "../src/core/panel";
import type { Subpage } from "../src/core/subpage";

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
const panels = {
  example: { url_path: "example", config: { ha_panel: {} } },
  "example-admin": {
    url_path: "example-admin",
    require_admin: true,
    config: { ha_panel: { entry: "admin" } },
  },
} satisfies PanelRegistry;

const home: Route = { prefix: "/example", path: "" };
const adminRoute: Route = { prefix: "/example-admin", path: "" };

it("uses HA's route and panel paths to build application navigation", () => {
  const initial = panelNavigation(pages, panels.example, home, panels, true);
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
    true,
  );
  expect(nested.selected).toBe(readings);

  const standalone = panelNavigation(pages, panels["example-admin"], adminRoute, panels, true);
  expect(standalone.selected).toBe(adminPage);
  expect(standalone.links[0].href).toBe("/example");
});

it("hides administrator links and refuses to render an administrator entry for non-admin users", () => {
  const guest = panelNavigation(pages, panels.example, home, panels, false);
  expect(guest.links.map(({ id }) => id)).toEqual(["overview", "readings"]);
  expect(
    panelNavigation(pages, panels["example-admin"], adminRoute, panels, false).selected,
  ).toBeUndefined();
});

it("does not mount a privileged page through an unprotected entry or a nested route", () => {
  const unprotected = { ...panels["example-admin"], require_admin: false };
  const registry = { ...panels, "example-admin": unprotected };
  const admin = panelNavigation(pages, unprotected, adminRoute, registry, true);
  expect(admin.selected).toBeUndefined();
  expect(admin.links.some(({ id }) => id === "admin")).toBe(false);
  expect(
    panelNavigation(pages, panels.example, { ...home, path: "/admin" }, panels, true).selected,
  ).toBeUndefined();
});
