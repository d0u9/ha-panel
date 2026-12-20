import { expect, it, vi } from "vitest";
import home from "../contracts/homedash/layout/valid/home.json";
import { createHassStore } from "../src/data/hass-store";
import { exportLayout, validate } from "../src/pages/environment/adapters/homedash";
import { change, type Edit, history, redo, undo } from "../src/pages/environment/editor/history";
import { applyEntityEdit } from "../src/pages/environment/editor/useLayoutEditor";
import { place, placeEntity, remove } from "../src/pages/environment/layout";
import { imageRect, project, toFraction } from "../src/pages/environment/layout/geometry";
import { markerById, markerForMember, sameLayout } from "../src/pages/environment/layout/model";
import {
  addMember,
  moveMarker,
  removeMember,
  renameMarker,
  reorderMarkers,
  reorderMembers,
  replaceMember,
} from "../src/pages/environment/layout/operations";
import { prepareExport } from "../src/pages/environment/transfer";
import { entity } from "./entity-fixtures";

const original = validate(home);
const group = "living-climate";
const door = "binary_sensor.example_door";
const humidity = "sensor.living_humidity";
const temperature = "sensor.living_temperature";
const battery = "sensor.example_battery";
const position = { x: 0.25, y: 0.75 };

it("transfers members atomically and removes an emptied source", () => {
  const joined = addMember(original, group, door);
  expect(joined.markers).toHaveLength(1);
  expect(markerById(joined, group)?.members).toEqual([temperature, humidity, door]);
  expect(addMember(joined, group, door)).toBe(joined);
  expect(addMember(joined, "missing", temperature)).toBe(joined);
  expect(validate(JSON.parse(exportLayout(joined)))).toEqual(joined);
  expect(original).toEqual(validate(home));
});

it("splits a reading without moving its siblings or losing a singleton's identity", () => {
  const split = placeEntity(original, temperature, position, true);
  expect(markerForMember(split, temperature)).toMatchObject({
    position,
    name: null,
    members: [temperature],
  });
  expect(markerById(split, group)).toMatchObject({
    name: "Living room",
    members: [humidity],
    position: { x: 0.27, y: 0.4 },
  });
  expect(markerForMember(placeEntity(split, door, position, true), door)?.id).toBe("door");
});

it("replaces in place, rejects duplicates and keeps order across export", () => {
  expect(replaceMember(original, humidity, door)).toBe(original);
  const replaced = replaceMember(original, humidity, battery);
  expect(markerById(replaced, group)?.members).toEqual([temperature, battery]);
  const ordered = reorderMarkers(reorderMembers(replaced, battery, 0), group, 0);
  const named = renameMarker(ordered, group, "  Climate  ");
  const saved = validate(JSON.parse(exportLayout(named)));
  expect(saved.markers[0]).toMatchObject({
    id: group,
    name: "Climate",
    members: [battery, temperature],
  });
  expect(renameMarker(saved, group, " ").markers[0].name).toBeNull();
  expect(removeMember(saved, battery).markers[0].members).toEqual([temperature]);
});

it("keeps unknown attributes with their owners through reordering and editing", () => {
  const doc = {
    ...home,
    extension: { value: true },
    floorplan: { ...home.floorplan, format: "example" },
    items: home.items.map((item) => ({ ...item, tag: item.id })),
  };
  const moved = moveMarker(reorderMarkers(validate(doc), group, 0), group, position);
  expect(JSON.parse(exportLayout(moved))).toStrictEqual({
    ...doc,
    items: [{ ...doc.items[1], ...position }, doc.items[0]],
  });
});

it("accepts 255-character refs and reports oversized ones before download or copy", () => {
  const limit = "sensor.".padEnd(255, "a");
  const valid = addMember(original, group, limit);
  expect(prepareExport(valid).text).toBe(exportLayout(valid));
  const rejected = prepareExport(addMember(original, group, `${limit}b`));
  expect(rejected.text).toBeUndefined();
  expect(rejected.error).toContain("Invalid entity ID");
});

