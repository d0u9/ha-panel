import type { Connection } from "home-assistant-js-websocket";
import { expect, it, vi } from "vitest";
import type { EntityMetadata } from "../src/core/entity";
import { historyRanges } from "../src/core/history";
import { bindHistory, entityMetadata } from "../src/ha/entity";
import {
  decodeHistoryMessage,
  decodeStatistics,
  historyCollection,
  mergeHistory,
} from "../src/ha/history";
import {
  type ChartFrame,
  historyIntervals,
  intervalAt,
  numericBounds,
  plotGroups,
  pointAt,
  prepareSeries,
  seriesBounds,
} from "../src/widgets/chart/series";
import { drawTimeline } from "../src/widgets/chart/timeline";
import { entity } from "./entity-fixtures";

const id = "sensor.example_temperature";
const logger = { warning: vi.fn() };
const sample = (time: number, state: string | number) => ({ time, state });
const intervalsFor = (
  samples: ReturnType<typeof sample>[],
  start: number,
  end: number,
  metadata: EntityMetadata = entityMetadata(),
) => historyIntervals(bindHistory(samples, metadata), start, end);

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
  const intervals = intervalsFor(input, 2, 9);
  expect(intervals).toEqual([
    { start: 2, end: 4, reading: { kind: "numeric", value: 10 } },
    { start: 6, end: 9, reading: { kind: "numeric", value: 12.5 } },
  ]);
  expect(numericBounds(intervals)).toEqual({ min: 10, max: 12.5 });
  expect(intervalsFor([sample(4, "off"), sample(6, "on")], 2, 9)).toEqual([
    { start: 4, end: 6, reading: { kind: "categorical", value: "off", on: false } },
    { start: 6, end: 9, reading: { kind: "categorical", value: "on", on: true } },
  ]);
});

it("colours on as active and off as inactive, whichever comes first", () => {
  const colourOf = (states: readonly string[]) => {
    const bands: string[] = [];
    const context = {
      fillStyle: "",
      fillRect(_left: number, _top: number, width: number) {
        if (width > 1) bands.push(this.fillStyle);
      },
    };
    const samples = states.map((state, index) => sample(index * 10, state));
    drawTimeline({
      ...{ context, start: 0, end: states.length * 10, width: 400, height: 40, left: 0 },
      ...{ sparkline: true, compact: true, fonts: {} },
      colors: { accent: "active", inactive: "inactive" },
      series: [{ intervals: intervalsFor(samples, 0, states.length * 10) }],
    } as unknown as ChartFrame);
    return bands;
  };
  expect(colourOf(["off", "on"])).toEqual(["inactive", "active"]);
  expect(colourOf(["on", "off"])).toEqual(["active", "inactive"]);
  expect(colourOf(["home", "away"])).toEqual(["active", "inactive"]);
});

it("moves the cursor between recorded points", () => {
  const lineOf = (...times: number[]) => ({
    id: "",
    name: "",
    intervals: intervalsFor(
      times.map((time) => sample(time, "21")),
      0,
      20,
    ),
  });
  const at = (time: number, ...series: ReturnType<typeof lineOf>[]) =>
    pointAt(series, time, 20, true);
  expect([0, 4, 6, 9, 20].map((time) => at(time, lineOf(2, 8, 10)))).toEqual([2, 2, 8, 8, 10]);
  expect(at(6, lineOf(2, 10), lineOf(7))).toBe(7);
  expect(at(5, lineOf())).toBeUndefined();
});

it("shows on a timeline when the state under the cursor began", () => {
  const states = [sample(2, "on"), sample(10, "unavailable"), sample(14, "off")];
  const series = [{ id: "", name: "", intervals: intervalsFor(states, 0, 20) }];
  expect([3, 9, 11, 13, 20].map((time) => pointAt(series, time, 20, false))).toEqual([
    2, 2, 14, 14, 14,
  ]);
});

