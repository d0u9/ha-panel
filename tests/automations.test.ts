import type { Collection, Connection } from "home-assistant-js-websocket";
import { expect, it, vi } from "vitest";
import { panelNavigation } from "../src/app/navigation";
import { subpages } from "../src/app/registry";
import { createRegistryModel } from "../src/data/registry-model";
import { decodeDescription } from "../src/ha/automations";
import { toAutomation } from "../src/ha/entity";
import { toMount, toMounts } from "../src/ha/host";
import { type CollectionResult, reloadedCollection } from "../src/ha/list";
import { follow } from "../src/ha/use-collection";
import { automationRows, sortValue } from "../src/pages/automations/model";
import { sortBy } from "../src/theme/sort";
import { entity } from "./entity-fixtures";

const registry = createRegistryModel({
  entities: [
    {
      id: "automation.example_lights",
      platform: "automation",
      uniqueId: "example/1",
      areaId: "area-a",
      labels: ["comfort"],
    },
  ],
  devices: [],
  areas: [{ id: "area-a", name: "Example living room", labels: [] }],
  floors: [],
  labels: [{ id: "comfort", name: "Comfort" }],
});
const all = () => true;

function rows(...states: ReturnType<typeof entity>[]) {
  return automationRows(
    states.flatMap((state) => toAutomation(state) ?? []),
    registry,
    all,
  );
}

it("lists automations only, with their registry facts and link to HA's editor", () => {
  expect(
    rows(
      entity("sensor.example", "1"),
      entity("automation.example_lights", "on", {
        friendly_name: "Example lights",
        last_triggered: "2026-01-01T10:00:00+00:00",
      }),
    ),
  ).toEqual([
    {
      id: "automation.example_lights",
      name: "Example lights",
      href: "/config/automation/edit/example%2F1",
      status: "enabled",
      lastTriggered: Date.parse("2026-01-01T10:00:00Z"),
      area: "Example living room",
      labels: "Comfort",
    },
  ]);
});

it("links an automation without an ID to HA's read-only view", () => {
  expect(
    rows(entity("automation.example_plain", "off", { last_triggered: null }))[0],
  ).toMatchObject({
    href: "/config/automation/show/automation.example_plain",
    status: "disabled",
    lastTriggered: null,
  });
});

it("keeps a broken automation, and leaves out deleted and hidden ones", () => {
  const broken = entity("automation.example_broken", "unavailable");
  const deleted = entity("automation.example_deleted", "unavailable", { restored: true });
  expect(
    rows(broken, deleted).map(({ id, status, lastTriggered }) => [id, status, lastTriggered]),
  ).toEqual([[broken.entity_id, "broken", undefined]]);
  expect(
    automationRows(
      [toAutomation(broken)].flatMap((item) => item ?? []),
      registry,
      () => false,
    ),
  ).toEqual([]);
});

it("sorts by the time an automation last ran, with never-run ones last", () => {
  const at = (id: string, last_triggered: string | null) => entity(id, "on", { last_triggered });
  const sorted = sortBy(
    rows(
      at("automation.never", null),
      at("automation.late", "2026-01-02T00:00:00Z"),
      at("automation.early", "2026-01-01T00:00:00Z"),
    ),
    { key: "lastTriggered", direction: "ascending" },
    sortValue,
  );
  expect(sorted.map(({ id }) => id)).toEqual([
    "automation.early",
    "automation.late",
    "automation.never",
  ]);
});

it("reads what an automation's author wrote about it", () => {
  expect(decodeDescription({ config: { description: "Example." } })).toBe("Example.");
  for (const config of [null, {}, { description: "" }])
    expect(decodeDescription({ config })).toBeUndefined();
  expect(() => decodeDescription(null)).toThrow();
});

it("reads descriptions again when Home Assistant reloads its automations", async () => {
  let reload = () => {};
  let description = "First.";
  const connection = {
    sendMessagePromise: vi.fn(async () => ({ config: { description } })),
    subscribeEvents: async (receive: () => void) => {
      reload = receive;
      return () => {};
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  } as unknown as Connection;
  const read = () => connection.sendMessagePromise<unknown>({ type: "example" });
  const seen: unknown[] = [];
  reloadedCollection(connection, "_haPanel/example", "automation_reloaded", async () =>
    decodeDescription(await read()),
  ).subscribe((value) => seen.push(value));
  await vi.waitFor(() => expect(seen.at(-1)).toEqual({ status: "ready", entries: "First." }));
  description = "Second.";
  reload();
  await vi.waitFor(() => expect(seen.at(-1)).toEqual({ status: "ready", entries: "Second." }));
});

it("asks again when somebody comes back to a failed collection", () => {
  const collection = (status: "ready" | "error") => ({
    state: status === "ready" ? { status, entries: "Example." } : { status, message: "Example." },
    refresh: vi.fn(async () => {}),
    subscribe: () => () => {},
  });
  const [failed, ready] = [collection("error"), collection("ready")];
  for (const one of [failed, ready])
    follow(one as unknown as Collection<CollectionResult<string>>, () => {});
  expect(failed.refresh).toHaveBeenCalledOnce();
  expect(ready.refresh).not.toHaveBeenCalled();
});

it("opens for assigned administrators only", () => {
  const id = "alice-id";
  const main = { url_path: "ha-panel", config: { ha_panel: { users: { [id]: ["automations"] } } } };
  const mount = {
    url_path: "ha-panel-automations",
    require_admin: true,
    config: { ha_panel: { entry: "automations" } },
  };
  const open = (admin: boolean) =>
    panelNavigation(
      subpages,
      toMount(mount),
      { prefix: "/ha-panel-automations", path: "" },
      toMounts({ main, mount }),
      { id, admin },
    );
  expect(open(true).selected?.id).toBe("automations");
  expect(open(true).links.map(({ href }) => href)).toEqual(["/ha-panel-automations"]);
  expect(open(false)).toEqual({ selected: undefined, links: [] });
});
