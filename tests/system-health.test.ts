import { type Connection, ERR_CONNECTION_LOST } from "home-assistant-js-websocket";
import { expect, it, vi } from "vitest";
import entities from "../examples/entities.json";
import registries from "../examples/registries.json";
import health from "../examples/system-health.json";
import { errorMessage } from "../src/ha/error";
import {
  availableUpdates,
  backupEntityIds,
  backupTimes,
  discoveries,
  integrationProblems,
  notificationProblems,
  repairProblems,
} from "../src/ha/health";
import {
  configFlowCollection,
  decodeConfigEntries,
  decodeConfigFlows,
  decodeNotifications,
  decodeRepairs,
} from "../src/ha/health-sources";
import { registryDefinitions } from "../src/ha/registries";
import { systemHealth } from "../src/pages/system-health";
import { discoveredItems, problemItem, updateItems } from "../src/pages/system-health/model";
import { entity } from "./entity-fixtures";

const sent = health.subscriptions;
const texts = health.replies["frontend/get_translations"].resources;
const entries = decodeConfigEntries(sent["config_entries/subscribe"]).set;
const flows = decodeConfigFlows(sent["config_entries/flow/subscribe"]).set;
const issues = decodeRepairs(health.replies["repairs/list_issues"]);
const states = Object.fromEntries(
  entities.map((row) => [row.entity_id, entity(row.entity_id, row.state, row.attributes)]),
);

it("is a standalone page for administrators", () => {
  expect(systemHealth).toMatchObject({ adminOnly: true, standalone: true });
});

it("lists failed integrations, except disabled ones and those HA raises a sign-in repair for", () => {
  expect(integrationProblems(entries, [], texts)).toHaveLength(2);
  expect(integrationProblems(entries, flows, texts).map(problemItem)).toEqual([
    {
      id: "entry/example-entry-b",
      title: "Example weather",
      detail: "Example Weather · Setup failed, retrying · Timeout while connecting",
      href: "/config/integrations/integration/example_weather",
    },
  ]);
});

it("lists what HA discovered from any source, not sign-ins or flows a user started", () => {
  const user = { id: "u", domain: "example_hub", source: "user" };
  const future = { id: "f", domain: "example_new", source: "future_protocol" };
  expect(
    discoveredItems(discoveries([...flows, user, future], texts)).map(({ title }) => title),
  ).toEqual(["Example kitchen speaker", "example_new"]);
});

it("titles repairs from HA's texts, most severe first, and leaves out ignored ones", () => {
  const [issue] = issues;
  const list = [
    issue,
    { ...issue, id: "untranslated", translationKey: "x", severity: "critical" },
    { ...issue, id: "ignored", ignored: true },
  ];
  expect(repairProblems(list, texts, texts).map(({ title }) => title)).toEqual([
    "untranslated",
    "Example hub runs outdated firmware",
  ]);
});

it("says what a repair is about", () => {
  expect(repairProblems(issues.slice(0, 1), texts, texts).map(problemItem)).toEqual([
    expect.objectContaining({ detail: "Repair · Example Hub", href: "/config/repairs" }),
  ]);
});

it("reports only HA notifications about a problem, without their Markdown links", () => {
  const { set } = decodeNotifications(sent["persistent_notification/subscribe"]);
  const other = { id: "example", message: "", createdAt: "" };
  expect(notificationProblems([...set, other]).map(problemItem)).toEqual([
    expect.objectContaining({
      title: "Failed sign-in attempt",
      time: Date.parse("2026-01-02T08:00:00Z"),
    }),
  ]);
});

it("reports integrations set up from YAML that failed", () => {
  const message =
    "Could not be set up:\n\n - [example](/x) ([Show logs](/config/logs?filter=example))";
  expect(
    notificationProblems([{ id: "invalid_config", message, createdAt: "" }]).map(problemItem),
  ).toEqual([
    expect.objectContaining({
      title: "Integrations could not be set up",
      detail: "Could not be set up:\n\n - example",
      time: undefined,
    }),
  ]);
});

it("lists available updates the panel shows", () => {
  const all = { ...states, "update.example_done": entity("update.example_done", "off") };
  expect(updateItems(availableUpdates(all), () => true)).toEqual([
    expect.objectContaining({ title: "Example hub", detail: "1.0.0 → 1.1.0" }),
  ]);
  expect(updateItems(availableUpdates(all), () => false)).toEqual([]);
});

it("finds backup entities by unique ID and reads their times", () => {
  const registered = registryDefinitions.entities.decode(registries.entities);
  expect(backupTimes(backupEntityIds(registered).map((id) => states[id]))).toEqual({
    lastSuccess: Date.parse("2026-01-01T04:45:00Z"),
    lastAttempt: Date.parse("2026-01-02T04:45:00Z"),
    next: Date.parse("2026-01-03T04:45:00Z"),
    href: "/config/backup",
  });
  expect(backupTimes([undefined, undefined])).toBeUndefined();
  const [unknown, unavailable] = ["unknown", "unavailable"].map((state) =>
    entity("sensor.example_backup", state),
  );
  expect(backupTimes([unknown, unavailable, undefined])).toEqual({
    lastSuccess: null,
    lastAttempt: undefined,
    next: undefined,
    href: "/config/backup",
  });
});

it("follows added and removed flows, and starts again from HA's list after a reconnect", async () => {
  let send: (message: unknown) => void = () => {};
  const connection = {
    subscribeMessage: vi.fn(async (receive: typeof send) => {
      send = receive;
      return () => {};
    }),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  } as unknown as Connection;
  const collection = configFlowCollection(connection);
  collection.subscribe(() => {});
  const [first, second] = sent["config_entries/flow/subscribe"];
  const ids = () =>
    collection.state.status === "ready" ? collection.state.entries.map(({ id }) => id) : undefined;
  send([first]);
  send([{ ...second, type: "added" }]);
  expect(ids()).toEqual([first.flow_id, second.flow_id]);
  send([{ type: "removed", flow_id: first.flow_id }]);
  expect(ids()).toEqual([second.flow_id]);
  send([first]);
  expect(ids()).toEqual([first.flow_id]);
  send([]);
  expect(ids()).toEqual([]);
  send("malformed");
  send([{ ...second, type: "added" }]);
  expect(collection.state).toEqual({ status: "error", message: "Invalid list." });
  send([first]);
  expect(ids()).toEqual([first.flow_id]);
});

it("says why a source failed, also when the connection was lost", () => {
  const lost = { code: ERR_CONNECTION_LOST, message: "Connection lost" };
  expect(errorMessage({ code: "unauthorized", message: "Unauthorized" })).toBe("Unauthorized");
  expect(errorMessage({ type: "result", success: false, error: lost })).toBe("Connection lost");
  expect(errorMessage(ERR_CONNECTION_LOST)).toBe("Connection lost");
  expect(errorMessage(new Error("Invalid list."))).toBe("Invalid list.");
});
