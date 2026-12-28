import { expect, it } from "vitest";
import { sharedAnswer } from "../src/backend/shared-answer";
import { decodeReferences } from "../src/backend/use-device-references";
import type { Channel } from "../src/core/channel";
import {
  changeDevice,
  type DeviceReference,
  deviceRule,
  type RegistryDocument,
  registryFile,
  registrySource,
  validDeviceReference,
} from "../src/data/device-rules";
import { createRegistryModel } from "../src/data/registry-model";
import { storeColumns, viewsSource } from "../src/data/use-columns";
import { draftAfterSave } from "../src/data/use-draft";
import { shownColumns } from "../src/pages/entity-manager/columns";
import { deviceRows, deviceValue, pendingDevice } from "../src/pages/entity-manager/devices";
import { deviceLines, entityLines, noFilter } from "../src/pages/entity-manager/lines";
import { entityRows } from "../src/pages/entity-manager/model";
import { toggled } from "../src/pages/entity-manager/toggled";
import type { SortState } from "../src/theme/sort";

const device = (id: string, more: object = {}) => ({
  id,
  name: `Example ${id}`,
  integrationDomains: ["example"],
  labels: [] as string[],
  ...more,
});
const entity = (name: string, deviceId?: string, labels: string[] = []) => ({
  id: `sensor.${name}`,
  platform: "example",
  uniqueId: name,
  name: name,
  deviceId,
  labels,
});

const registry = createRegistryModel({
  entities: [
    { ...entity("one_b", "one", ["label_a", "label_b"]), name: "Example one B" },
    entity("one_a", "one"),
    entity("child_a", "child", ["label_b"]),
    entity("alone"),
    entity("lost", "gone"),
  ],
  devices: [
    device("one", { labels: ["label_a"], areaId: "area_a" }),
    device("child", { parentId: "one" }),
    device("empty"),
  ],
  areas: [{ id: "area_a", name: "Area A", labels: [] }],
  floors: [],
  labels: [
    { id: "label_a", name: "Label A" },
    { id: "label_b", name: "Label B" },
  ],
});
const devices = deviceRows(
  registry,
  () => undefined,
  (id) => id !== "empty",
);
const rows = entityRows({}, registry);
const sort: SortState<"name"> = { key: "name", direction: "ascending" };
const shown = { search: "", facet: "", labels: noFilter, sort };
const names = (lines: ReturnType<typeof deviceLines>) =>
  lines.map((line) => {
    const name =
      line.kind === "group" ? line.name : line.kind === "entity" ? line.title : line.row.name;
    return `${"-".repeat(line.within.length)}${name}`;
  });

it("stands entities and child devices under their device and shows the others too", () => {
  expect(names(deviceLines(devices, rows, shown))).toEqual([
    "Example empty",
    "Example one",
    "-B",
    "-one_a",
    "-Example child",
    "--child_a",
    "No device",
    "-alone",
    "-lost",
  ]);
});

it("keeps the devices above what a search or label filter finds", () => {
  const search = (query: string) => names(deviceLines(devices, rows, { ...shown, search: query }));
  expect(search("child_a")).toEqual(["Example one", "-Example child", "--child_a"]);
  expect(search("example empty")).toEqual(["Example empty"]);
  const labelled = (ids: string[], none = false) =>
    names(deviceLines(devices, rows, { ...shown, labels: { ids, none } }));
  // Any of the labels, and only what a row has itself: one_a does not count the label of its device.
  expect(labelled(["label_a"])).toEqual(["Example one", "-B"]);
  expect(labelled(["label_b"])).toEqual(["Example one", "-B", "-Example child", "--child_a"]);
  expect(labelled([], true)).not.toContain("-B");
  const facet = JSON.stringify(["type", "light"]);
  expect(deviceLines(devices, rows, { ...shown, facet })).toEqual([]);
});

it("shows an entity in the group of each of its labels, under keys of its own", () => {
  const lines = entityLines(rows, shown, "labels");
  expect(names(lines).filter((name) => !name.startsWith("-"))).toEqual([
    "Label A",
    "Label B",
    "None",
  ]);
  expect(names(lines).filter((name) => name === "-Example one B")).toHaveLength(2);
  expect(new Set(lines.map(({ key }) => key)).size).toBe(lines.length);
  expect(entityLines(rows, shown, "").every(({ kind }) => kind === "entity")).toBe(true);
});

it("declares a device under the reference it has, else the preferred one", () => {
  const refs: DeviceReference[] = [
    { identifier: ["example", "one"] },
    { connection: ["mac", "00:00:00:00:00:01"] },
  ];
  const empty: RegistryDocument = { areas: { area_a: {} }, labels: {}, devices: [] };
  const added = changeDevice(empty, refs, { labels: [] });
  expect(added).toEqual({ ...empty, devices: [{ ref: refs[0], labels: [] }] });
  const known = { ...empty, devices: [{ ref: refs[1], name: "Example" }] };
  expect(changeDevice(known, refs, { labels: ["label_a"] }).devices).toEqual([
    { ref: refs[1], name: "Example", labels: ["label_a"] },
  ]);
  expect(changeDevice(empty, [], { labels: [] })).toBe(empty);
  expect(deviceRule(known.devices, refs)).toBe(known.devices[0]);
  expect(registrySource.validate({ [registryFile]: added })).toEqual(added);
  for (const invalid of [undefined, [], { devices: {} }, { devices: [{ ref: {} }] }])
    expect(() => registrySource.validate({ [registryFile]: invalid })).toThrow();
  expect(validDeviceReference({ identifier: "example" })).toBe(false);
  expect(decodeReferences({ one: refs })).toEqual({ one: refs });
  expect(() => decodeReferences({ one: "example" })).toThrow();
});

