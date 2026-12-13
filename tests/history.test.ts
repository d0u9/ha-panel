import type { Connection } from "home-assistant-js-websocket";
import { expect, it, vi } from "vitest";
import type { HistoryResult } from "../src/core/history";
import { historyCollection, mergeHistory } from "../src/data/collections/history";
import { historyIntervals, intervalAt, numericBounds } from "../src/widgets/chart/series";

const id = "sensor.example_temperature";
const sample = (time: number, state: string) => ({ time, state });

it("sorts and deduplicates incoming states and retains only the state carried into the window", () => {
  expect(
    mergeHistory(
      [sample(1, "18"), sample(3, "19"), sample(5, "21")],
      [sample(7, "23"), sample(5, "22")],
      4,
    ),
  ).toEqual([sample(3, "19"), sample(5, "22"), sample(7, "23")]);
});

it("preserves recording gaps and clips the states to the selected time range", () => {
  const input = [sample(1, "10"), sample(4, "unavailable"), sample(6, "12.5"), sample(10, "50")];
  const intervals = historyIntervals(input, 2, 9);
  expect(intervals).toEqual([
    { start: 2, end: 4, state: "10" },
    { start: 6, end: 9, state: "12.5" },
  ]);
  expect(numericBounds(intervals)).toEqual({ min: 10, max: 12.5 });
  expect(historyIntervals([sample(4, "off"), sample(6, "on")], 2, 9)).toEqual([
    { start: 4, end: 6, state: "off" },
    { start: 6, end: 9, state: "on" },
  ]);
});

it("inspects the recorded interval at a cursor time without filling gaps", () => {
  const intervals = historyIntervals(
    [sample(1, "21"), sample(3, "unavailable"), sample(5, "22"), sample(7, "24")],
    2,
    9,
  );
  expect(intervalAt(intervals, 2, 9)?.state).toBe("21");
  expect(intervalAt(intervals, 3, 9)).toBeUndefined();
  expect(intervalAt(intervals, 6, 9)?.state).toBe("22");
  expect(intervalAt(intervals, 7, 9)?.state).toBe("24");
  expect(intervalAt(intervals, 9, 9)?.state).toBe("24");
  expect(intervalAt(intervals, 10, 9)).toBeUndefined();
});

it("shares a history stream by entity and range and closes it after the grace period", async () => {
  vi.useFakeTimers();
  try {
    const unsubscribe = vi.fn();
    const subscribeMessage = vi.fn(async (_publish: unknown) => unsubscribe);
    const connection = {
      subscribeMessage,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    } as unknown as Connection;
    const collection = historyCollection(connection, id, "24h");
    expect(historyCollection(connection, id, "24h")).toBe(collection);
    expect(historyCollection(connection, id, "7d")).not.toBe(collection);

    const hear = vi.fn<(value: HistoryResult) => void>();
    const stopOne = collection.subscribe(hear);
    const stopTwo = collection.subscribe(vi.fn());
    expect(subscribeMessage).toHaveBeenCalledOnce();

    const publish = subscribeMessage.mock.calls[0][0] as (message: object) => void;
    publish({ states: { [id]: [{ lu: Date.now() / 1000, s: "21" }] } });
    expect(hear).toHaveBeenCalledWith(expect.objectContaining({ status: "ready" }));

    stopOne();
    stopTwo();
    await vi.advanceTimersByTimeAsync(4900);
    expect(unsubscribe).not.toHaveBeenCalled();
    const stopAgain = collection.subscribe(vi.fn());
    expect(subscribeMessage).toHaveBeenCalledOnce();
    stopAgain();
    await vi.advanceTimersByTimeAsync(5000);
    expect(unsubscribe).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});
