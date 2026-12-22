import { expect, it, vi } from "vitest";
import { sameAttributes } from "../src/binding/state";
import {
  createHassStore,
  selectDomain,
  selectEntities,
  selectStates,
} from "../src/data/hass-store";
import { entity } from "./entity-fixtures";

const id = "sensor.example_temperature";
const state = entity(id, "21");
const snapshot = { states: { [id]: state }, user: { id: "alice-id", is_admin: false } };

it("stores the HA snapshot by identity and notifies subscriptions only on change", () => {
  const store = createHassStore();
  const listener = vi.fn(() => store.get());
  const unsubscribe = store.subscribe(listener);

  expect(store.get()).toBeUndefined();
  store.set(snapshot);
  store.set(snapshot);
  expect(store.get()).toBe(snapshot);
  expect(listener).toHaveBeenCalledOnce();
  expect(listener.mock.results[0].value).toBe(snapshot);
  unsubscribe();

  store.set({ ...snapshot, themes: { darkMode: true } });
  expect(listener).toHaveBeenCalledOnce();
  expect(createHassStore().get()).toBeUndefined();
});

it("preserves the selection identity until a selected entity changes", () => {
  const store = createHassStore();
  const select = selectEntities(store, [id]);
  expect(select()).toEqual([undefined]);
  store.set(snapshot);
  const selection = select();
  expect(selection[0]).toBe(state);

  store.set({
    ...snapshot,
    states: { ...snapshot.states, "sensor.other": entity("sensor.other", "1") },
  });
  expect(select()).toBe(selection);
  const next = { ...state, state: "22" };
  store.set({ ...snapshot, states: { [id]: next } });
  expect(select()).not.toBe(selection);
  expect(select()[0]).toBe(next);

  store.set({ ...snapshot, states: {} });
  expect(select()).toEqual([undefined]);
});

it("keeps a domain's selection until one of its entities changes, appears or goes", () => {
  const store = createHassStore();
  const select = selectDomain(store, "sensor");
  expect(select()).toEqual({});
  store.set(snapshot);
  const selection = select();
  expect(selection).toEqual({ [id]: state });

  const other = entity("sensors.other", "1");
  store.set({ ...snapshot, states: { ...snapshot.states, [other.entity_id]: other } });
  expect(select()).toBe(selection);

  const next = { ...state, state: "22" };
  store.set({ ...snapshot, states: { [id]: next } });
  expect(select()).toEqual({ [id]: next });
  store.set({ ...snapshot, states: {} });
  expect(select()).toEqual({});
});

it("follows attributes and entities, not state values alone", () => {
  const store = createHassStore();
  const select = selectStates(store, "", sameAttributes);
  store.set(snapshot);
  const selection = select();
  store.set({ ...snapshot, states: { [id]: { ...state, state: "22" } } });
  expect(select()).toBe(selection);
  const renamed = { ...state, attributes: { friendly_name: "Renamed" } };
  store.set({ ...snapshot, states: { [id]: renamed } });
  expect(select()).toEqual({ [id]: renamed });
  store.set({ ...snapshot, states: {} });
  expect(select()).toEqual({});
});