it("inspects the recorded interval at a cursor time without filling gaps", () => {
  const intervals = intervalsFor(
    [sample(1, "21"), sample(3, "unavailable"), sample(5, "22"), sample(7, "24")],
    2,
    9,
  );
  expect(intervalAt(intervals, 2, 9)?.reading.value).toBe(21);
  expect(intervalAt(intervals, 3, 9)).toBeUndefined();
  expect(intervalAt(intervals, 6, 9)?.reading.value).toBe(22);
  expect(intervalAt(intervals, 7, 9)?.reading.value).toBe(24);
  expect(intervalAt(intervals, 9, 9)?.reading.value).toBe(24);
  expect(intervalAt(intervals, 10, 9)).toBeUndefined();
});

it.each([id, "future_device.example"])(
  "shares a history stream for %s and closes it after the grace period",
  async (id) => {
    vi.useFakeTimers();
    try {
      const unsubscribe = vi.fn();
      const subscribeMessage = vi.fn(async (_publish: unknown) => unsubscribe);
      const connection = {
        subscribeMessage,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      } as unknown as Connection;
      // 1h draws recorded states; longer ranges try statistics first.
      const collection = historyCollection(connection, id, "1h", logger);
      expect(historyCollection(connection, id, "1h", logger)).toBe(collection);
      expect(historyCollection(connection, id, "7d", logger)).not.toBe(collection);

      const hear = vi.fn<(value: unknown) => void>();
      const stopOne = collection.subscribe(hear);
      const stopTwo = collection.subscribe(vi.fn());
      expect(subscribeMessage).toHaveBeenCalledOnce();
      expect(subscribeMessage).toHaveBeenCalledWith(
        expect.any(Function),
        expect.objectContaining({ entity_ids: [id] }),
      );

      const publish = subscribeMessage.mock.calls[0][0] as (message: object) => void;
      publish({ states: { [id]: [{ lu: Date.now() / 1000, s: "21" }] } });
      expect(hear).toHaveBeenCalledWith(expect.objectContaining({ status: "ready" }));
      publish({ states: { [id]: [{ lu: Date.now() / 1000, s: {} }] } });
      expect(hear).toHaveBeenLastCalledWith({ status: "error" });
      publish({ states: { [id]: [{ lu: Date.now() / 1000, s: 23 }] } });
      expect(hear).toHaveBeenLastCalledWith(expect.objectContaining({ status: "ready" }));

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
  },
);

it("keeps all mixed states and selects a timeline when any reading is categorical", () => {
  const metadata = entityMetadata(entity("sensor.example", "12", { state_class: "measurement" }));
  const intervals = intervalsFor(
    [sample(1, "10"), sample(2, "idle"), sample(3, 12.5)],
    1,
    4,
    metadata,
  );
  expect(intervals.map(({ reading }) => reading.value)).toEqual([10, "idle", 12.5]);
  expect(numericBounds(intervals)).toBeUndefined();
});

it("preserves numeric-looking enum history and distinguishes an unexpected binary value", () => {
  const categorical = entityMetadata(entity("sensor.example", "001", { device_class: "enum" }));
  const intervals = intervalsFor([sample(1, "001"), sample(2, "002")], 1, 3, categorical);
  expect(intervals.map(({ reading }) => reading.value)).toEqual(["001", "002"]);
  expect(numericBounds(intervals)).toBeUndefined();
  const binary = entityMetadata(entity("binary_sensor.example", "on"));
  expect(
    intervalsFor([sample(1, "on"), sample(2, "standby"), sample(3, "off")], 1, 4, binary).map(
      ({ reading }) => reading,
    ),
  ).toEqual([
    { kind: "binary", value: true },
    { kind: "categorical", value: "standby" },
    { kind: "binary", value: false },
  ]);
});

it("validates history envelopes and accepts finite numeric demo states without coercion", () => {
  expect(
    decodeHistoryMessage(
      {
        states: {
          [id]: [
            { lu: 10, s: 12.5 },
            { lu: 20, s: "idle" },
          ],
        },
        start_time: 1,
      },
      id,
    ),
  ).toEqual({
    samples: [sample(10000, 12.5), sample(20000, "idle")],
    start: 1,
  });
  expect(decodeHistoryMessage({ states: {} }, id)).toEqual({ samples: [], start: undefined });
  expect(decodeHistoryMessage({ states: {}, start_time: new Date(1000) }, id)).toEqual({
    samples: [],
    start: 1,
  });
  for (const input of [
    null,
    {},
    { states: null },
    { states: { [id]: null } },
    { states: { [id]: [{ lu: "10", s: "idle" }] } },
    { states: { [id]: [{ lu: 10, s: {} }] } },
    { states: { [id]: [{ lu: 10, s: Infinity }] } },
    { states: {}, start_time: "1" },
    { states: {}, start_time: new Date(NaN) },
  ])
    expect(decodeHistoryMessage(input, id)).toBeUndefined();
});

it("uses one numeric scale for multiple series and preserves each series' missing intervals", () => {
  const series = prepareSeries(
    [
      {
        id: "first",
        name: "Example first",
        samples: bindHistory(
          [sample(1, "10"), sample(3, "unavailable"), sample(5, "15")],
          entityMetadata(),
        ),
      },
      {
        id: "second",
        name: "Example second",
        samples: bindHistory([sample(2, "25")], entityMetadata()),
      },
    ],
    1,
    6,
  );
  expect(seriesBounds(series)).toEqual({ min: 10, max: 25 });
  expect(intervalAt(series[0].intervals, 4, 6)).toBeUndefined();
  expect(intervalAt(series[1].intervals, 4, 6)?.reading.value).toBe(25);
});

it("provides a three-day range between the day and week ranges", () => {
  expect(Object.keys(historyRanges)).toEqual(["1h", "24h", "3d", "7d", "30d"]);
  expect(historyRanges["3d"].duration).toBe(3 * historyRanges["24h"].duration);
});

it("overlays compatible numeric series while retaining separate categorical and mixed timelines", () => {
  const series = prepareSeries(
    [
      { id: "first", name: "First", samples: bindHistory([sample(1, "20")], entityMetadata()) },
      {
        id: "mixed",
        name: "Mixed",
        samples: bindHistory([sample(1, "20"), sample(2, "idle")], entityMetadata()),
      },
      { id: "second", name: "Second", samples: bindHistory([sample(1, "22")], entityMetadata()) },
      { id: "empty", name: "Empty", samples: [] },
    ],
    1,
    3,
  );
  const groups = plotGroups(series);
  expect(groups.map(({ series }) => series.map(({ id }) => id))).toEqual([
    ["first", "second", "empty"],
    ["mixed"],
  ]);
  expect(groups[0].bounds).toEqual({ min: 20, max: 22 });
  expect(groups[1].bounds).toBeUndefined();
});

it("draws statistics means at each period's midpoint and skips rows without a mean", () => {
  const id = "sensor.example_pressure";
  expect(
    decodeStatistics(
      {
        [id]: [
          { start: 0, end: 300_000, mean: 1000.5 },
          { start: 300_000, end: 600_000, mean: null },
        ],
      },
      id,
    ),
  ).toEqual([{ time: 150_000, state: 1000.5 }]);
  expect(decodeStatistics({}, id)).toEqual([]);
  expect(decodeStatistics({ [id]: [{ start: "x", end: 1, mean: 1 }] }, id)).toBeUndefined();
});

it("falls back to recorded states when an entity has no statistics", async () => {
  const id = "binary_sensor.example_door";
  const sendMessagePromise = vi.fn(async () => ({}));
  const subscribeMessage = vi.fn(async () => () => {});
  const connection = {
    sendMessagePromise,
    subscribeMessage,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  } as unknown as Connection;
  const stop = historyCollection(connection, id, "7d", logger).subscribe(vi.fn());
  await vi.waitFor(() => expect(subscribeMessage).toHaveBeenCalledOnce());
  expect(sendMessagePromise).toHaveBeenCalledWith(
    expect.objectContaining({ type: "recorder/statistics_during_period", period: "hour" }),
  );
  stop();
});
