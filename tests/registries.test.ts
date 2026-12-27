import type { Connection } from "home-assistant-js-websocket";
import { expect, it, vi } from "vitest";
import fixtures from "../examples/registries.json";
import { referenceFor } from "../src/data/entity-policy";
import { createRegistryModel } from "../src/data/registry-model";
import { registryCollection, registryDefinitions } from "../src/ha/registries";
import { createDistributionChoices } from "../src/pages/distribution/choices";

function exampleModel() {
  return createRegistryModel({
    entities: registryDefinitions.entities.decode(fixtures.entities),
    devices: registryDefinitions.devices.decode(fixtures.devices),
    areas: registryDefinitions.areas.decode(fixtures.areas),
    floors: registryDefinitions.floors.decode(fixtures.floors),
    labels: registryDefinitions.labels.decode(fixtures.labels),
  });
}

it("resolves device and room membership and combines direct, device and area tags by ID", () => {
  const model = exampleModel();
  expect(model.area("sensor.example_temperature")).toEqual({
    id: "area-a",
    name: "Example living room",
  });
  expect(model.device("sensor.example_temperature")).toEqual({
    id: "device-a",
    name: "Example climate monitor",
  });
  expect(model.tags("sensor.example_humidity")).toEqual([
    { id: "comfort", name: "Comfort" },
    { id: "monitoring", name: "Monitoring" },
  ]);
  expect(model.tags("binary_sensor.example_door")).toEqual([
    { id: "monitoring", name: "Monitoring" },
  ]);
  expect(model.area("future_device.example")).toBeUndefined();
  expect(model.tags("future_device.example")).toEqual([]);
});

it("honors entity room overrides and inherits a child device's room without looping on bad references", () => {
  const model = createRegistryModel({
    entities: [
      { id: "sensor.example_override", deviceId: "child", areaId: "area-b", labels: [] },
      { id: "sensor.example_inherited", deviceId: "child", labels: [] },
      { id: "sensor.example_cycle", deviceId: "cycle", labels: [] },
    ],
    devices: [
      { id: "parent", name: "Parent", areaId: "area-a", labels: [], integrationDomains: [] },
      { id: "child", name: "Child", parentId: "parent", labels: [], integrationDomains: [] },
      { id: "cycle", name: "Cycle", parentId: "cycle", labels: [], integrationDomains: [] },
    ],
    areas: [
      { id: "area-a", name: "Example A", floorId: "floor-a", labels: [] },
      { id: "area-b", name: "Example B", floorId: "floor-missing", labels: [] },
    ],
    floors: [{ id: "floor-a", name: "Example floor" }],
    labels: [],
  });
  expect(model.floor("sensor.example_inherited")).toEqual({ id: "floor-a", name: "Example floor" });
  expect(model.floor("sensor.example_override")).toEqual({
    id: "floor-missing",
    name: "floor-missing",
  });
  expect(model.floor("sensor.example_cycle")).toBeUndefined();
  expect(model.area("sensor.example_override")?.id).toBe("area-b");
  expect(model.area("sensor.example_inherited")?.id).toBe("area-a");
  expect(model.area("sensor.example_cycle")).toBeUndefined();
});

it("decodes documented registry envelopes and rejects malformed data", () => {
  const row = {
    entity_id: "future_device.example",
    id: "example-registry",
    platform: "example",
    unique_id: "example-unique",
  };
  expect(registryDefinitions.entities.decode([row])).toEqual([
    expect.objectContaining({ id: row.entity_id, registryId: row.id, labels: [] }),
  ]);
  expect(() => registryDefinitions.entities.decode([{ ...row, labels: 10 }])).toThrow();
  expect(() => registryDefinitions.areas.decode({})).toThrow();
  expect(
    registryDefinitions.entities.decode([{ ...row, entity_category: "diagnostic" }])[0],
  ).toEqual(expect.objectContaining({ entityCategory: "diagnostic" }));
  expect(registryDefinitions.floors.decode([{ floor_id: "floor-a", name: "Example" }])).toEqual([
    { id: "floor-a", name: "Example" },
  ]);
  expect(() => registryDefinitions.labels.decode([{ label_id: "example" }])).toThrow();
});