it("undoes one gesture at a time and discards redo only on a new edit", () => {
  const first = {};
  const start = history(original);
  const drag = change(start, (l) => moveMarker(l, group, position), first);
  const end = change(drag, (l) => moveMarker(l, group, { x: 1, y: 0 }), first);
  expect(undo(end).present).toBe(original);
  expect(redo(undo(end)).present).toBe(end.present);
  const second = change(end, (l) => moveMarker(l, group, position), {});
  expect(undo(second).present).toBe(end.present);
  const back = undo(second);
  expect(change(back, (l) => addMember(l, group, humidity))).toBe(back);
  expect(change(back, (l) => removeMember(l, door)).future).toEqual([]);
  expect(
    sameLayout(original, reorderMembers(reorderMembers(original, temperature, 1), temperature, 0)),
  ).toBe(true);
});

it.each([
  { width: 400, height: 800 },
  { width: 900, height: 200 },
])("inverts fitted coordinates with padding in $width x $height", (box) => {
  const bounds = imageRect(original.image, box);
  const screen = project(bounds, position);
  expect(toFraction(bounds, screen.left, screen.top)).toEqual(position);
});

it("keeps redo when a drag ends at its original position", () => {
  const renamed = change(history(original), (l) => renameMarker(l, group, "Climate"));
  const start = undo(renamed);
  const gesture = {};
  const away = change(start, (l) => moveMarker(l, group, position), gesture);
  const back = change(away, (l) => moveMarker(l, group, original.markers[1].position), gesture);
  expect(back.present).toBe(original);
  expect(back.past).toEqual(start.past);
  expect(redo(back).present).toBe(renamed.present);
  const moved = change(back, (l) => moveMarker(l, group, position), gesture);
  expect(moved.future).toHaveLength(0);
  expect(undo(moved).present).toBe(original);
});

it("identifies targets by their declared grammar, even when a marker is absent", () => {
  expect(remove(original, "gone")).toEqual(original);
  expect(place(original, "gone", position)).toEqual(original);
  expect(() => remove(original, "???")).toThrow("Invalid layout target");
  expect(() => place(original, "???", position)).toThrow("Invalid layout target");
  const split = placeEntity(original, humidity, position, true);
  expect(validate(JSON.parse(exportLayout(split)))).toEqual(split);
});

it("rejects a vanished entity on add, replacement or placement without changing the draft", () => {
  const store = createHassStore();
  const user = { id: "alice-id", is_admin: true };
  store.set({ user, states: { [battery]: entity(battery, "20") } });
  const edits: Edit[] = [
    (l) => addMember(l, group, battery),
    (l) => replaceMember(l, humidity, battery),
    (l) => placeEntity(l, battery, position),
  ];
  const apply = vi.fn();
  const notice = vi.fn();
  expect(applyEntityEdit(store.hasEntity, battery, edits[0], apply, notice)).toBe(true);
  store.set({ user, states: {} });
  for (const operation of edits)
    expect(applyEntityEdit(store.hasEntity, battery, operation, apply, notice)).toBe(false);
  expect(apply).toHaveBeenCalledTimes(1);
  expect(notice).toHaveBeenCalledTimes(3);
});

it("places an unrecognized entity kind using only its current existence", () => {
  const id = "future_device.example";
  const store = createHassStore();
  const user = { id: "alice-id", is_admin: true };
  const operation: Edit = (layout) => placeEntity(layout, id, position);
  const apply = vi.fn((edit: Edit) => edit(original));
  const notice = vi.fn();
  store.set({ user, states: { [id]: entity(id, "new state") } });
  expect(applyEntityEdit(store.hasEntity, id, operation, apply, notice)).toBe(true);
  expect(markerForMember(apply.mock.results[0].value, id)?.members).toContain(id);
  store.set({ user, states: {} });
  expect(applyEntityEdit(store.hasEntity, id, operation, apply, notice)).toBe(false);
  expect(apply).toHaveBeenCalledOnce();
});