it("shows a device with its draft and says what the home has otherwise", () => {
  const rule = { ref: { identifier: ["example", "one"] }, labels: ["label_b"], area_id: null };
  const [row] = deviceRows(
    registry,
    (id) => (id === "one" ? rule : undefined),
    () => true,
  );
  expect([deviceValue(row, "labels"), deviceValue(row, "area"), deviceValue(row, "state")]).toEqual(
    ["Label B", "None", ""],
  );
  expect(pendingDevice(row.device, rule)).toEqual(["labels", "area_id"]);
  expect(pendingDevice(row.device, { ref: rule.ref, labels: ["label_a"] })).toEqual([]);
  expect(devices.map(({ settable }) => settable)).toEqual([true, true, false]);
});

it("shows known saved columns, and no device column in the tree", () => {
  const saved = ["area", "device", "removed-column"];
  expect(shownColumns(saved, false)).toEqual(["area", "device"]);
  expect(shownColumns(saved, true)).toEqual(["area"]);
  const views = { columns: { "example-table": saved } };
  expect(viewsSource.validate({ "table-views.json": views })).toEqual(views);
  expect(() =>
    viewsSource.validate({ "table-views.json": { columns: { example: "area" } } }),
  ).toThrow();
});

it("shows the area an entity gets from its device when the draft gives it none", () => {
  const model = createRegistryModel({
    entities: [{ ...entity("own", "one"), areaId: "area_b" }],
    devices: [device("one", { areaId: "area_a" })],
    areas: [
      { id: "area_a", name: "Area A", labels: [] },
      { id: "area_b", name: "Area B", labels: [] },
    ],
    floors: [],
    labels: [],
  });
  const area = (settings?: { area_id?: string | null }) =>
    entityRows({}, model, undefined, () => settings)[0].area;
  expect(area()).toBe("Area B");
  expect(area({ area_id: "area_a" })).toBe("Area A");
  expect(area({ area_id: null })).toBe("Area A");
});

it("tells an answer that could not be read from an empty one", async () => {
  const warnings: unknown[] = [];
  const logger = {
    debug: () => {},
    info: () => {},
    warning: (message: string) => warnings.push(message),
    error: () => {},
  };
  let load: (() => Promise<unknown>) | undefined;
  const channel = {
    shared: (_key: string, given: () => Promise<unknown>) => {
      load = given;
    },
  } as unknown as Channel;
  const answer = (ask: () => Promise<unknown>) => {
    const failure = "Example is not shown";
    sharedAnswer(
      channel,
      { key: "example", ask, decode: decodeReferences, empty: {}, failure },
      logger,
    );
    return load?.();
  };
  expect(await answer(async () => ({}))).toEqual({ value: {}, failed: false });
  expect(await answer(async () => "unreadable")).toEqual({ value: {}, failed: true });
  expect(await answer(() => Promise.reject(new Error("away")))).toEqual({
    value: {},
    failed: true,
  });
  expect(warnings).toEqual(["Example is not shown", "Example is not shown"]);
});

it("adds a chosen value once and takes it out", () => {
  expect(toggled(["a"], "b", true)).toEqual(["a", "b"]);
  expect(toggled(["a"], "a", true)).toEqual(["a"]);
  expect(toggled(["a", "b"], "a", false)).toEqual(["b"]);
});

it("keeps what was saved, under its new version, until the saved document can be read", () => {
  const folder = new URL("https://example.test/");
  const ready = { status: "ready", value: "saved", folder } as const;
  expect(draftAfterSave(ready, "draft", "2")).toBeUndefined();
  const failed = { status: "error", message: "away" } as const;
  expect(draftAfterSave(failed, "draft", "2")).toEqual({ value: "draft", version: "2" });
});

it("replaces a choice of columns only once the saved ones can be read", async () => {
  const folder = new URL("https://example.test/");
  const file = "table-views.json";
  const value = { columns: { other: ["area"] } };
  const ready = { status: "ready", value, folder, versions: { [file]: "1" } } as const;
  const failed = { status: "error", message: "away" } as const;
  const saved: string[] = [];
  const store = (...replies: Awaited<ReturnType<Parameters<typeof storeColumns>[0]["reload"]>>[]) =>
    storeColumns(
      {
        reload: async () => replies.shift() ?? failed,
        save: async (_folder, _file, content) => {
          saved.push(content);
          return "2";
        },
      },
      "example",
      ["state"],
      "not saved",
    );
  expect(await store(ready, ready)).toBe(true);
  expect(JSON.parse(saved[0])).toEqual({ columns: { other: ["area"], example: ["state"] } });
  expect(await store(ready, failed)).toBe(false);
  expect(await store({ ...ready, versions: undefined })).toBe(false);
  expect(saved).toHaveLength(2);
  await expect(store(failed)).rejects.toThrow("not saved");
});