it("keeps a secret at the start of a unique ID to itself and names the entity by its device", () => {
  const secret = "0123456789abcdef".repeat(4);
  const entities = registryDefinitions.entities.decode([
    {
      entity_id: "sensor.example_phone_battery",
      id: "example-registry",
      platform: "example_app",
      unique_id: `${secret}_battery_level`,
      device_id: "device-a",
    },
  ]);
  const devices = registryDefinitions.devices.decode([
    { id: "device-a", name: "Example phone", identifiers: [["example_app", "example-phone"]] },
  ]);
  expect(JSON.stringify(entities)).not.toContain(secret);
  const id = "sensor.example_phone_battery";
  const found = createRegistryModel({ entities, devices, areas: [], floors: [], labels: [] });
  expect(referenceFor(id, found)).toEqual({
    domain: "sensor",
    platform: "example_app",
    uniqueId: "example-phone/battery_level",
  });
  // Without its device there is no such name; the entity ID holds no secret either.
  const alone = createRegistryModel({ entities, devices: [], areas: [], floors: [], labels: [] });
  expect(referenceFor(id, alone)).toEqual({ entityId: id });
  expect(createDistributionChoices({}, found).forField("/ref")[0].value).toEqual({ entityId: id });
});

it("shares registry subscriptions, refreshes on events and reconnect, and unsubscribes after the grace period", async () => {
  vi.useFakeTimers();
  try {
    const unsubscribe = vi.fn();
    let response = [{ area_id: "area-a", name: "Example A", labels: [] }];
    const sendMessagePromise = vi.fn(async () => response);
    const subscribeEvents = vi.fn(async (_callback: () => void, _event: string) => unsubscribe);
    const addEventListener = vi.fn();
    const connection = {
      sendMessagePromise,
      subscribeEvents,
      addEventListener,
      removeEventListener: vi.fn(),
    } as unknown as Connection;
    const collection = registryCollection(connection, "areas");
    expect(registryCollection(connection, "areas")).toBe(collection);
    const hear = vi.fn();
    const stopOne = collection.subscribe(hear);
    const stopTwo = collection.subscribe(vi.fn());
    await vi.waitFor(() => expect(collection.state.status).toBe("ready"));
    expect(subscribeEvents).toHaveBeenCalledOnce();
    expect(sendMessagePromise).toHaveBeenCalledOnce();
    expect(sendMessagePromise).toHaveBeenCalledWith({ type: "config/area_registry/list" });
    response = [{ area_id: "area-a", name: "Renamed", labels: [] }];
    subscribeEvents.mock.calls[0][0]();
    await vi.waitFor(() =>
      expect(collection.state).toEqual({
        status: "ready",
        entries: [{ id: "area-a", name: "Renamed", labels: [] }],
      }),
    );
    const ready = addEventListener.mock.calls.find(([event]) => event === "ready")?.[1];
    ready();
    await vi.waitFor(() => expect(sendMessagePromise).toHaveBeenCalledTimes(3));
    stopOne();
    stopTwo();
    await vi.advanceTimersByTimeAsync(4999);
    expect(unsubscribe).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(unsubscribe).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

it("discovers mobile app registrations by integration identifiers, including devices with no entities", () => {
  const devices = registryDefinitions.devices.decode([
    {
      id: "example-phone",
      name: "Example phone",
      identifiers: [
        ["mobile_app", "example-registration"],
        ["mobile_app", "another-registration"],
      ],
      manufacturer: "Example",
      model: "Phone",
      sw_version: "18.2",
    },
    {
      id: "example-tablet",
      name: "Example tablet",
      identifiers: [["mobile_app", "tablet-registration"]],
    },
    {
      id: "other",
      name: "App phone in the name only",
      identifiers: [["unrelated_integration", "example"]],
    },
  ]);
  const model = createRegistryModel({
    entities: [{ id: "future_device.example", deviceId: "example-phone", labels: [] }],
    devices,
    areas: [],
    floors: [],
    labels: [],
  });
  expect(model.devicesForIntegration("mobile_app")).toEqual([
    {
      device: expect.objectContaining({
        id: "example-phone",
        integrationDomains: ["mobile_app"],
        manufacturer: "Example",
        model: "Phone",
        softwareVersion: "18.2",
      }),
      entityIds: ["future_device.example"],
    },
    { device: expect.objectContaining({ id: "example-tablet" }), entityIds: [] },
  ]);
  expect(devices[0]).not.toHaveProperty("identifiers");
  expect(() =>
    registryDefinitions.devices.decode([{ id: "example", identifiers: [["mobile_app"]] }]),
  ).toThrow();
});

it("reads a label's color as CSS writes it, and leaves out what is none", () => {
  const colors = ["#3f8f5f", "deep-purple", null, "red;x", "url(x)"].map((color, index) => ({
    label_id: `label-${index}`,
    name: "Example",
    color,
  }));
  expect(registryDefinitions.labels.decode(colors).map(({ color }) => color)).toEqual([
    "#3f8f5f",
    "var(--deep-purple-color)",
    undefined,
    undefined,
    undefined,
  ]);
});
